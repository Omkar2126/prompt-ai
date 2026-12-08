import json
from typing import Any, List, Optional

from fastapi import APIRouter, Depends, HTTPException

from backend.ai_screening import manual_fallback_screening, run_gemini_screening
from backend.auth import get_optional_token_payload, require_roles
from backend.database import append_custody_event, db_session, row_to_lot, utc_now
from backend.helpers import get_user_by_id, next_id
from backend.schemas import (
    CreateLotRequest,
    DetailRequestPayload,
    DetailResponsePayload,
    ManualScreenRequest,
    UpdateLotRequest,
    VerifyLotRequest,
)

router = APIRouter(prefix="/api", tags=["lots-and-verification"])

UPDATABLE_LOT_FIELDS = {
    "title",
    "category",
    "subtype",
    "source_process",
    "quantity_kg",
    "unit",
    "condition_notes",
    "description",
    "approx_location",
    "region",
    "availability_status",
    "handling_requirements",
    "images_json",
    "estimated_value_inr",
    "restricted_flag",
}


@router.get("/lots")
def list_lots(
    status_filter: Optional[str] = None,
    category: Optional[str] = None,
    region: Optional[str] = None,
    condition: Optional[str] = None,
    min_qty: Optional[float] = None,
    q: Optional[str] = None,
    marketplace_only: bool = False,
    limit: int = 50,
    offset: int = 0,
    token: Optional[dict] = Depends(get_optional_token_payload),
):
    clauses: List[str] = []
    params: List[Any] = []

    if marketplace_only:
        clauses.append("status = 'verified' AND restricted_flag = 0")
    elif status_filter:
        clauses.append("status = ?")
        params.append(status_filter)
    elif not token or token.get("role") not in ("admin",):
        clauses.append("status != 'draft'")

    if category:
        clauses.append("LOWER(category) = LOWER(?)")
        params.append(category.strip())
    if region:
        clauses.append("LOWER(region) LIKE LOWER(?)")
        params.append(f"%{region.strip()}%")
    if condition:
        clauses.append("LOWER(condition_notes) LIKE LOWER(?)")
        params.append(f"%{condition.strip()}%")
    if min_qty is not None:
        clauses.append("quantity_kg >= ?")
        params.append(min_qty)
    if q:
        clauses.append("(LOWER(title) LIKE LOWER(?) OR LOWER(subtype) LIKE LOWER(?) OR LOWER(description) LIKE LOWER(?))")
        like = f"%{q.strip()}%"
        params.extend([like, like, like])

    safe_limit = max(1, min(limit, 200))
    safe_offset = max(0, offset)
    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with db_session() as conn:
        rows = conn.execute(
            f"SELECT * FROM scrap_lots {where_sql} ORDER BY created_at DESC LIMIT ? OFFSET ?",
            (*params, safe_limit, safe_offset),
        ).fetchall()
    return {"lots": [row_to_lot(r) for r in rows]}


@router.get("/lots/mine")
def list_my_lots(token: dict = Depends(require_roles("generator", "admin"))):
    with db_session() as conn:
        if token["role"] == "admin":
            rows = conn.execute("SELECT * FROM scrap_lots ORDER BY created_at DESC").fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM scrap_lots WHERE generator_user_id = ? ORDER BY created_at DESC",
                (token["sub"],),
            ).fetchall()
    return {"lots": [row_to_lot(r) for r in rows]}


@router.get("/lots/{lot_id}")
def get_lot_detail(lot_id: str, token: Optional[dict] = Depends(get_optional_token_payload)):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM scrap_lots WHERE id = ?", (lot_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Material listing not found")
        lot = row_to_lot(row)
        if lot["status"] == "draft":
            if not token or (token["role"] != "admin" and token["sub"] != lot["generator_user_id"]):
                raise HTTPException(status_code=403, detail="Draft listing is private to its generator")

        events = [
            dict(e)
            for e in conn.execute(
                "SELECT * FROM custody_events WHERE lot_id = ? ORDER BY id DESC", (lot_id,)
            ).fetchall()
        ]
        if token and (token["role"] == "admin" or token["sub"] == lot["generator_user_id"]):
            dr_rows = conn.execute(
                "SELECT * FROM detail_requests WHERE lot_id = ? ORDER BY created_at DESC", (lot_id,)
            ).fetchall()
        elif token:
            dr_rows = conn.execute(
                "SELECT * FROM detail_requests WHERE lot_id = ? AND buyer_user_id = ? ORDER BY created_at DESC",
                (lot_id, token["sub"]),
            ).fetchall()
        else:
            dr_rows = []
    return {"lot": lot, "events": events, "detail_requests": [dict(dr) for dr in dr_rows]}


