import json
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException

from backend.auth import get_current_token_payload, require_roles
from backend.database import append_custody_event, db_session, row_to_lot, row_to_tx, utc_now
from backend.helpers import get_user_by_id, next_id
from backend.impact import calculate_impact_metrics
from backend.schemas import (
    PickupRecordRequest,
    ReceiptConfirmRequest,
    ResolveDisputeRequest,
    ReuseEvidenceRequest,
    VerifyReuseRequest,
)

router = APIRouter(prefix="/api", tags=["transactions-traceability-impact"])


@router.get("/transactions")
def list_transactions(token: dict = Depends(get_current_token_payload)):
    base_sql = """
        SELECT t.*, l.title AS lot_title
        FROM transactions t
        JOIN scrap_lots l ON t.lot_id = l.id
    """
    role = token["role"]
    with db_session() as conn:
        if role == "admin":
            rows = conn.execute(f"{base_sql} ORDER BY t.created_at DESC").fetchall()
        elif role == "generator":
            rows = conn.execute(f"{base_sql} WHERE t.generator_user_id = ? ORDER BY t.created_at DESC", (token["sub"],)).fetchall()
        elif role == "buyer":
            rows = conn.execute(f"{base_sql} WHERE t.buyer_user_id = ? ORDER BY t.created_at DESC", (token["sub"],)).fetchall()
        elif role == "collector":
            rows = conn.execute(
                f"{base_sql} WHERE t.collector_user_id = ? OR t.status = 'offer_accepted' ORDER BY t.created_at DESC",
                (token["sub"],),
            ).fetchall()
        else:
            rows = []
    return {"transactions": [row_to_tx(r) for r in rows]}


@router.post("/transactions/{tx_id}/accept-task")
def collector_accept_task(tx_id: str, token: dict = Depends(require_roles("collector", "admin"))):
    with db_session() as conn:
        tx = conn.execute("SELECT * FROM transactions WHERE id = ?", (tx_id,)).fetchone()
        if not tx:
            raise HTTPException(status_code=404, detail="Transaction not found")
        if tx["status"] not in ("offer_accepted", "collector_assigned"):
            raise HTTPException(status_code=400, detail=f"Task cannot be accepted in '{tx['status']}' state")

        user = get_user_by_id(conn, token["sub"])
        collector_company = user.get("org_name") or user["full_name"]
        now = utc_now()
        conn.execute(
            """
            UPDATE transactions
            SET collector_user_id = ?, collector_company = ?, status = 'collector_assigned', updated_at = ?
            WHERE id = ?
            """,
            (user["id"], collector_company, now, tx_id),
        )
        append_custody_event(
            conn,
            lot_id=tx["lot_id"],
            transaction_id=tx_id,
            event_type="COLLECTOR_TASK_ACCEPTED",
            actor_id=user["id"],
            actor_role="collector",
            actor_name=collector_company,
            quantity_kg=tx["agreed_quantity_kg"],
            evidence_ref=tx_id,
            summary=f"{collector_company} accepted pickup task and scheduled dispatch",
        )
        conn.commit()
        updated = row_to_tx(conn.execute("SELECT * FROM transactions WHERE id = ?", (tx_id,)).fetchone())
    return {"transaction": updated}


@router.post("/transactions/{tx_id}/pickup")
def collector_record_pickup(
    tx_id: str,
    payload: PickupRecordRequest,
    token: dict = Depends(require_roles("collector", "admin")),
):
    with db_session() as conn:
        tx = conn.execute("SELECT * FROM transactions WHERE id = ?", (tx_id,)).fetchone()
        if not tx:
            raise HTTPException(status_code=404, detail="Transaction not found")
        if tx["status"] not in ("offer_accepted", "collector_assigned", "picked_up"):
            raise HTTPException(status_code=400, detail=f"Cannot record pickup in '{tx['status']}' state")

        user = get_user_by_id(conn, token["sub"])
        collector_company = user.get("org_name") or user["full_name"]
        new_status = "delivered" if payload.confirm_handover else "picked_up"
        now = utc_now()

        conn.execute(
            """
            UPDATE transactions
            SET collector_user_id = COALESCE(collector_user_id, ?),
                collector_company = COALESCE(collector_company, ?),
                actual_collected_kg = ?,
                pickup_notes = ?,
                pickup_evidence_json = ?,
                status = ?,
                updated_at = ?
            WHERE id = ?
            """,
            (
                user["id"],
                collector_company,
                payload.actual_collected_kg,
                payload.pickup_notes.strip(),
                json.dumps(payload.pickup_evidence),
                new_status,
                now,
                tx_id,
            ),
        )

        ev_ref = payload.pickup_evidence[0] if payload.pickup_evidence else tx_id
        append_custody_event(
            conn,
            lot_id=tx["lot_id"],
            transaction_id=tx_id,
            event_type="WEIGHT_RECORDED",
            actor_id=user["id"],
            actor_role="collector",
            actor_name=collector_company,
            quantity_kg=payload.actual_collected_kg,
            evidence_ref=ev_ref,
            summary=f"Recorded pickup weighment: {payload.actual_collected_kg} kg ({payload.pickup_notes})",
        )
        if payload.confirm_handover:
            append_custody_event(
                conn,
                lot_id=tx["lot_id"],
                transaction_id=tx_id,
                event_type="HANDOVER_CONFIRMED",
                actor_id=user["id"],
                actor_role="collector",
                actor_name=collector_company,
                quantity_kg=payload.actual_collected_kg,
                evidence_ref=ev_ref,
                summary=f"Confirmed handover of {payload.actual_collected_kg} kg to buyer facility",
            )

        conn.commit()
        updated = row_to_tx(conn.execute("SELECT * FROM transactions WHERE id = ?", (tx_id,)).fetchone())
    return {"transaction": updated}


