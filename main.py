import base64
import json
import mimetypes
import secrets
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import Depends, FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from backend.ai_screening import manual_fallback_screening, run_gemini_screening
from backend.auth import (
    VALID_ROLES,
    create_access_token,
    get_current_token_payload,
    get_optional_token_payload,
    hash_password,
    require_roles,
    verify_password,
)
from backend.config import (
    GEMINI_API_KEY,
    IS_SERVERLESS,
    SUPABASE_SERVICE_ROLE_KEY,
    SUPABASE_STORAGE_BUCKET,
    SUPABASE_URL,
    UPLOAD_DIR,
)
from backend.database import (
    append_custody_event,
    get_conn,
    init_db,
    is_postgres,
    row_to_lot,
    row_to_tx,
    utc_now,
)
from backend.impact import calculate_impact_metrics
from backend.matching import evaluate_match

init_db()

app = FastAPI(
    title="ECO LOOP CHAIN API",
    description="Industrial by-product discovery, AI advisory screening, explainable matching, collector custody, and evidence-backed reuse platform.",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")

ALLOWED_IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".pdf"}
MAX_UPLOAD_BYTES = 5 * 1024 * 1024


def _get_user_by_id(conn, user_id: str) -> Dict[str, Any]:
    row = conn.execute(
        """
        SELECT u.id, u.email, u.full_name, u.role, u.org_id, u.created_at,
               o.name AS org_name, o.region AS org_region
        FROM users u
        LEFT JOIN organizations o ON u.org_id = o.id
        WHERE u.id = ?
        """,
        (user_id,),
    ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="User not found")
    return dict(row)


def _next_id(conn, table: str, prefix: str, start: int = 101) -> str:
    cnt = conn.execute(f"SELECT COUNT(*) AS cnt FROM {table}").fetchone()["cnt"]
    return f"{prefix}-{start + cnt}-{secrets.token_hex(2).upper()}"


class RegisterRequest(BaseModel):
    email: str = Field(..., min_length=4)
    password: str = Field(..., min_length=6)
    full_name: str = Field(..., min_length=2)
    role: str = Field(..., pattern="^(generator|buyer|collector|admin)$")


class LoginRequest(BaseModel):
    email: str
    password: str


class OnboardOrgRequest(BaseModel):
    name: str = Field(..., min_length=2)
    industry_sector: str = Field(..., min_length=2)
    cluster_location: str = Field(..., min_length=2)
    region: str = Field(..., min_length=2)
    registration_no: str = Field(..., min_length=2)


class CreateLotRequest(BaseModel):
    title: str = Field(..., min_length=2)
    category: str = Field(..., min_length=2)
    subtype: str = Field(default="")
    source_process: str = Field(default="")
    quantity_kg: float = Field(..., gt=0)
    unit: str = Field(default="kg")
    condition_notes: str = Field(..., min_length=2)
    description: str = Field(default="")
    approx_location: str = Field(..., min_length=2)
    region: str = Field(default="Pune")
    availability_status: str = Field(default="Immediate")
    handling_requirements: str = Field(default="Standard forklift & dry pallet")
    images: List[str] = Field(default_factory=list)
    estimated_value_inr: float = Field(default=25000.0, ge=0)
    restricted_flag: bool = Field(default=False)
    submit_for_verification: bool = Field(default=True)


class UpdateLotRequest(BaseModel):
    title: Optional[str] = None
    category: Optional[str] = None
    subtype: Optional[str] = None
    source_process: Optional[str] = None
    quantity_kg: Optional[float] = Field(default=None, gt=0)
    unit: Optional[str] = None
    condition_notes: Optional[str] = None
    description: Optional[str] = None
    approx_location: Optional[str] = None
    region: Optional[str] = None
    availability_status: Optional[str] = None
    handling_requirements: Optional[str] = None
    images: Optional[List[str]] = None
    estimated_value_inr: Optional[float] = Field(default=None, ge=0)
    restricted_flag: Optional[bool] = None


class ManualScreenRequest(BaseModel):
    suggested_categories: List[str]
    visible_characteristics: List[str]
    missing_specifications: List[str]
    uncertainty_notes: str
    hazard_or_residue_flags: List[str] = Field(default_factory=list)
    advisory_summary: str


