import sqlite3
from typing import Dict


def calculate_impact_metrics(conn: sqlite3.Connection) -> Dict[str, object]:
    """
    Calculate verified and estimated recovery quantities directly from database records.
    Strictly separates estimated diversion from evidence-verified reuse and never fabricates CO2 figures.
    """
    cur = conn.cursor()

    cur.execute(
        "SELECT COALESCE(SUM(quantity_kg), 0) AS v FROM scrap_lots WHERE status != 'draft'"
    )
    total_listed = float(cur.fetchone()["v"])

    cur.execute(
        "SELECT COALESCE(SUM(quantity_kg), 0) AS v FROM scrap_lots WHERE status = 'pending_verification'"
    )
    pending_verification = float(cur.fetchone()["v"])

    cur.execute(
        "SELECT COALESCE(SUM(agreed_quantity_kg), 0) AS v FROM transactions WHERE status IN ('offer_accepted', 'collector_assigned')"
    )
    reserved = float(cur.fetchone()["v"])

    cur.execute(
        "SELECT COALESCE(SUM(COALESCE(actual_collected_kg, agreed_quantity_kg)), 0) AS v FROM transactions WHERE status IN ('picked_up', 'in_transit', 'delivered', 'disputed', 'receipt_confirmed', 'reuse_submitted', 'reuse_verified')"
    )
    collected = float(cur.fetchone()["v"])

    cur.execute(
        "SELECT COALESCE(SUM(received_quantity_kg), 0) AS v FROM transactions WHERE received_quantity_kg IS NOT NULL"
    )
    received = float(cur.fetchone()["v"])

    cur.execute(
        "SELECT COALESCE(SUM(accepted_quantity_kg), 0) AS v FROM transactions WHERE accepted_quantity_kg IS NOT NULL"
    )
    accepted = float(cur.fetchone()["v"])

    cur.execute(
        "SELECT COALESCE(SUM(accepted_quantity_kg), 0) AS v FROM transactions WHERE status = 'reuse_verified'"
    )
    verified_reuse = float(cur.fetchone()["v"])

    cur.execute(
        "SELECT COALESCE(SUM(quantity_kg), 0) AS v FROM scrap_lots WHERE status IN ('verified', 'reserved', 'claimed')"
    )
    verified_and_active = float(cur.fetchone()["v"])
    estimated_diversion = max(0.0, verified_and_active - verified_reuse)

    cur.execute(
        "SELECT COUNT(*) AS c FROM scrap_lots WHERE status IN ('reserved', 'claimed')"
    )
    claimed_count = int(cur.fetchone()["c"])

    cur.execute(
        "SELECT COALESCE(SUM(estimated_value_inr), 0) AS v FROM scrap_lots WHERE status IN ('verified', 'reserved', 'claimed')"
    )
    bridge_value = float(cur.fetchone()["v"])

    return {
        "total_listed_kg": round(total_listed, 2),
        "reserved_kg": round(reserved, 2),
        "collected_kg": round(collected, 2),
        "received_kg": round(received, 2),
        "accepted_kg": round(accepted, 2),
        "verified_reuse_kg": round(verified_reuse, 2),
        "estimated_diversion_kg": round(estimated_diversion, 2),
        "pending_verification_kg": round(pending_verification, 2),
        "claimed_lots_count": claimed_count,
        "bridge_value_inr": round(bridge_value, 2),
        "conversion_note": (
            "Carbon savings are not estimated because facility-specific smelting/recycling emission factors "
            "are not attached. Only mass balance (kg) backed by weighment and reuse evidence is reported."
        ),
    }
