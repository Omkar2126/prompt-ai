import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Dict, Iterable, Iterator, List, Optional, Sequence

from backend.auth import hash_password
from backend.config import DATABASE_URL, DB_PATH

try:
    import psycopg2
    import psycopg2.extras
except ImportError:
    psycopg2 = None  # type: ignore


def is_postgres() -> bool:
    return bool(DATABASE_URL)


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _adapt_sql(sql: str, postgres: bool) -> str:
    if not postgres:
        return sql
    # Convert SQLite '?' placeholders to psycopg2 '%s'
    return sql.replace("?", "%s")


class DBCursor:
    def __init__(self, raw_cursor: Any, postgres: bool) -> None:
        self._cur = raw_cursor
        self._pg = postgres

    def execute(self, sql: str, params: Sequence[Any] = ()) -> "DBCursor":
        self._cur.execute(_adapt_sql(sql, self._pg), tuple(params))
        return self

    def executemany(self, sql: str, seq_of_params: Iterable[Sequence[Any]]) -> "DBCursor":
        self._cur.executemany(_adapt_sql(sql, self._pg), [tuple(p) for p in seq_of_params])
        return self

    def fetchone(self) -> Optional[Dict[str, Any]]:
        row = self._cur.fetchone()
        if row is None:
            return None
        return dict(row)

    def fetchall(self) -> List[Dict[str, Any]]:
        return [dict(r) for r in self._cur.fetchall()]


class DBConnection:
    def __init__(self, raw_conn: Any, postgres: bool) -> None:
        self._conn = raw_conn
        self._pg = postgres

    def cursor(self) -> DBCursor:
        if self._pg:
            return DBCursor(self._conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor), True)
        return DBCursor(self._conn.cursor(), False)

    def execute(self, sql: str, params: Sequence[Any] = ()) -> DBCursor:
        cur = self.cursor()
        return cur.execute(sql, params)

    def commit(self) -> None:
        self._conn.commit()

    def close(self) -> None:
        self._conn.close()


def get_conn() -> DBConnection:
    if is_postgres():
        if psycopg2 is None:
            raise RuntimeError("psycopg2-binary is required when DATABASE_URL is configured")
        dsn = DATABASE_URL
        if "sslmode=" not in dsn and "localhost" not in dsn and "127.0.0.1" not in dsn:
            sep = "&" if "?" in dsn else "?"
            dsn = f"{dsn}{sep}sslmode=require"
        raw = psycopg2.connect(dsn)
        return DBConnection(raw, True)

    raw = sqlite3.connect(DB_PATH, check_same_thread=False)
    raw.row_factory = sqlite3.Row
    raw.execute("PRAGMA foreign_keys = ON")
    raw.execute("PRAGMA journal_mode = WAL")
    raw.execute("PRAGMA busy_timeout = 5000")
    return DBConnection(raw, False)


@contextmanager
def db_session() -> Iterator[DBConnection]:
    """Context-managed DB connection that guarantees cleanup and rollback on error."""
    conn = get_conn()
    try:
        yield conn
    except Exception:
        try:
            conn._conn.rollback()
        except Exception:
            pass
        raise
    finally:
        conn.close()


def row_to_lot(row: Dict[str, Any]) -> Dict[str, Any]:
    d = dict(row)
    d["images"] = json.loads(d.pop("images_json", "[]") or "[]")
    ai_raw = d.pop("ai_screening_json", None)
    d["ai_screening"] = json.loads(ai_raw) if ai_raw else None
    d["restricted_flag"] = bool(d.get("restricted_flag", 0))
    return d


def row_to_tx(row: Dict[str, Any]) -> Dict[str, Any]:
    d = dict(row)
    d["pickup_evidence"] = json.loads(d.pop("pickup_evidence_json", "[]") or "[]")
    d["reuse_evidence"] = json.loads(d.pop("reuse_evidence_json", "[]") or "[]")
    return d