class VerifyLotRequest(BaseModel):
    verified_grade: str = Field(..., min_length=1)
    purity_percent: float = Field(..., ge=0, le=100)
    tester_notes: str = Field(..., min_length=2)
    approve: bool = Field(default=True)
    restricted_flag: bool = Field(default=False)


class RequirementRequest(BaseModel):
    material_category: str = Field(..., min_length=2)
    subtype: str = Field(default="")
    required_specs: str = Field(default="")
    min_quantity_kg: float = Field(default=50, ge=0)
    max_quantity_kg: float = Field(default=1000, gt=0)
    preferred_region: str = Field(default="Pune")
    max_distance_band: str = Field(default="regional")
    required_availability: str = Field(default="Immediate")
    exclude_hazards: bool = Field(default=True)


class OfferRequest(BaseModel):
    lot_id: str
    requested_quantity_kg: float = Field(..., gt=0)
    proposed_price_basis: str = Field(..., min_length=2)
    terms: str = Field(..., min_length=2)
    acceptance_criteria: str = Field(..., min_length=2)


class OfferResponseRequest(BaseModel):
    action: str = Field(..., pattern="^(accept|reject|request_changes)$")
    note: str = Field(default="")


class PickupRecordRequest(BaseModel):
    actual_collected_kg: float = Field(..., gt=0)
    pickup_notes: str = Field(..., min_length=2)
    pickup_evidence: List[str] = Field(default_factory=list)
    confirm_handover: bool = Field(default=True)


class ReceiptConfirmRequest(BaseModel):
    received_quantity_kg: float = Field(..., gt=0)
    accepted_quantity_kg: float = Field(..., ge=0)
    discrepancy_note: Optional[str] = None


class ReuseEvidenceRequest(BaseModel):
    reuse_summary: str = Field(..., min_length=4)
    reuse_evidence: List[str] = Field(default_factory=list)


class VerifyReuseRequest(BaseModel):
    approve: bool = Field(default=True)
    reviewer_notes: str = Field(..., min_length=2)


class ResolveDisputeRequest(BaseModel):
    resolution_notes: str = Field(..., min_length=2)


class DetailRequestPayload(BaseModel):
    message: str = Field(..., min_length=3)


class DetailResponsePayload(BaseModel):
    response: str = Field(..., min_length=2)


@app.get("/")
@app.get("/api/health")
def health_check():
    return {
        "service": "ECO LOOP CHAIN API",
        "status": "running",
        "database": "supabase-postgres" if is_postgres() else "sqlite",
        "gemini_configured": bool(GEMINI_API_KEY),
        "roles": list(VALID_ROLES),
    }


@app.post("/api/auth/register", status_code=201)
def register(payload: RegisterRequest):
    conn = get_conn()
    email = payload.email.strip().lower()
    existing = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
    if existing:
        conn.close()
        raise HTTPException(status_code=400, detail="Email is already registered")

    user_id = f"USR-{secrets.token_hex(4).upper()}"
    now = utc_now()
    conn.execute(
        """
        INSERT INTO users (id, email, password_hash, full_name, role, org_id, created_at)
        VALUES (?, ?, ?, ?, ?, NULL, ?)
        """,
        (user_id, email, hash_password(payload.password), payload.full_name.strip(), payload.role, now),
    )
    conn.commit()
    user = _get_user_by_id(conn, user_id)
    conn.close()
    token = create_access_token(user_id, payload.role, email)
    return {"access_token": token, "user": user}


@app.post("/api/auth/login")
def login(payload: LoginRequest):
    conn = get_conn()
    email = payload.email.strip().lower()
    row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
    if not row or not verify_password(payload.password, row["password_hash"]):
        conn.close()
        raise HTTPException(status_code=401, detail="Invalid email or password")

    user = _get_user_by_id(conn, row["id"])
    conn.close()
    token = create_access_token(row["id"], row["role"], email)
    return {"access_token": token, "user": user}