@router.post("/lots", status_code=201)
def create_scrap_lot(payload: CreateLotRequest, token: dict = Depends(require_roles("generator", "admin"))):
    with db_session() as conn:
        user = get_user_by_id(conn, token["sub"])
        lot_id = next_id(conn, "scrap_lots", "LOT")
        now = utc_now()
        lot_status = "pending_verification" if payload.submit_for_verification else "draft"
        company = user.get("org_name") or user["full_name"]

        conn.execute(
            """
            INSERT INTO scrap_lots (
                id, generator_user_id, org_id, generator_company, title, category, subtype,
                source_process, quantity_kg, unit, condition_notes, description, approx_location,
                region, availability_status, handling_requirements, images_json, status,
                ai_status, estimated_value_inr, restricted_flag, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)
            """,
            (
                lot_id,
                user["id"],
                user.get("org_id"),
                company,
                payload.title.strip(),
                payload.category.strip(),
                payload.subtype.strip(),
                payload.source_process.strip(),
                payload.quantity_kg,
                payload.unit.strip(),
                payload.condition_notes.strip(),
                payload.description.strip(),
                payload.approx_location.strip(),
                payload.region.strip(),
                payload.availability_status.strip(),
                payload.handling_requirements.strip(),
                json.dumps(payload.images),
                lot_status,
                payload.estimated_value_inr,
                1 if payload.restricted_flag else 0,
                now,
                now,
            ),
        )

        append_custody_event(
            conn,
            lot_id=lot_id,
            event_type="LISTING_CREATED" if lot_status == "pending_verification" else "DRAFT_SAVED",
            actor_id=user["id"],
            actor_role=user["role"],
            actor_name=company,
            quantity_kg=payload.quantity_kg,
            summary=f"{'Submitted' if lot_status == 'pending_verification' else 'Saved draft'} {payload.quantity_kg} {payload.unit} of {payload.title}",
        )

        conn.commit()
        created = row_to_lot(conn.execute("SELECT * FROM scrap_lots WHERE id = ?", (lot_id,)).fetchone())
    return {"lot": created}


@router.patch("/lots/{lot_id}")
def update_scrap_lot(
    lot_id: str,
    payload: UpdateLotRequest,
    token: dict = Depends(require_roles("generator", "admin")),
):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM scrap_lots WHERE id = ?", (lot_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Lot not found")
        if token["role"] != "admin" and row["generator_user_id"] != token["sub"]:
            raise HTTPException(status_code=403, detail="Only the owning generator can edit this listing")
        if row["status"] in ("reserved", "claimed"):
            raise HTTPException(status_code=400, detail="Cannot edit a lot that is already reserved or claimed")

        updates = payload.model_dump(exclude_none=True)
        if "images" in updates:
            updates["images_json"] = json.dumps(updates.pop("images"))
        if "restricted_flag" in updates:
            updates["restricted_flag"] = 1 if updates["restricted_flag"] else 0

        safe_updates = {k: v for k, v in updates.items() if k in UPDATABLE_LOT_FIELDS}
        if safe_updates:
            safe_updates["updated_at"] = utc_now()
            set_clause = ", ".join(f"{k} = ?" for k in safe_updates.keys())
            conn.execute(f"UPDATE scrap_lots SET {set_clause} WHERE id = ?", (*safe_updates.values(), lot_id))
            conn.commit()

        updated = row_to_lot(conn.execute("SELECT * FROM scrap_lots WHERE id = ?", (lot_id,)).fetchone())
    return {"lot": updated}