@router.post("/transactions/{tx_id}/receipt")
def buyer_confirm_receipt(
    tx_id: str,
    payload: ReceiptConfirmRequest,
    token: dict = Depends(require_roles("buyer", "admin")),
):
    with db_session() as conn:
        tx = conn.execute("SELECT * FROM transactions WHERE id = ?", (tx_id,)).fetchone()
        if not tx:
            raise HTTPException(status_code=404, detail="Transaction not found")
        if token["role"] != "admin" and tx["buyer_user_id"] != token["sub"]:
            raise HTTPException(status_code=403, detail="Only the buying organization can confirm receipt")
        if tx["status"] not in ("picked_up", "delivered"):
            raise HTTPException(status_code=400, detail=f"Receipt cannot be confirmed in '{tx['status']}' state")
        if payload.accepted_quantity_kg > payload.received_quantity_kg:
            raise HTTPException(status_code=400, detail="accepted_quantity_kg cannot exceed received_quantity_kg")

        user = get_user_by_id(conn, token["sub"])
        buyer_company = user.get("org_name") or user["full_name"]
        expected_kg = tx["actual_collected_kg"] or tx["agreed_quantity_kg"]
        discrepancy = abs(payload.received_quantity_kg - expected_kg) > 0.01 or (
            payload.accepted_quantity_kg < payload.received_quantity_kg
        )
        now = utc_now()

        if discrepancy:
            reason = payload.discrepancy_note or (
                f"Quantity discrepancy: expected {expected_kg} kg, received {payload.received_quantity_kg} kg, accepted {payload.accepted_quantity_kg} kg"
            )
            dispute_id = next_id(conn, "disputes", "DSP")
            conn.execute(
                """
                INSERT INTO disputes (
                    id, transaction_id, lot_id, raised_by_user_id, raised_by_role,
                    expected_kg, actual_kg, reason, status, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
                """,
                (dispute_id, tx_id, tx["lot_id"], user["id"], user["role"], expected_kg, payload.received_quantity_kg, reason, now),
            )
            new_status = "disputed"
            append_custody_event(
                conn,
                lot_id=tx["lot_id"],
                transaction_id=tx_id,
                event_type="QUANTITY_DISPUTE_RAISED",
                actor_id=user["id"],
                actor_role="buyer",
                actor_name=buyer_company,
                quantity_kg=payload.received_quantity_kg,
                evidence_ref=dispute_id,
                summary=reason,
            )
        else:
            new_status = "receipt_confirmed"
            conn.execute(
                "UPDATE scrap_lots SET status = 'claimed', claimed_at = ?, updated_at = ? WHERE id = ?",
                (now, now, tx["lot_id"]),
            )
            append_custody_event(
                conn,
                lot_id=tx["lot_id"],
                transaction_id=tx_id,
                event_type="RECEIPT_CONFIRMED",
                actor_id=user["id"],
                actor_role="buyer",
                actor_name=buyer_company,
                quantity_kg=payload.accepted_quantity_kg,
                evidence_ref=tx_id,
                summary=f"Confirmed {payload.received_quantity_kg} kg received and {payload.accepted_quantity_kg} kg accepted",
            )

        conn.execute(
            """
            UPDATE transactions
            SET received_quantity_kg = ?, accepted_quantity_kg = ?, discrepancy_note = ?, status = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                payload.received_quantity_kg,
                payload.accepted_quantity_kg,
                payload.discrepancy_note,
                new_status,
                now,
                tx_id,
            ),
        )
        conn.commit()
        updated = row_to_tx(conn.execute("SELECT * FROM transactions WHERE id = ?", (tx_id,)).fetchone())
    return {"transaction": updated, "dispute_created": discrepancy}


@router.post("/transactions/{tx_id}/reuse-evidence")
def submit_reuse_evidence(
    tx_id: str,
    payload: ReuseEvidenceRequest,
    token: dict = Depends(require_roles("buyer", "admin")),
):
    with db_session() as conn:
        tx = conn.execute("SELECT * FROM transactions WHERE id = ?", (tx_id,)).fetchone()
        if not tx:
            raise HTTPException(status_code=404, detail="Transaction not found")
        if token["role"] != "admin" and tx["buyer_user_id"] != token["sub"]:
            raise HTTPException(status_code=403, detail="Only the buying company can submit reuse evidence")
        if tx["status"] not in ("receipt_confirmed", "disputed"):
            raise HTTPException(status_code=400, detail="Receipt must be recorded before submitting reuse evidence")

        user = get_user_by_id(conn, token["sub"])
        buyer_company = user.get("org_name") or user["full_name"]
        now = utc_now()
        conn.execute(
            """
            UPDATE transactions
            SET reuse_summary = ?, reuse_evidence_json = ?, status = 'reuse_submitted', updated_at = ?
            WHERE id = ?
            """,
            (payload.reuse_summary.strip(), json.dumps(payload.reuse_evidence), now, tx_id),
        )
        append_custody_event(
            conn,
            lot_id=tx["lot_id"],
            transaction_id=tx_id,
            event_type="REUSE_EVIDENCE_SUBMITTED",
            actor_id=user["id"],
            actor_role="buyer",
            actor_name=buyer_company,
            quantity_kg=tx["accepted_quantity_kg"],
            evidence_ref=payload.reuse_evidence[0] if payload.reuse_evidence else tx_id,
            summary=f"Submitted reuse evidence: {payload.reuse_summary}",
        )
        conn.commit()
        updated = row_to_tx(conn.execute("SELECT * FROM transactions WHERE id = ?", (tx_id,)).fetchone())
    return {"transaction": updated}


@router.post("/transactions/{tx_id}/verify-reuse")
def verify_reuse_evidence(
    tx_id: str,
    payload: VerifyReuseRequest,
    token: dict = Depends(require_roles("admin")),
):
    with db_session() as conn:
        tx = conn.execute("SELECT * FROM transactions WHERE id = ?", (tx_id,)).fetchone()
        if not tx:
            raise HTTPException(status_code=404, detail="Transaction not found")
        if tx["status"] != "reuse_submitted":
            raise HTTPException(status_code=400, detail="Reuse evidence must be submitted before verification")

        user = get_user_by_id(conn, token["sub"])
        reviewer_name = user.get("org_name") or user["full_name"]
        now = utc_now()
        new_status = "reuse_verified" if payload.approve else "receipt_confirmed"

        conn.execute(
            """
            UPDATE transactions
            SET reuse_reviewer_notes = ?, status = ?, updated_at = ?
            WHERE id = ?
            """,
            (payload.reviewer_notes.strip(), new_status, now, tx_id),
        )
        if payload.approve:
            conn.execute(
                "UPDATE scrap_lots SET status = 'claimed', claimed_at = COALESCE(claimed_at, ?), updated_at = ? WHERE id = ?",
                (now, now, tx["lot_id"]),
            )

        append_custody_event(
            conn,
            lot_id=tx["lot_id"],
            transaction_id=tx_id,
            event_type="REUSE_VERIFIED" if payload.approve else "REUSE_EVIDENCE_RETURNED",
            actor_id=user["id"],
            actor_role="admin",
            actor_name=reviewer_name,
            quantity_kg=tx["accepted_quantity_kg"],
            evidence_ref=tx_id,
            summary=f"Reuse verification ({'approved' if payload.approve else 'returned'}): {payload.reviewer_notes}",
        )
        conn.commit()
        updated = row_to_tx(conn.execute("SELECT * FROM transactions WHERE id = ?", (tx_id,)).fetchone())
    return {"transaction": updated}


@router.get("/disputes")
def list_disputes(token: dict = Depends(get_current_token_payload)):
    with db_session() as conn:
        if token["role"] == "admin":
            rows = conn.execute("SELECT * FROM disputes ORDER BY created_at DESC").fetchall()
        else:
            rows = conn.execute(
                """
                SELECT d.* FROM disputes d
                JOIN transactions t ON d.transaction_id = t.id
                WHERE t.generator_user_id = ? OR t.buyer_user_id = ? OR t.collector_user_id = ?
                ORDER BY d.created_at DESC
                """,
                (token["sub"], token["sub"], token["sub"]),
            ).fetchall()
    return {"disputes": [dict(r) for r in rows]}


@router.post("/disputes/{dispute_id}/resolve")
def resolve_dispute(
    dispute_id: str,
    payload: ResolveDisputeRequest,
    token: dict = Depends(require_roles("admin")),
):
    with db_session() as conn:
        dispute = conn.execute("SELECT * FROM disputes WHERE id = ?", (dispute_id,)).fetchone()
        if not dispute:
            raise HTTPException(status_code=404, detail="Dispute not found")
        user = get_user_by_id(conn, token["sub"])
        now = utc_now()
        conn.execute(
            "UPDATE disputes SET status = 'resolved', resolution_notes = ? WHERE id = ?",
            (payload.resolution_notes.strip(), dispute_id),
        )
        conn.execute(
            "UPDATE transactions SET status = 'receipt_confirmed', updated_at = ? WHERE id = ?",
            (now, dispute["transaction_id"]),
        )
        conn.execute(
            "UPDATE scrap_lots SET status = 'claimed', claimed_at = COALESCE(claimed_at, ?), updated_at = ? WHERE id = ?",
            (now, now, dispute["lot_id"]),
        )
        append_custody_event(
            conn,
            lot_id=dispute["lot_id"],
            transaction_id=dispute["transaction_id"],
            event_type="DISPUTE_RESOLVED",
            actor_id=user["id"],
            actor_role="admin",
            actor_name=user.get("org_name") or user["full_name"],
            quantity_kg=dispute["actual_kg"],
            evidence_ref=dispute_id,
            summary=f"Resolved quantity dispute {dispute_id}: {payload.resolution_notes}",
        )
        conn.commit()
        updated = dict(conn.execute("SELECT * FROM disputes WHERE id = ?", (dispute_id,)).fetchone())
    return {"dispute": updated}


@router.get("/events")
def get_custody_events(
    lot_id: Optional[str] = None,
    transaction_id: Optional[str] = None,
    limit: int = 100,
    offset: int = 0,
):
    safe_limit = max(1, min(limit, 200))
    safe_offset = max(0, offset)
    with db_session() as conn:
        if lot_id:
            rows = conn.execute(
                "SELECT * FROM custody_events WHERE lot_id = ? ORDER BY id DESC LIMIT ? OFFSET ?",
                (lot_id, safe_limit, safe_offset),
            ).fetchall()
        elif transaction_id:
            rows = conn.execute(
                "SELECT * FROM custody_events WHERE transaction_id = ? ORDER BY id DESC LIMIT ? OFFSET ?",
                (transaction_id, safe_limit, safe_offset),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM custody_events ORDER BY id DESC LIMIT ? OFFSET ?",
                (safe_limit, safe_offset),
            ).fetchall()
    return {"events": [dict(r) for r in rows]}


@router.get("/impact")
def get_impact():
    with db_session() as conn:
        return calculate_impact_metrics(conn)


@router.get("/dashboard")
def get_dashboard():
    with db_session() as conn:
        metrics = calculate_impact_metrics(conn)
        pending_lots = [
            row_to_lot(r)
            for r in conn.execute(
                "SELECT * FROM scrap_lots WHERE status = 'pending_verification' ORDER BY created_at DESC LIMIT 10"
            ).fetchall()
        ]
        recent_events = [
            dict(r) for r in conn.execute("SELECT * FROM custody_events ORDER BY id DESC LIMIT 6").fetchall()
        ]
    return {
        "metrics": metrics,
        "pending_lots": pending_lots,
        "recent_events": recent_events,
    }


@router.get("/admin/overview")
def admin_overview(token: dict = Depends(require_roles("admin"))):
    with db_session() as conn:
        users = [
            {
                "id": r["id"],
                "email": r["email"],
                "full_name": r["full_name"],
                "role": r["role"],
                "org_id": r["org_id"],
                "created_at": r["created_at"],
            }
            for r in conn.execute("SELECT * FROM users ORDER BY created_at DESC").fetchall()
        ]
        organizations = [dict(r) for r in conn.execute("SELECT * FROM organizations ORDER BY created_at DESC").fetchall()]
        disputes = [dict(r) for r in conn.execute("SELECT * FROM disputes ORDER BY created_at DESC").fetchall()]
    return {"users": users, "organizations": organizations, "disputes": disputes}