@app.get("/api/auth/me")
def get_me(payload: dict = Depends(get_current_token_payload)):
    conn = get_conn()
    user = _get_user_by_id(conn, payload["sub"])
    org = None
    if user.get("org_id"):
        org_row = conn.execute("SELECT * FROM organizations WHERE id = ?", (user["org_id"],)).fetchone()
        org = dict(org_row) if org_row else None
    conn.close()
    return {"user": user, "organization": org}


@app.post("/api/organizations/onboard")
def onboard_organization(payload: OnboardOrgRequest, token: dict = Depends(get_current_token_payload)):
    conn = get_conn()
    user = _get_user_by_id(conn, token["sub"])
    now = utc_now()
    if user.get("org_id"):
        org_id = user["org_id"]
        conn.execute(
            """
            UPDATE organizations
            SET name = ?, industry_sector = ?, cluster_location = ?, region = ?, registration_no = ?
            WHERE id = ?
            """,
            (
                payload.name.strip(),
                payload.industry_sector.strip(),
                payload.cluster_location.strip(),
                payload.region.strip(),
                payload.registration_no.strip(),
                org_id,
            ),
        )
    else:
        org_id = f"ORG-{secrets.token_hex(4).upper()}"
        conn.execute(
            """
            INSERT INTO organizations (
                id, name, role_type, industry_sector, cluster_location, region, registration_no, verified_org, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
            """,
            (
                org_id,
                payload.name.strip(),
                user["role"],
                payload.industry_sector.strip(),
                payload.cluster_location.strip(),
                payload.region.strip(),
                payload.registration_no.strip(),
                now,
            ),
        )
        conn.execute("UPDATE users SET org_id = ? WHERE id = ?", (org_id, user["id"]))

    conn.commit()
    updated_user = _get_user_by_id(conn, user["id"])
    org_row = conn.execute("SELECT * FROM organizations WHERE id = ?", (org_id,)).fetchone()
    conn.close()
    return {"user": updated_user, "organization": dict(org_row)}


@app.post("/api/uploads")
async def upload_evidence_files(
    files: List[UploadFile] = File(...),
    token: dict = Depends(get_current_token_payload),
):
    saved_urls: List[str] = []
    for file in files:
        ext = Path(file.filename or "upload.jpg").suffix.lower()
        if ext not in ALLOWED_IMAGE_EXTENSIONS:
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported file type '{ext}'. Allowed: {sorted(ALLOWED_IMAGE_EXTENSIONS)}",
            )
        content = await file.read()
        if len(content) > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=400, detail=f"File '{file.filename}' exceeds 5 MB limit")

        safe_name = f"{token['sub']}_{secrets.token_hex(6)}{ext}"
        mime_type = file.content_type or mimetypes.guess_type(safe_name)[0] or "application/octet-stream"

        if SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY:
            upload_endpoint = f"{SUPABASE_URL}/storage/v1/object/{SUPABASE_STORAGE_BUCKET}/{safe_name}"
            req = urllib.request.Request(
                upload_endpoint,
                data=content,
                headers={
                    "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
                    "apikey": SUPABASE_SERVICE_ROLE_KEY,
                    "Content-Type": mime_type,
                    "x-upsert": "true",
                },
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=15) as resp:
                if resp.status not in (200, 201):
                    raise HTTPException(status_code=502, detail="Supabase Storage upload failed")
            saved_urls.append(f"{SUPABASE_URL}/storage/v1/object/public/{SUPABASE_STORAGE_BUCKET}/{safe_name}")
        elif IS_SERVERLESS:
            if len(content) > 1_500_000:
                raise HTTPException(
                    status_code=400,
                    detail="File exceeds 1.5 MB serverless inline limit (configure SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY for larger files)",
                )
            b64 = base64.b64encode(content).decode("ascii")
            saved_urls.append(f"data:{mime_type};base64,{b64}")
        else:
            dest = UPLOAD_DIR / safe_name
            dest.write_bytes(content)
            saved_urls.append(f"/uploads/{safe_name}")

    return {"urls": saved_urls}