@router.post("/lots/{lot_id}/submit")
def submit_draft_lot(lot_id: str, token: dict = Depends(require_roles("generator", "admin"))):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM scrap_lots WHERE id = ?", (lot_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Lot not found")
        if token["role"] != "admin" and row["generator_user_id"] != token["sub"]:
            raise HTTPException(status_code=403, detail="Only the owning generator can submit this draft")
        if row["status"] not in ("draft", "rejected"):
            raise HTTPException(status_code=400, detail="Only draft or rejected lots can be submitted for verification")

        user = get_user_by_id(conn, token["sub"])
        now = utc_now()
        conn.execute("UPDATE scrap_lots SET status = 'pending_verification', updated_at = ? WHERE id = ?", (now, lot_id))
        append_custody_event(
            conn,
            lot_id=lot_id,
            event_type="SUBMITTED_FOR_VERIFICATION",
            actor_id=user["id"],
            actor_role=user["role"],
            actor_name=user.get("org_name") or user["full_name"],
            quantity_kg=row["quantity_kg"],
            summary=f"Submitted {row['title']} for human QA verification",
        )
        conn.commit()
        updated = row_to_lot(conn.execute("SELECT * FROM scrap_lots WHERE id = ?", (lot_id,)).fetchone())
    return {"lot": updated}


@router.post("/lots/{lot_id}/ai-screen")
def ai_screen_lot(lot_id: str, token: dict = Depends(require_roles("generator", "admin"))):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM scrap_lots WHERE id = ?", (lot_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Lot not found")
        lot = row_to_lot(row)
        if token["role"] != "admin" and lot["generator_user_id"] != token["sub"]:
            raise HTTPException(status_code=403, detail="Unauthorized to run AI screening on this lot")

        screening = run_gemini_screening(
            title=lot["title"],
            category=lot["category"],
            subtype=lot["subtype"],
            source_process=lot["source_process"],
            condition_notes=lot["condition_notes"],
            description=lot["description"],
            handling_requirements=lot["handling_requirements"],
            images=lot["images"],
        )
        ai_status = "completed" if screening["source"] == "gemini-vision" else "fallback_manual"
        now = utc_now()
        conn.execute(
            "UPDATE scrap_lots SET ai_screening_json = ?, ai_status = ?, updated_at = ? WHERE id = ?",
            (json.dumps(screening), ai_status, now, lot_id),
        )

        user = get_user_by_id(conn, token["sub"])
        append_custody_event(
            conn,
            lot_id=lot_id,
            event_type="AI_ADVISORY_TRIAGE",
            actor_id=user["id"],
            actor_role="system",
            actor_name=f"AI Screening ({screening['source']})",
            quantity_kg=lot["quantity_kg"],
            summary=screening["advisory_summary"],
        )
        conn.commit()
        updated = row_to_lot(conn.execute("SELECT * FROM scrap_lots WHERE id = ?", (lot_id,)).fetchone())
    return {"lot": updated, "screening": screening}


@router.post("/lots/{lot_id}/manual-screen")
def manual_screen_lot(
    lot_id: str,
    payload: ManualScreenRequest,
    token: dict = Depends(require_roles("generator", "admin")),
):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM scrap_lots WHERE id = ?", (lot_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Lot not found")
        lot = row_to_lot(row)
        if token["role"] != "admin" and lot["generator_user_id"] != token["sub"]:
            raise HTTPException(status_code=403, detail="Unauthorized")

        screening = manual_fallback_screening(
            title=lot["title"],
            category=lot["category"],
            subtype=lot["subtype"],
            condition_notes=lot["condition_notes"],
            description=lot["description"],
            handling_requirements=lot["handling_requirements"],
            images=lot["images"],
            manual_override=payload.model_dump(),
        )
        now = utc_now()
        conn.execute(
            "UPDATE scrap_lots SET ai_screening_json = ?, ai_status = 'fallback_manual', updated_at = ? WHERE id = ?",
            (json.dumps(screening), now, lot_id),
        )
        user = get_user_by_id(conn, token["sub"])
        append_custody_event(
            conn,
            lot_id=lot_id,
            event_type="MANUAL_ADVISORY_CLASSIFICATION",
            actor_id=user["id"],
            actor_role=user["role"],
            actor_name=user.get("org_name") or user["full_name"],
            quantity_kg=lot["quantity_kg"],
            summary=screening["advisory_summary"],
        )
        conn.commit()
        updated = row_to_lot(conn.execute("SELECT * FROM scrap_lots WHERE id = ?", (lot_id,)).fetchone())
    return {"lot": updated, "screening": screening}


