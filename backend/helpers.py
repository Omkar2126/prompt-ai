import secrets
from typing import Any, Dict

from fastapi import HTTPException

from backend.database import DBConnection


def get_user_by_id(conn: DBConnection, user_id: str) -> Dict[str, Any]:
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


def next_id(conn: DBConnection, table: str, prefix: str, start: int = 101) -> str:
    cnt = conn.execute(f"SELECT COUNT(*) AS cnt FROM {table}").fetchone()["cnt"]
    return f"{prefix}-{start + cnt}-{secrets.token_hex(2).upper()}"