def append_custody_event(
    conn: DBConnection,
    *,
    lot_id: str,
    event_type: str,
    actor_id: str,
    actor_role: str,
    actor_name: str,
    summary: str,
    transaction_id: Optional[str] = None,
    quantity_kg: Optional[float] = None,
    evidence_ref: Optional[str] = None,
) -> None:
    conn.execute(
        """
        INSERT INTO custody_events (
            lot_id, transaction_id, event_type, actor_id, actor_role,
            actor_name, quantity_kg, evidence_ref, summary, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            lot_id,
            transaction_id,
            event_type,
            actor_id,
            actor_role,
            actor_name,
            quantity_kg,
            evidence_ref,
            summary,
            utc_now(),
        ),
    )


def init_db() -> None:
    conn = get_conn()
    cur = conn.cursor()
    auto_id_col = "SERIAL PRIMARY KEY" if is_postgres() else "INTEGER PRIMARY KEY AUTOINCREMENT"

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS organizations (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            role_type TEXT NOT NULL,
            industry_sector TEXT NOT NULL,
            cluster_location TEXT NOT NULL,
            region TEXT NOT NULL,
            registration_no TEXT NOT NULL,
            verified_org INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL
        )
        """
    )

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            email TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            full_name TEXT NOT NULL,
            role TEXT NOT NULL,
            org_id TEXT,
            created_at TEXT NOT NULL,
            FOREIGN KEY (org_id) REFERENCES organizations(id)
        )
        """
    )

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS scrap_lots (
            id TEXT PRIMARY KEY,
            generator_user_id TEXT NOT NULL,
            org_id TEXT,
            generator_company TEXT NOT NULL,
            title TEXT NOT NULL,
            category TEXT NOT NULL,
            subtype TEXT NOT NULL DEFAULT '',
            source_process TEXT NOT NULL DEFAULT '',
            quantity_kg REAL NOT NULL,
            unit TEXT NOT NULL DEFAULT 'kg',
            condition_notes TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            approx_location TEXT NOT NULL,
            region TEXT NOT NULL DEFAULT 'Pune',
            availability_status TEXT NOT NULL DEFAULT 'Immediate',
            handling_requirements TEXT NOT NULL DEFAULT 'Standard forklift & dry pallet',
            images_json TEXT NOT NULL DEFAULT '[]',
            status TEXT NOT NULL DEFAULT 'pending_verification',
            ai_screening_json TEXT,
            ai_status TEXT NOT NULL DEFAULT 'pending',
            tester_name TEXT,
            verified_grade TEXT,
            purity_percent REAL,
            tester_notes TEXT,
            verified_at TEXT,
            buyer_company TEXT,
            claimed_at TEXT,
            estimated_value_inr REAL NOT NULL DEFAULT 0,
            restricted_flag INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """
    )

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS buyer_requirements (
            id TEXT PRIMARY KEY,
            buyer_user_id TEXT NOT NULL,
            buyer_org_name TEXT NOT NULL,
            material_category TEXT NOT NULL,
            subtype TEXT NOT NULL DEFAULT '',
            required_specs TEXT NOT NULL DEFAULT '',
            min_quantity_kg REAL NOT NULL DEFAULT 50,
            max_quantity_kg REAL NOT NULL DEFAULT 1000,
            preferred_region TEXT NOT NULL DEFAULT 'Pune',
            max_distance_band TEXT NOT NULL DEFAULT 'regional',
            required_availability TEXT NOT NULL DEFAULT 'Immediate',
            exclude_hazards INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL
        )
        """
    )

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS offers (
            id TEXT PRIMARY KEY,
            lot_id TEXT NOT NULL,
            buyer_user_id TEXT NOT NULL,
            buyer_company TEXT NOT NULL,
            requested_quantity_kg REAL NOT NULL,
            proposed_price_basis TEXT NOT NULL,
            terms TEXT NOT NULL,
            acceptance_criteria TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            generator_response_note TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (lot_id) REFERENCES scrap_lots(id)
        )
        """
    )

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS transactions (
            id TEXT PRIMARY KEY,
            lot_id TEXT NOT NULL,
            offer_id TEXT NOT NULL,
            generator_user_id TEXT NOT NULL,
            buyer_user_id TEXT NOT NULL,
            collector_user_id TEXT,
            generator_company TEXT NOT NULL,
            buyer_company TEXT NOT NULL,
            collector_company TEXT,
            agreed_quantity_kg REAL NOT NULL,
            actual_collected_kg REAL,
            received_quantity_kg REAL,
            accepted_quantity_kg REAL,
            status TEXT NOT NULL DEFAULT 'offer_accepted',
            pickup_evidence_json TEXT NOT NULL DEFAULT '[]',
            reuse_evidence_json TEXT NOT NULL DEFAULT '[]',
            pickup_notes TEXT,
            discrepancy_note TEXT,
            reuse_summary TEXT,
            reuse_reviewer_notes TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (lot_id) REFERENCES scrap_lots(id),
            FOREIGN KEY (offer_id) REFERENCES offers(id)
        )
        """
    )

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS disputes (
            id TEXT PRIMARY KEY,
            transaction_id TEXT NOT NULL,
            lot_id TEXT NOT NULL,
            raised_by_user_id TEXT NOT NULL,
            raised_by_role TEXT NOT NULL,
            expected_kg REAL NOT NULL,
            actual_kg REAL NOT NULL,
            reason TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'open',
            resolution_notes TEXT,
            created_at TEXT NOT NULL,
            FOREIGN KEY (transaction_id) REFERENCES transactions(id)
        )
        """
    )

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS detail_requests (
            id TEXT PRIMARY KEY,
            lot_id TEXT NOT NULL,
            buyer_user_id TEXT NOT NULL,
            buyer_company TEXT NOT NULL,
            message TEXT NOT NULL,
            response TEXT,
            status TEXT NOT NULL DEFAULT 'open',
            created_at TEXT NOT NULL,
            FOREIGN KEY (lot_id) REFERENCES scrap_lots(id)
        )
        """
    )

    cur.execute(
        f"""
        CREATE TABLE IF NOT EXISTS custody_events (
            id {auto_id_col},
            lot_id TEXT NOT NULL,
            transaction_id TEXT,
            event_type TEXT NOT NULL,
            actor_id TEXT NOT NULL,
            actor_role TEXT NOT NULL,
            actor_name TEXT NOT NULL,
            quantity_kg REAL,
            evidence_ref TEXT,
            summary TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
        """
    )

    for index_sql in (
        "CREATE INDEX IF NOT EXISTS idx_scrap_lots_status ON scrap_lots(status)",
        "CREATE INDEX IF NOT EXISTS idx_scrap_lots_generator ON scrap_lots(generator_user_id)",
        "CREATE INDEX IF NOT EXISTS idx_offers_lot ON offers(lot_id)",
        "CREATE INDEX IF NOT EXISTS idx_offers_buyer ON offers(buyer_user_id)",
        "CREATE INDEX IF NOT EXISTS idx_tx_lot ON transactions(lot_id)",
        "CREATE INDEX IF NOT EXISTS idx_tx_buyer ON transactions(buyer_user_id)",
        "CREATE INDEX IF NOT EXISTS idx_tx_collector ON transactions(collector_user_id)",
        "CREATE INDEX IF NOT EXISTS idx_disputes_tx ON disputes(transaction_id)",
        "CREATE INDEX IF NOT EXISTS idx_events_lot ON custody_events(lot_id)",
    ):
        cur.execute(index_sql)

    _seed_demo_data(conn)
    conn.commit()
    conn.close()


def _seed_demo_data(conn: DBConnection) -> None:
    cur = conn.cursor()
    cur.execute("SELECT COUNT(*) AS cnt FROM users")
    row = cur.fetchone()
    if row and row["cnt"] > 0:
        return

    now = utc_now()
    demo_pw = hash_password("EcoLoopDemo@2026")

    orgs = [
        ("ORG-GEN-1", "Precision Fab Works Pvt Ltd", "generator", "CNC Machining & Fabrication", "Chakan MIDC Phase II", "Pune", "DEMO-CIN-GEN-01", 1, now),
        ("ORG-BUY-1", "Deccan Foundry & Smelters", "buyer", "Secondary Metal Smelting", "Bhosari Industrial Estate", "Pune", "DEMO-CIN-BUY-01", 1, now),
        ("ORG-COL-1", "GreenHaul Industrial Logistics", "collector", "Industrial Scrap Recovery", "Pimpri-Chinchwad Belt", "Pune", "DEMO-CIN-COL-01", 1, now),
        ("ORG-ADM-1", "EcoLoop QA & Verification Lab", "admin", "Material Testing & Compliance", "Pune Central Cluster", "Pune", "DEMO-CIN-ADM-01", 1, now),
    ]
    cur.executemany(
        """
        INSERT INTO organizations (
            id, name, role_type, industry_sector, cluster_location, region, registration_no, verified_org, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        orgs,
    )

    users = [
        ("USR-GEN-1", "generator@ecoloop.demo", demo_pw, "Aarav Kulkarni (Demo Generator)", "generator", "ORG-GEN-1", now),
        ("USR-BUY-1", "buyer@ecoloop.demo", demo_pw, "Meera Deshmukh (Demo Buyer)", "buyer", "ORG-BUY-1", now),
        ("USR-COL-1", "collector@ecoloop.demo", demo_pw, "Rohan Patil (Demo Collector)", "collector", "ORG-COL-1", now),
        ("USR-ADM-1", "admin@ecoloop.demo", demo_pw, "Dr. Kavita Nair (Demo Verifier)", "admin", "ORG-ADM-1", now),
    ]
    cur.executemany(
        """
        INSERT INTO users (id, email, password_hash, full_name, role, org_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        users,
    )

    ai_al = json.dumps(
        {
            "suggested_categories": ["Non-Ferrous Metal / Aluminium Alloy", "CNC Machining Offcuts"],
            "visible_characteristics": [
                "Clean silver-grey machined aluminium chips and bar ends",
                "Segregated inside dry steel stillages",
            ],
            "missing_specifications": ["Spectrometer confirmation of 6061 vs 6063 temper"],
            "uncertainty_notes": "Advisory screening only; spectrometer assay confirmed by human QA verifier.",
            "hazard_or_residue_flags": [],
            "advisory_summary": "High-purity Al-6061 machining offcut stream with negligible coolant residue.",
            "is_advisory_only": True,
            "source": "manual-fallback",
            "model": "seed-advisory",
            "screened_at": now,
        }
    )

    ai_cu = json.dumps(
        {
            "suggested_categories": ["Non-Ferrous Metal / Copper", "Pipe & Bare Wire"],
            "visible_characteristics": [
                "Bundled bright copper piping and bare stranded conductor coils",
                "Minor surface oxidation on older pipe ends",
            ],
            "missing_specifications": [
                "Confirm absence of brazed brass fittings",
                "Moisture weight tolerance after yard storage",
            ],
            "uncertainty_notes": "Advisory screening only; human tester inspection required before marketplace release.",
            "hazard_or_residue_flags": ["Check for residual refrigeration oil inside closed copper tubing."],
            "advisory_summary": "Mixed copper pipe & bare wire batch; queued for human verifier inspection.",
            "is_advisory_only": True,
            "source": "manual-fallback",
            "model": "seed-advisory",
            "screened_at": now,
        }
    )

    ai_steel = json.dumps(
        {
            "suggested_categories": ["Ferrous Metal / CRC Steel", "Stamping Punchings"],
            "visible_characteristics": ["Uniform cold-rolled sheet punchings", "Palletized indoor storage"],
            "missing_specifications": ["Carbon content %"],
            "uncertainty_notes": "Advisory screening only; verified by QA verifier.",
            "hazard_or_residue_flags": [],
            "advisory_summary": "Clean IS-513 CR1 steel punchings suitable for induction furnace charging.",
            "is_advisory_only": True,
            "source": "manual-fallback",
            "model": "seed-advisory",
            "screened_at": now,
        }
    )

    lots = [
        (
            "LOT-101",
            "USR-GEN-1",
            "ORG-GEN-1",
            "Precision Fab Works Pvt Ltd",
            "Clean Aluminium 6061 CNC Offcuts",
            "Metal",
            "Aluminium 6061",
            "5-axis CNC milling & turning",
            320.0,
            "kg",
            "Dry machine offcuts, segregated in steel bins",
            "Clean Al-6061 billet ends and milling offcuts free of ferrous tramp.",
            "Chakan MIDC Phase II",
            "Pune",
            "Immediate",
            "Forklift + covered pallet box; keep dry",
            "[]",
            "verified",
            ai_al,
            "completed",
            "EcoLoop QA & Verification Lab",
            "Grade A / Al-6061",
            98.5,
            "Spectrometer & moisture check passed. Ready for secondary smelting.",
            now,
            None,
            None,
            60800.0,
            0,
            now,
            now,
        ),
        (
            "LOT-102",
            "USR-GEN-1",
            "ORG-GEN-1",
            "Precision Fab Works Pvt Ltd",
            "Copper Pipe & Bare Wire Scrap Batch #CP-04",
            "Metal",
            "Copper Pipe & Wire",
            "HVAC manifold & switchgear assembly",
            310.0,
            "kg",
            "Sorted copper tubing and stripped cable coils",
            "Mixed yard batch with copper pipe lengths and bare stranded wire.",
            "Chakan MIDC Phase II",
            "Pune",
            "Immediate",
            "Gloves & strapped wooden crate; drain any line oil",
            "[]",
            "pending_verification",
            ai_cu,
            "completed",
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            198400.0,
            0,
            now,
            now,
        ),
        (
            "LOT-103",
            "USR-GEN-1",
            "ORG-GEN-1",
            "Precision Fab Works Pvt Ltd",
            "CRC Steel Sheet Punchings",
            "Metal",
            "CRC Steel",
            "Sheet metal stamping press line",
            800.0,
            "kg",
            "Bundled cold-rolled steel pressings, indoor stored",
            "1.2 mm cold-rolled steel skeleton punchings free of oil and rust.",
            "Talegaon Industrial Belt",
            "Pune",
            "Immediate",
            "Overhead crane or 2-ton forklift",
            "[]",
            "claimed",
            ai_steel,
            "completed",
            "EcoLoop QA & Verification Lab",
            "IS-513 CR1 Clean",
            99.1,
            "Verified 1.2 mm gauge, rust-free.",
            now,
            "Deccan Foundry & Smelters",
            now,
            36800.0,
            0,
            now,
            now,
        ),
        (
            "LOT-104",
            "USR-GEN-1",
            "ORG-GEN-1",
            "Precision Fab Works Pvt Ltd",
            "HDPE Industrial Regrind & Extrusion Trim",
            "Plastic",
            "HDPE Natural",
            "Blow-molding & extrusion trim",
            450.0,
            "kg",
            "Clean dry natural HDPE trim in jumbo FIBC bags",
            "Unpigmented virgin-grade industrial HDPE trimmings ready for pelletizing.",
            "Pimpri-Chinchwad MIDC",
            "Pune",
            "Within 48 hours",
            "Dry covered vehicle; keep away from moisture",
            "[]",
            "verified",
            None,
            "pending",
            "EcoLoop QA & Verification Lab",
            "HDPE-NAT-97",
            97.2,
            "Confirmed single-polymer natural HDPE with <0.5% moisture.",
            now,
            None,
            None,
            45000.0,
            0,
            now,
            now,
        ),
    ]

    cur.executemany(
        """
        INSERT INTO scrap_lots (
            id, generator_user_id, org_id, generator_company, title, category, subtype,
            source_process, quantity_kg, unit, condition_notes, description, approx_location,
            region, availability_status, handling_requirements, images_json, status,
            ai_screening_json, ai_status, tester_name, verified_grade, purity_percent,
            tester_notes, verified_at, buyer_company, claimed_at, estimated_value_inr,
            restricted_flag, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        lots,
    )

    requirements = [
        (
            "REQ-101",
            "USR-BUY-1",
            "Deccan Foundry & Smelters",
            "Metal",
            "Aluminium 6061",
            "Grade A Al-6061 CNC dry offcuts minimum 95% purity",
            100.0,
            600.0,
            "Pune",
            "regional",
            "Immediate",
            1,
            now,
        ),
    ]
    cur.executemany(
        """
        INSERT INTO buyer_requirements (
            id, buyer_user_id, buyer_org_name, material_category, subtype, required_specs,
            min_quantity_kg, max_quantity_kg, preferred_region, max_distance_band,
            required_availability, exclude_hazards, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        requirements,
    )

    offers = [
        (
            "OFF-101",
            "LOT-103",
            "USR-BUY-1",
            "Deccan Foundry & Smelters",
            800.0,
            "INR 46/kg ex-works Chakan/Talegaon",
            "Pickup within 24 hours; electronic weighbridge slip required",
            "Moisture <1%, zero oil contamination, IS-513 CR1 grade",
            "accepted",
            "Accepted for immediate dispatch with GreenHaul pickup.",
            now,
            now,
        )
    ]
    cur.executemany(
        """
        INSERT INTO offers (
            id, lot_id, buyer_user_id, buyer_company, requested_quantity_kg,
            proposed_price_basis, terms, acceptance_criteria, status,
            generator_response_note, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        offers,
    )

    txs = [
        (
            "TX-101",
            "LOT-103",
            "OFF-101",
            "USR-GEN-1",
            "USR-BUY-1",
            "USR-COL-1",
            "Precision Fab Works Pvt Ltd",
            "Deccan Foundry & Smelters",
            "GreenHaul Industrial Logistics",
            800.0,
            800.0,
            800.0,
            800.0,
            "reuse_verified",
            "[]",
            "[]",
            "Weighbridge slip #WB-8841 verified at gate",
            None,
            "Melted in induction furnace Batch #DF-412 for automotive bracket casting",
            "Verified reuse evidence & melt log by Dr. Kavita Nair",
            now,
            now,
        )
    ]
    cur.executemany(
        """
        INSERT INTO transactions (
            id, lot_id, offer_id, generator_user_id, buyer_user_id, collector_user_id,
            generator_company, buyer_company, collector_company, agreed_quantity_kg,
            actual_collected_kg, received_quantity_kg, accepted_quantity_kg, status,
            pickup_evidence_json, reuse_evidence_json, pickup_notes, discrepancy_note,
            reuse_summary, reuse_reviewer_notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        txs,
    )

    seed_events = [
        ("LOT-101", None, "LISTING_CREATED", "USR-GEN-1", "generator", "Precision Fab Works Pvt Ltd", 320.0, None, "Published 320 kg Clean Aluminium 6061 CNC Offcuts", now),
        ("LOT-101", None, "AI_ADVISORY_TRIAGE", "system", "system", "Gemini Advisory Screening", 320.0, None, "Flagged Al-6061 candidate; queued for human verifier", now),
        ("LOT-101", None, "VERIFICATION_APPROVED", "USR-ADM-1", "admin", "Dr. Kavita Nair (Demo Verifier)", 320.0, "QA-CERT-101", "Verified Grade A / Al-6061 (98.5% purity) and released to marketplace", now),
        ("LOT-102", None, "LISTING_CREATED", "USR-GEN-1", "generator", "Precision Fab Works Pvt Ltd", 310.0, None, "Uploaded 310 kg Copper Pipe & Bare Wire batch", now),
        ("LOT-103", "TX-101", "OFFER_ACCEPTED", "USR-GEN-1", "generator", "Precision Fab Works Pvt Ltd", 800.0, "OFF-101", "Accepted offer from Deccan Foundry & Smelters for 800 kg CRC Steel", now),
        ("LOT-103", "TX-101", "PICKUP_RECORDED", "USR-COL-1", "collector", "GreenHaul Industrial Logistics", 800.0, "WB-8841", "Collected 800 kg CRC Steel Punchings and confirmed handover", now),
        ("LOT-103", "TX-101", "RECEIPT_CONFIRMED", "USR-BUY-1", "buyer", "Deccan Foundry & Smelters", 800.0, "GRN-412", "Confirmed 800 kg received & accepted", now),
        ("LOT-103", "TX-101", "REUSE_VERIFIED", "USR-ADM-1", "admin", "Dr. Kavita Nair (Demo Verifier)", 800.0, "DF-412", "Verified induction furnace reuse evidence for 800 kg CRC Steel", now),
    ]
    cur.executemany(
        """
        INSERT INTO custody_events (
            lot_id, transaction_id, event_type, actor_id, actor_role, actor_name,
            quantity_kg, evidence_ref, summary, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        seed_events,
    )
