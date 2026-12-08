from fastapi import APIRouter, Depends, HTTPException

from backend.auth import get_current_token_payload, require_roles
from backend.database import append_custody_event, db_session, row_to_lot, row_to_tx, utc_now
from backend.helpers import get_user_by_id, next_id
from backend.matching import evaluate_match
from backend.schemas import OfferRequest, OfferResponseRequest, RequirementRequest

router = APIRouter(prefix="/api", tags=["matching-and-offers"])


@router.get("/requirements")
def list_requirements(token: dict = Depends(get_current_token_payload)):
    with db_session() as conn:
        if token["role"] == "admin":
            rows = conn.execute("SELECT * FROM buyer_requirements ORDER BY created_at DESC").fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM buyer_requirements WHERE buyer_user_id = ? ORDER BY created_at DESC",
                (token["sub"],),
            ).fetchall()
    return {"requirements": [dict(r) for r in rows]}


@router.post("/requirements", status_code=201)
def create_requirement(payload: RequirementRequest, token: dict = Depends(require_roles("buyer", "admin"))):
    if payload.min_quantity_kg > payload.max_quantity_kg:
        raise HTTPException(status_code=400, detail="min_quantity_kg cannot exceed max_quantity_kg")
    with db_session() as conn:
        user = get_user_by_id(conn, token["sub"])
        req_id = next_id(conn, "buyer_requirements", "REQ")
        now = utc_now()
        conn.execute(
            """
            INSERT INTO buyer_requirements (
                id, buyer_user_id, buyer_org_name, material_category, subtype, required_specs,
                min_quantity_kg, max_quantity_kg, preferred_region, max_distance_band,
                required_availability, exclude_hazards, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                req_id,
                user["id"],
                user.get("org_name") or user["full_name"],
                payload.material_category.strip(),
                payload.subtype.strip(),
                payload.required_specs.strip(),
                payload.min_quantity_kg,
                payload.max_quantity_kg,
                payload.preferred_region.strip(),
                payload.max_distance_band.strip(),
                payload.required_availability.strip(),
                1 if payload.exclude_hazards else 0,
                now,
            ),
        )
        conn.commit()
        created = dict(conn.execute("SELECT * FROM buyer_requirements WHERE id = ?", (req_id,)).fetchone())
    return {"requirement": created}


@router.get("/matching/{requirement_id}")
def run_matching_for_requirement(requirement_id: str, token: dict = Depends(require_roles("buyer", "admin"))):
    with db_session() as conn:
        req_row = conn.execute("SELECT * FROM buyer_requirements WHERE id = ?", (requirement_id,)).fetchone()
        if not req_row:
            raise HTTPException(status_code=404, detail="Buyer requirement not found")
        req = dict(req_row)
        if token["role"] != "admin" and req["buyer_user_id"] != token["sub"]:
            raise HTTPException(status_code=403, detail="Cannot evaluate matching for another buyer's requirement")
        lot_rows = conn.execute("SELECT * FROM scrap_lots WHERE status != 'draft' ORDER BY created_at DESC").fetchall()
        lots = [row_to_lot(r) for r in lot_rows]

    results = [evaluate_match(lot, req) for lot in lots]
    results.sort(key=lambda r: (r["excluded"], -r["score"]))
    return {"requirement": req, "matches": results}


@router.get("/offers")
def list_offers(token: dict = Depends(get_current_token_payload)):
    base_sql = """
        SELECT o.*, l.title AS lot_title, l.generator_user_id, l.generator_company
        FROM offers o
        JOIN scrap_lots l ON o.lot_id = l.id
    """
    with db_session() as conn:
        if token["role"] == "admin":
            rows = conn.execute(f"{base_sql} ORDER BY o.created_at DESC").fetchall()
        elif token["role"] == "buyer":
            rows = conn.execute(f"{base_sql} WHERE o.buyer_user_id = ? ORDER BY o.created_at DESC", (token["sub"],)).fetchall()
        elif token["role"] == "generator":
            rows = conn.execute(f"{base_sql} WHERE l.generator_user_id = ? ORDER BY o.created_at DESC", (token["sub"],)).fetchall()
        else:
            rows = []
    return {"offers": [dict(r) for r in rows]}


@router.post("/offers", status_code=201)
def create_offer(payload: OfferRequest, token: dict = Depends(require_roles("buyer", "admin"))):
    with db_session() as conn:
        lot_row = conn.execute("SELECT * FROM scrap_lots WHERE id = ?", (payload.lot_id,)).fetchone()
        if not lot_row:
            raise HTTPException(status_code=404, detail="Material lot not found")
        if lot_row["status"] != "verified":
            raise HTTPException(
                status_code=400,
                detail=f"Cannot submit offer for lot in '{lot_row['status']}' state. Verification required first.",
            )
        if lot_row["restricted_flag"]:
            raise HTTPException(status_code=400, detail="Restricted materials cannot receive marketplace offers")
        if payload.requested_quantity_kg > lot_row["quantity_kg"]:
            raise HTTPException(
                status_code=400,
                detail=f"Requested quantity ({payload.requested_quantity_kg} kg) exceeds available ({lot_row['quantity_kg']} kg)",
            )

        user = get_user_by_id(conn, token["sub"])
        buyer_company = user.get("org_name") or user["full_name"]
        offer_id = next_id(conn, "offers", "OFF")
        now = utc_now()

        conn.execute(
            """
            INSERT INTO offers (
                id, lot_id, buyer_user_id, buyer_company, requested_quantity_kg,
                proposed_price_basis, terms, acceptance_criteria, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
            """,
            (
                offer_id,
                payload.lot_id,
                user["id"],
                buyer_company,
                payload.requested_quantity_kg,
                payload.proposed_price_basis.strip(),
                payload.terms.strip(),
                payload.acceptance_criteria.strip(),
                now,
                now,
            ),
        )
        append_custody_event(
            conn,
            lot_id=payload.lot_id,
            event_type="OFFER_SUBMITTED",
            actor_id=user["id"],
            actor_role=user["role"],
            actor_name=buyer_company,
            quantity_kg=payload.requested_quantity_kg,
            evidence_ref=offer_id,
            summary=f"Submitted offer for {payload.requested_quantity_kg} kg ({payload.proposed_price_basis})",
        )
        conn.commit()
        created = dict(conn.execute("SELECT * FROM offers WHERE id = ?", (offer_id,)).fetchone())
    return {"offer": created}


@router.post("/offers/{offer_id}/respond")
def respond_to_offer(
    offer_id: str,
    payload: OfferResponseRequest,
    token: dict = Depends(require_roles("generator", "admin")),
):
    with db_session() as conn:
        offer = conn.execute("SELECT * FROM offers WHERE id = ?", (offer_id,)).fetchone()
        if not offer:
            raise HTTPException(status_code=404, detail="Offer not found")
        lot = conn.execute("SELECT * FROM scrap_lots WHERE id = ?", (offer["lot_id"],)).fetchone()
        if token["role"] != "admin" and lot["generator_user_id"] != token["sub"]:
            raise HTTPException(status_code=403, detail="Only the listing generator can respond to this offer")
        if offer["status"] in ("accepted", "rejected"):
            raise HTTPException(status_code=400, detail=f"Offer is already '{offer['status']}'")

        user = get_user_by_id(conn, token["sub"])
        actor_name = user.get("org_name") or user["full_name"]
        now = utc_now()

        status_map = {
            "accept": "accepted",
            "reject": "rejected",
            "request_changes": "changes_requested",
        }
        new_offer_status = status_map[payload.action]
        conn.execute(
            "UPDATE offers SET status = ?, generator_response_note = ?, updated_at = ? WHERE id = ?",
            (new_offer_status, payload.note.strip(), now, offer_id),
        )

        tx_created = None
        if payload.action == "accept":
            if lot["status"] != "verified":
                raise HTTPException(status_code=400, detail="Lot is no longer available for offer acceptance")

            collector_row = conn.execute(
                """
                SELECT u.id, COALESCE(o.name, u.full_name) AS company_name
                FROM users u LEFT JOIN organizations o ON u.org_id = o.id
                WHERE u.role = 'collector' ORDER BY u.created_at ASC LIMIT 1
                """
            ).fetchone()
            collector_id = collector_row["id"] if collector_row else None
            collector_company = collector_row["company_name"] if collector_row else None
            tx_status = "collector_assigned" if collector_id else "offer_accepted"

            tx_id = next_id(conn, "transactions", "TX")
            conn.execute(
                """
                INSERT INTO transactions (
                    id, lot_id, offer_id, generator_user_id, buyer_user_id, collector_user_id,
                    generator_company, buyer_company, collector_company, agreed_quantity_kg,
                    status, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    tx_id,
                    lot["id"],
                    offer_id,
                    lot["generator_user_id"],
                    offer["buyer_user_id"],
                    collector_id,
                    lot["generator_company"],
                    offer["buyer_company"],
                    collector_company,
                    offer["requested_quantity_kg"],
                    tx_status,
                    now,
                    now,
                ),
            )
            conn.execute(
                "UPDATE scrap_lots SET status = 'reserved', buyer_company = ?, updated_at = ? WHERE id = ?",
                (offer["buyer_company"], now, lot["id"]),
            )
            append_custody_event(
                conn,
                lot_id=lot["id"],
                transaction_id=tx_id,
                event_type="OFFER_ACCEPTED",
                actor_id=user["id"],
                actor_role=user["role"],
                actor_name=actor_name,
                quantity_kg=offer["requested_quantity_kg"],
                evidence_ref=offer_id,
                summary=f"Accepted offer from {offer['buyer_company']} for {offer['requested_quantity_kg']} kg",
            )
            if collector_id:
                append_custody_event(
                    conn,
                    lot_id=lot["id"],
                    transaction_id=tx_id,
                    event_type="COLLECTOR_ASSIGNED",
                    actor_id=user["id"],
                    actor_role="system",
                    actor_name=collector_company or "Collector Partner",
                    quantity_kg=offer["requested_quantity_kg"],
                    evidence_ref=tx_id,
                    summary=f"Collection task queued for {collector_company}",
                )
            tx_created = row_to_tx(conn.execute("SELECT * FROM transactions WHERE id = ?", (tx_id,)).fetchone())
        else:
            append_custody_event(
                conn,
                lot_id=lot["id"],
                event_type=f"OFFER_{new_offer_status.upper()}",
                actor_id=user["id"],
                actor_role=user["role"],
                actor_name=actor_name,
                quantity_kg=offer["requested_quantity_kg"],
                evidence_ref=offer_id,
                summary=f"Offer {offer_id} marked '{new_offer_status}': {payload.note}",
            )

        conn.commit()
        updated_offer = dict(conn.execute("SELECT * FROM offers WHERE id = ?", (offer_id,)).fetchone())
    return {"offer": updated_offer, "transaction": tx_created}