@app.get("/api/lots")
def list_lots(
    status_filter: Optional[str] = None,
    category: Optional[str] = None,
    region: Optional[str] = None,
    condition: Optional[str] = None,
    min_qty: Optional[float] = None,
    q: Optional[str] = None,
    marketplace_only: bool = False,
    token: Optional[dict] = Depends(get_optional_token_payload),
):
    conn = get_conn()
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

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    rows = conn.execute(f"SELECT * FROM scrap_lots {where_sql} ORDER BY created_at DESC", params).fetchall()
    lots = [row_to_lot(r) for r in rows]
    conn.close()
    return {"lots": lots}


@app.get("/api/lots/mine")
def list_my_lots(token: dict = Depends(require_roles("generator", "admin"))):
    conn = get_conn()
    if token["role"] == "admin":
        rows = conn.execute("SELECT * FROM scrap_lots ORDER BY created_at DESC").fetchall()
    else:
        rows = conn.execute(
            "SELECT * FROM scrap_lots WHERE generator_user_id = ? ORDER BY created_at DESC",
            (token["sub"],),
        ).fetchall()
    lots = [row_to_lot(r) for r in rows]
    conn.close()
    return {"lots": lots}


@app.get("/api/lots/{lot_id}")
def get_lot_detail(lot_id: str, token: Optional[dict] = Depends(get_optional_token_payload)):
    conn = get_conn()
    row = conn.execute("SELECT * FROM scrap_lots WHERE id = ?", (lot_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Material listing not found")
    lot = row_to_lot(row)
    if lot["status"] == "draft":
        if not token or (token["role"] != "admin" and token["sub"] != lot["generator_user_id"]):
            conn.close()
            raise HTTPException(status_code=403, detail="Draft listing is private to its generator")

    events = [
        dict(e)
        for e in conn.execute(
            "SELECT * FROM custody_events WHERE lot_id = ? ORDER BY id DESC", (lot_id,)
        ).fetchall()
    ]
    detail_reqs = [
        dict(dr)
        for dr in conn.execute(
            "SELECT * FROM detail_requests WHERE lot_id = ? ORDER BY created_at DESC", (lot_id,)
        ).fetchall()
    ]
    conn.close()
    return {"lot": lot, "events": events, "detail_requests": detail_reqs}


@app.post("/api/lots", status_code=201)
def create_scrap_lot(payload: CreateLotRequest, token: dict = Depends(require_roles("generator", "admin"))):
    conn = get_conn()
    user = _get_user_by_id(conn, token["sub"])
    lot_id = _next_id(conn, "scrap_lots", "LOT")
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
    conn.close()
    return {"lot": created}


@app.patch("/api/lots/{lot_id}")
def update_scrap_lot(
    lot_id: str,
    payload: UpdateLotRequest,
    token: dict = Depends(require_roles("generator", "admin")),
):
    conn = get_conn()
    row = conn.execute("SELECT * FROM scrap_lots WHERE id = ?", (lot_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Lot not found")
    if token["role"] != "admin" and row["generator_user_id"] != token["sub"]:
        conn.close()
        raise HTTPException(status_code=403, detail="Only the owning generator can edit this listing")
    if row["status"] in ("reserved", "claimed"):
        conn.close()
        raise HTTPException(status_code=400, detail="Cannot edit a lot that is already reserved or claimed")

    updates = payload.model_dump(exclude_none=True)
    if "images" in updates:
        updates["images_json"] = json.dumps(updates.pop("images"))
    if "restricted_flag" in updates:
        updates["restricted_flag"] = 1 if updates["restricted_flag"] else 0

    if updates:
        updates["updated_at"] = utc_now()
        set_clause = ", ".join(f"{k} = ?" for k in updates.keys())
        conn.execute(f"UPDATE scrap_lots SET {set_clause} WHERE id = ?", (*updates.values(), lot_id))
        conn.commit()

    updated = row_to_lot(conn.execute("SELECT * FROM scrap_lots WHERE id = ?", (lot_id,)).fetchone())
    conn.close()
    return {"lot": updated}


@app.post("/api/lots/{lot_id}/submit")
def submit_draft_lot(lot_id: str, token: dict = Depends(require_roles("generator", "admin"))):
    conn = get_conn()
    row = conn.execute("SELECT * FROM scrap_lots WHERE id = ?", (lot_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Lot not found")
    if token["role"] != "admin" and row["generator_user_id"] != token["sub"]:
        conn.close()
        raise HTTPException(status_code=403, detail="Only the owning generator can submit this draft")
    if row["status"] not in ("draft", "rejected"):
        conn.close()
        raise HTTPException(status_code=400, detail="Only draft or rejected lots can be submitted for verification")

    user = _get_user_by_id(conn, token["sub"])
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
    conn.close()
    return {"lot": updated}


@app.post("/api/lots/{lot_id}/ai-screen")
def ai_screen_lot(lot_id: str, token: dict = Depends(require_roles("generator", "admin"))):
    conn = get_conn()
    row = conn.execute("SELECT * FROM scrap_lots WHERE id = ?", (lot_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Lot not found")
    lot = row_to_lot(row)
    if token["role"] != "admin" and lot["generator_user_id"] != token["sub"]:
        conn.close()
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

    user = _get_user_by_id(conn, token["sub"])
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
    conn.close()
    return {"lot": updated, "screening": screening}


@app.post("/api/lots/{lot_id}/manual-screen")
def manual_screen_lot(
    lot_id: str,
    payload: ManualScreenRequest,
    token: dict = Depends(require_roles("generator", "admin")),
):
    conn = get_conn()
    row = conn.execute("SELECT * FROM scrap_lots WHERE id = ?", (lot_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Lot not found")
    lot = row_to_lot(row)
    if token["role"] != "admin" and lot["generator_user_id"] != token["sub"]:
        conn.close()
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
    user = _get_user_by_id(conn, token["sub"])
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
    conn.close()
    return {"lot": updated, "screening": screening}


@app.post("/api/lots/{lot_id}/verify")
def verify_scrap_lot(
    lot_id: str,
    payload: VerifyLotRequest,
    token: dict = Depends(require_roles("admin")),
):
    conn = get_conn()
    row = conn.execute("SELECT * FROM scrap_lots WHERE id = ?", (lot_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Scrap lot not found")
    if row["status"] in ("reserved", "claimed"):
        conn.close()
        raise HTTPException(status_code=400, detail="Cannot re-verify a lot already reserved or claimed")

    user = _get_user_by_id(conn, token["sub"])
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
    conn.close()
    return {"lot": updated}


@app.post("/api/lots/{lot_id}/detail-requests", status_code=201)
def create_detail_request(
    lot_id: str,
    payload: DetailRequestPayload,
    token: dict = Depends(require_roles("buyer", "admin")),
):
    conn = get_conn()
    lot = conn.execute("SELECT id FROM scrap_lots WHERE id = ?", (lot_id,)).fetchone()
    if not lot:
        conn.close()
        raise HTTPException(status_code=404, detail="Lot not found")
    user = _get_user_by_id(conn, token["sub"])
    req_id = _next_id(conn, "detail_requests", "DR")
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
    conn.close()
    return {"detail_request": created}


@app.post("/api/detail-requests/{req_id}/respond")
def respond_detail_request(
    req_id: str,
    payload: DetailResponsePayload,
    token: dict = Depends(require_roles("generator", "admin")),
):
    conn = get_conn()
    dr = conn.execute("SELECT * FROM detail_requests WHERE id = ?", (req_id,)).fetchone()
    if not dr:
        conn.close()
        raise HTTPException(status_code=404, detail="Detail request not found")
    lot = conn.execute("SELECT generator_user_id FROM scrap_lots WHERE id = ?", (dr["lot_id"],)).fetchone()
    if token["role"] != "admin" and lot["generator_user_id"] != token["sub"]:
        conn.close()
        raise HTTPException(status_code=403, detail="Only the owning generator can respond")
    conn.execute(
        "UPDATE detail_requests SET response = ?, status = 'answered' WHERE id = ?",
        (payload.response.strip(), req_id),
    )
    conn.commit()
    updated = dict(conn.execute("SELECT * FROM detail_requests WHERE id = ?", (req_id,)).fetchone())
    conn.close()
    return {"detail_request": updated}


@app.get("/api/requirements")
def list_requirements(token: dict = Depends(get_current_token_payload)):
    conn = get_conn()
    if token["role"] in ("admin", "generator"):
        rows = conn.execute("SELECT * FROM buyer_requirements ORDER BY created_at DESC").fetchall()
    else:
        rows = conn.execute(
            "SELECT * FROM buyer_requirements WHERE buyer_user_id = ? ORDER BY created_at DESC",
            (token["sub"],),
        ).fetchall()
    reqs = [dict(r) for r in rows]
    conn.close()
    return {"requirements": reqs}


@app.post("/api/requirements", status_code=201)
def create_requirement(payload: RequirementRequest, token: dict = Depends(require_roles("buyer", "admin"))):
    if payload.min_quantity_kg > payload.max_quantity_kg:
        raise HTTPException(status_code=400, detail="min_quantity_kg cannot exceed max_quantity_kg")
    conn = get_conn()
    user = _get_user_by_id(conn, token["sub"])
    req_id = _next_id(conn, "buyer_requirements", "REQ")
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
    conn.close()
    return {"requirement": created}


@app.get("/api/matching/{requirement_id}")
def run_matching_for_requirement(requirement_id: str, token: dict = Depends(get_current_token_payload)):
    conn = get_conn()
    req_row = conn.execute("SELECT * FROM buyer_requirements WHERE id = ?", (requirement_id,)).fetchone()
    if not req_row:
        conn.close()
        raise HTTPException(status_code=404, detail="Buyer requirement not found")
    req = dict(req_row)
    lot_rows = conn.execute("SELECT * FROM scrap_lots ORDER BY created_at DESC").fetchall()
    lots = [row_to_lot(r) for r in lot_rows]
    conn.close()

    results = [evaluate_match(lot, req) for lot in lots]
    results.sort(key=lambda r: (r["excluded"], -r["score"]))
    return {"requirement": req, "matches": results}


@app.get("/api/offers")
def list_offers(token: dict = Depends(get_current_token_payload)):
    conn = get_conn()
    base_sql = """
        SELECT o.*, l.title AS lot_title, l.generator_user_id, l.generator_company
        FROM offers o
        JOIN scrap_lots l ON o.lot_id = l.id
    """
    if token["role"] == "admin":
        rows = conn.execute(f"{base_sql} ORDER BY o.created_at DESC").fetchall()
    elif token["role"] == "buyer":
        rows = conn.execute(f"{base_sql} WHERE o.buyer_user_id = ? ORDER BY o.created_at DESC", (token["sub"],)).fetchall()
    elif token["role"] == "generator":
        rows = conn.execute(f"{base_sql} WHERE l.generator_user_id = ? ORDER BY o.created_at DESC", (token["sub"],)).fetchall()
    else:
        rows = []
    offers = [dict(r) for r in rows]
    conn.close()
    return {"offers": offers}


@app.post("/api/offers", status_code=201)
def create_offer(payload: OfferRequest, token: dict = Depends(require_roles("buyer", "admin"))):
    conn = get_conn()
    lot_row = conn.execute("SELECT * FROM scrap_lots WHERE id = ?", (payload.lot_id,)).fetchone()
    if not lot_row:
        conn.close()
        raise HTTPException(status_code=404, detail="Material lot not found")
    if lot_row["status"] != "verified":
        conn.close()
        raise HTTPException(
            status_code=400,
            detail=f"Cannot submit offer for lot in '{lot_row['status']}' state. Verification required first.",
        )
    if lot_row["restricted_flag"]:
        conn.close()
        raise HTTPException(status_code=400, detail="Restricted materials cannot receive marketplace offers")
    if payload.requested_quantity_kg > lot_row["quantity_kg"]:
        conn.close()
        raise HTTPException(
            status_code=400,
            detail=f"Requested quantity ({payload.requested_quantity_kg} kg) exceeds available ({lot_row['quantity_kg']} kg)",
        )

    user = _get_user_by_id(conn, token["sub"])
    buyer_company = user.get("org_name") or user["full_name"]
    offer_id = _next_id(conn, "offers", "OFF")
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
    conn.close()
    return {"offer": created}


@app.post("/api/offers/{offer_id}/respond")
def respond_to_offer(
    offer_id: str,
    payload: OfferResponseRequest,
    token: dict = Depends(require_roles("generator", "admin")),
):
    conn = get_conn()
    offer = conn.execute("SELECT * FROM offers WHERE id = ?", (offer_id,)).fetchone()
    if not offer:
        conn.close()
        raise HTTPException(status_code=404, detail="Offer not found")
    lot = conn.execute("SELECT * FROM scrap_lots WHERE id = ?", (offer["lot_id"],)).fetchone()
    if token["role"] != "admin" and lot["generator_user_id"] != token["sub"]:
        conn.close()
        raise HTTPException(status_code=403, detail="Only the listing generator can respond to this offer")
    if offer["status"] in ("accepted", "rejected"):
        conn.close()
        raise HTTPException(status_code=400, detail=f"Offer is already '{offer['status']}'")

    user = _get_user_by_id(conn, token["sub"])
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
            conn.close()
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

        tx_id = _next_id(conn, "transactions", "TX")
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
    conn.close()
    return {"offer": updated_offer, "transaction": tx_created}


@app.get("/api/transactions")
def list_transactions(token: dict = Depends(get_current_token_payload)):
    conn = get_conn()
    base_sql = """
        SELECT t.*, l.title AS lot_title
        FROM transactions t
        JOIN scrap_lots l ON t.lot_id = l.id
    """
    role = token["role"]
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
    txs = [row_to_tx(r) for r in rows]
    conn.close()
    return {"transactions": txs}


@app.post("/api/transactions/{tx_id}/accept-task")
def collector_accept_task(tx_id: str, token: dict = Depends(require_roles("collector", "admin"))):
    conn = get_conn()
    tx = conn.execute("SELECT * FROM transactions WHERE id = ?", (tx_id,)).fetchone()
    if not tx:
        conn.close()
        raise HTTPException(status_code=404, detail="Transaction not found")
    if tx["status"] not in ("offer_accepted", "collector_assigned"):
        conn.close()
        raise HTTPException(status_code=400, detail=f"Task cannot be accepted in '{tx['status']}' state")

    user = _get_user_by_id(conn, token["sub"])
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
    conn.close()
    return {"transaction": updated}


@app.post("/api/transactions/{tx_id}/pickup")
def collector_record_pickup(
    tx_id: str,
    payload: PickupRecordRequest,
    token: dict = Depends(require_roles("collector", "admin")),
):
    conn = get_conn()
    tx = conn.execute("SELECT * FROM transactions WHERE id = ?", (tx_id,)).fetchone()
    if not tx:
        conn.close()
        raise HTTPException(status_code=404, detail="Transaction not found")
    if tx["status"] not in ("offer_accepted", "collector_assigned", "picked_up"):
        conn.close()
        raise HTTPException(status_code=400, detail=f"Cannot record pickup in '{tx['status']}' state")

    user = _get_user_by_id(conn, token["sub"])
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
    conn.close()
    return {"transaction": updated}


@app.post("/api/transactions/{tx_id}/receipt")
def buyer_confirm_receipt(
    tx_id: str,
    payload: ReceiptConfirmRequest,
    token: dict = Depends(require_roles("buyer", "admin")),
):
    conn = get_conn()
    tx = conn.execute("SELECT * FROM transactions WHERE id = ?", (tx_id,)).fetchone()
    if not tx:
        conn.close()
        raise HTTPException(status_code=404, detail="Transaction not found")
    if token["role"] != "admin" and tx["buyer_user_id"] != token["sub"]:
        conn.close()
        raise HTTPException(status_code=403, detail="Only the buying organization can confirm receipt")
    if tx["status"] not in ("picked_up", "delivered"):
        conn.close()
        raise HTTPException(status_code=400, detail=f"Receipt cannot be confirmed in '{tx['status']}' state")
    if payload.accepted_quantity_kg > payload.received_quantity_kg:
        conn.close()
        raise HTTPException(status_code=400, detail="accepted_quantity_kg cannot exceed received_quantity_kg")

    user = _get_user_by_id(conn, token["sub"])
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
        dispute_id = _next_id(conn, "disputes", "DSP")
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
    conn.close()
    return {"transaction": updated, "dispute_created": discrepancy}


@app.post("/api/transactions/{tx_id}/reuse-evidence")
def submit_reuse_evidence(
    tx_id: str,
    payload: ReuseEvidenceRequest,
    token: dict = Depends(require_roles("buyer", "admin")),
):
    conn = get_conn()
    tx = conn.execute("SELECT * FROM transactions WHERE id = ?", (tx_id,)).fetchone()
    if not tx:
        conn.close()
        raise HTTPException(status_code=404, detail="Transaction not found")
    if token["role"] != "admin" and tx["buyer_user_id"] != token["sub"]:
        conn.close()
        raise HTTPException(status_code=403, detail="Only the buying company can submit reuse evidence")
    if tx["status"] not in ("receipt_confirmed", "disputed"):
        conn.close()
        raise HTTPException(status_code=400, detail="Receipt must be recorded before submitting reuse evidence")

    user = _get_user_by_id(conn, token["sub"])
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
    conn.close()
    return {"transaction": updated}


@app.post("/api/transactions/{tx_id}/verify-reuse")
def verify_reuse_evidence(
    tx_id: str,
    payload: VerifyReuseRequest,
    token: dict = Depends(require_roles("admin")),
):
    conn = get_conn()
    tx = conn.execute("SELECT * FROM transactions WHERE id = ?", (tx_id,)).fetchone()
    if not tx:
        conn.close()
        raise HTTPException(status_code=404, detail="Transaction not found")
    if tx["status"] != "reuse_submitted":
        conn.close()
        raise HTTPException(status_code=400, detail="Reuse evidence must be submitted before verification")

    user = _get_user_by_id(conn, token["sub"])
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
    conn.close()
    return {"transaction": updated}


@app.get("/api/disputes")
def list_disputes(token: dict = Depends(get_current_token_payload)):
    conn = get_conn()
    rows = conn.execute("SELECT * FROM disputes ORDER BY created_at DESC").fetchall()
    disputes = [dict(r) for r in rows]
    conn.close()
    return {"disputes": disputes}


@app.post("/api/disputes/{dispute_id}/resolve")
def resolve_dispute(
    dispute_id: str,
    payload: ResolveDisputeRequest,
    token: dict = Depends(require_roles("admin")),
):
    conn = get_conn()
    dispute = conn.execute("SELECT * FROM disputes WHERE id = ?", (dispute_id,)).fetchone()
    if not dispute:
        conn.close()
        raise HTTPException(status_code=404, detail="Dispute not found")
    user = _get_user_by_id(conn, token["sub"])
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
    conn.close()
    return {"dispute": updated}


@app.get("/api/events")
def get_custody_events(lot_id: Optional[str] = None, transaction_id: Optional[str] = None):
    conn = get_conn()
    if lot_id:
        rows = conn.execute(
            "SELECT * FROM custody_events WHERE lot_id = ? ORDER BY id DESC", (lot_id,)
        ).fetchall()
    elif transaction_id:
        rows = conn.execute(
            "SELECT * FROM custody_events WHERE transaction_id = ? ORDER BY id DESC", (transaction_id,)
        ).fetchall()
    else:
        rows = conn.execute("SELECT * FROM custody_events ORDER BY id DESC").fetchall()
    events = [dict(r) for r in rows]
    conn.close()
    return {"events": events}


@app.get("/api/impact")
def get_impact():
    conn = get_conn()
    metrics = calculate_impact_metrics(conn)
    conn.close()
    return metrics


@app.get("/api/dashboard")
def get_dashboard():
    conn = get_conn()
    metrics = calculate_impact_metrics(conn)
    pending_lots = [
        row_to_lot(r)
        for r in conn.execute(
            "SELECT * FROM scrap_lots WHERE status = 'pending_verification' ORDER BY created_at DESC"
        ).fetchall()
    ]
    recent_events = [
        dict(r) for r in conn.execute("SELECT * FROM custody_events ORDER BY id DESC LIMIT 6").fetchall()
    ]
    conn.close()
    return {
        "metrics": metrics,
        "pending_lots": pending_lots,
        "recent_events": recent_events,
    }


@app.get("/api/admin/overview")
def admin_overview(token: dict = Depends(require_roles("admin"))):
    conn = get_conn()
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
    conn.close()
    return {"users": users, "organizations": organizations, "disputes": disputes}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