@router.post("/lots/{lot_id}/verify")
def verify_scrap_lot(
    lot_id: str,
    payload: VerifyLotRequest,
    token: dict = Depends(require_roles("admin")),
):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM scrap_lots WHERE id = ?", (lot_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Scrap lot not found")
        if row["status"] in ("reserved", "claimed"):
            raise HTTPException(status_code=400, detail="Cannot re-verify a lot already reserved or claimed")

        user = get_user_by_id(conn, token["sub"])
        verifier_name = user.get("org_name") or user["full_name"]
        new_status = "verified" if payload.approve else "rejected"
        now = utc_now()

        conn.execute(
            """
            UPDATE scrap_lots
            SET status = ?, tester_name = ?, verified_grade = ?, purity_percent = ?,
                tester_notes = ?, verified_at = ?, restricted_flag = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                new_status,
                verifier_name,
                payload.verified_grade.strip(),
                payload.purity_percent,
                payload.tester_notes.strip(),
                now,
                1 if payload.restricted_flag else 0,
                now,
                lot_id,
            ),
        )
        append_custody_event(
            conn,
            lot_id=lot_id,
            event_type="VERIFICATION_APPROVED" if payload.approve else "VERIFICATION_REJECTED",
            actor_id=user["id"],
            actor_role="admin",
            actor_name=verifier_name,
            quantity_kg=row["quantity_kg"],
            evidence_ref=f"QA-{lot_id}",
            summary=f"Grade: {payload.verified_grade} ({payload.purity_percent}% purity) — {payload.tester_notes}",
        )
        conn.commit()
        updated = row_to_lot(conn.execute("SELECT * FROM scrap_lots WHERE id = ?", (lot_id,)).fetchone())
    return {"lot": updated}


@router.post("/lots/{lot_id}/detail-requests", status_code=201)
def create_detail_request(
    lot_id: str,
    payload: DetailRequestPayload,
    token: dict = Depends(require_roles("buyer", "admin")),
):
    with db_session() as conn:
        lot = conn.execute("SELECT id, status FROM scrap_lots WHERE id = ?", (lot_id,)).fetchone()
        if not lot:
            raise HTTPException(status_code=404, detail="Lot not found")
        if lot["status"] == "draft":
            raise HTTPException(status_code=403, detail="Cannot request details on a private draft lot")
        user = get_user_by_id(conn, token["sub"])
        req_id = next_id(conn, "detail_requests", "DR")
        now = utc_now()
        conn.execute(
            """
            INSERT INTO detail_requests (id, lot_id, buyer_user_id, buyer_company, message, status, created_at)
            VALUES (?, ?, ?, ?, ?, 'open', ?)
            """,
            (req_id, lot_id, user["id"], user.get("org_name") or user["full_name"], payload.message.strip(), now),
        )
        conn.commit()
        created = dict(conn.execute("SELECT * FROM detail_requests WHERE id = ?", (req_id,)).fetchone())
    return {"detail_request": created}


@router.post("/detail-requests/{req_id}/respond")
def respond_detail_request(
    req_id: str,
    payload: DetailResponsePayload,
    token: dict = Depends(require_roles("generator", "admin")),
):
    with db_session() as conn:
        dr = conn.execute("SELECT * FROM detail_requests WHERE id = ?", (req_id,)).fetchone()
        if not dr:
            raise HTTPException(status_code=404, detail="Detail request not found")
        lot = conn.execute("SELECT generator_user_id FROM scrap_lots WHERE id = ?", (dr["lot_id"],)).fetchone()
        if token["role"] != "admin" and lot["generator_user_id"] != token["sub"]:
            raise HTTPException(status_code=403, detail="Only the owning generator can respond")
        conn.execute(
            "UPDATE detail_requests SET response = ?, status = 'answered' WHERE id = ?",
            (payload.response.strip(), req_id),
        )
        conn.commit()
        updated = dict(conn.execute("SELECT * FROM detail_requests WHERE id = ?", (req_id,)).fetchone())
    return {"detail_request": updated}
