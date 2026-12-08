import base64
import mimetypes
import secrets
import urllib.request
from pathlib import Path
from typing import List

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

from backend.auth import (
    create_access_token,
    get_current_token_payload,
    hash_password,
    verify_password,
)
from backend.config import (
    IS_SERVERLESS,
    SUPABASE_SERVICE_ROLE_KEY,
    SUPABASE_STORAGE_BUCKET,
    SUPABASE_URL,
    UPLOAD_DIR,
)
from backend.database import db_session, utc_now
from backend.helpers import get_user_by_id
from backend.rate_limit import rate_limit
from backend.schemas import LoginRequest, OnboardOrgRequest, RegisterRequest

router = APIRouter(prefix="/api", tags=["auth-and-uploads"])

ALLOWED_IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".pdf"}
MAX_UPLOAD_BYTES = 5 * 1024 * 1024


def validate_file_magic_bytes(ext: str, content: bytes) -> bool:
    if len(content) < 4:
        return False
    if ext == ".png":
        return content.startswith(b"\x89PNG\r\n\x1a\n")
    if ext in (".jpg", ".jpeg"):
        return content.startswith(b"\xff\xd8\xff")
    if ext == ".gif":
        return content.startswith((b"GIF87a", b"GIF89a"))
    if ext == ".webp":
        return len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WEBP"
    if ext == ".pdf":
        return content.startswith(b"%PDF-")
    return False


@router.post("/auth/register", status_code=201, dependencies=[Depends(rate_limit("auth-register", 20, 60))])
def register(payload: RegisterRequest):
    email = payload.email.strip().lower()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Please enter a valid work email address")

    with db_session() as conn:
        existing = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
        if existing:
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
        user = get_user_by_id(conn, user_id)

    token = create_access_token(user_id, payload.role, email)
    return {"access_token": token, "user": user}


@router.post("/auth/login", dependencies=[Depends(rate_limit("auth-login", 30, 60))])
def login(payload: LoginRequest):
    email = payload.email.strip().lower()
    with db_session() as conn:
        row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        if not row or not verify_password(payload.password, row["password_hash"]):
            raise HTTPException(status_code=401, detail="Invalid email or password")
        user = get_user_by_id(conn, row["id"])

    token = create_access_token(row["id"], row["role"], email)
    return {"access_token": token, "user": user}


@router.get("/auth/me")
def get_me(payload: dict = Depends(get_current_token_payload)):
    with db_session() as conn:
        user = get_user_by_id(conn, payload["sub"])
        org = None
        if user.get("org_id"):
            org_row = conn.execute("SELECT * FROM organizations WHERE id = ?", (user["org_id"],)).fetchone()
            org = dict(org_row) if org_row else None
    return {"user": user, "organization": org}


@router.post("/organizations/onboard")
def onboard_organization(payload: OnboardOrgRequest, token: dict = Depends(get_current_token_payload)):
    with db_session() as conn:
        user = get_user_by_id(conn, token["sub"])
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
        updated_user = get_user_by_id(conn, user["id"])
        org_row = conn.execute("SELECT * FROM organizations WHERE id = ?", (org_id,)).fetchone()
        if not org_row:
            raise HTTPException(status_code=404, detail="Organization not found")
    return {"user": updated_user, "organization": dict(org_row)}


@router.post("/uploads", dependencies=[Depends(rate_limit("uploads", 30, 60))])
def upload_evidence_files(
    files: List[UploadFile] = File(...),
    token: dict = Depends(get_current_token_payload),
):
    if len(files) > 6:
        raise HTTPException(status_code=400, detail="Maximum 6 files may be uploaded per request")

    saved_urls: List[str] = []
    for file in files:
        raw_name = file.filename or "upload.jpg"
        if "\x00" in raw_name:
            raise HTTPException(status_code=400, detail="Invalid filename")
        ext = Path(raw_name).suffix.lower()
        if ext not in ALLOWED_IMAGE_EXTENSIONS:
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported file type '{ext}'. Allowed: {sorted(ALLOWED_IMAGE_EXTENSIONS)}",
            )
        content = file.file.read()
        if len(content) > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=400, detail=f"File '{raw_name}' exceeds 5 MB limit")
        if not validate_file_magic_bytes(ext, content):
            raise HTTPException(
                status_code=400,
                detail=f"File '{raw_name}' content does not match valid {ext} signature",
            )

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
