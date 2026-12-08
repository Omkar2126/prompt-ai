from typing import Any, Dict, List

REGION_BANDS: Dict[str, int] = {
    "pune": 1,
    "chakan": 1,
    "pimpri": 1,
    "talegaon": 1,
    "mumbai": 2,
    "thane": 2,
    "nashik": 2,
    "aurangabad": 3,
    "nagpur": 4,
    "ahmedabad": 3,
    "bengaluru": 4,
    "chennai": 4,
    "delhi": 5,
}

DISTANCE_BAND_LIMIT = {
    "same_cluster": 0,
    "regional": 1,
    "inter_city": 2,
    "national": 5,
}


def _region_band(text: str) -> int:
    lower = (text or "").lower()
    for key, band in REGION_BANDS.items():
        if key in lower:
            return band
    return 3


def _tokenize(text: str) -> set:
    cleaned = (
        (text or "")
        .lower()
        .replace("/", " ")
        .replace(",", " ")
        .replace("-", " ")
        .replace(";", " ")
    )
    return {tok for tok in cleaned.split() if len(tok) > 1}


def evaluate_match(lot: Dict[str, Any], req: Dict[str, Any]) -> Dict[str, Any]:
    """
    Explainable weighted material matching engine:
      - Material/category fit: 35%
      - Specification fit: 25%
      - Quantity fit: 15%
      - Distance band: 15%
      - Availability: 10%
    Includes hard exclusions for restricted, unavailable, or fundamentally incompatible materials.
    """
    lot_status = lot.get("status", "")
    restricted = bool(lot.get("restricted_flag", 0))
    exclude_hazards = bool(req.get("exclude_hazards", 1))
    ai_screening = lot.get("ai_screening") or {}
    hazard_flags = ai_screening.get("hazard_or_residue_flags") or []

    lot_cat = (lot.get("category") or "").strip().lower()
    req_cat = (req.get("material_category") or "").strip().lower()
    lot_sub = (lot.get("subtype") or "").strip().lower()
    req_sub = (req.get("subtype") or "").strip().lower()

    # Hard Exclusions
    if restricted:
        return _excluded_result(lot, req, "Hard exclusion: Lot is flagged as restricted material.")
    if exclude_hazards and any("hazard" in str(f).lower() or "contaminat" in str(f).lower() for f in hazard_flags):
        return _excluded_result(
            lot,
            req,
            "Hard exclusion: Hazard/contamination flag detected while buyer requires hazard-free stream.",
        )
    if lot_status != "verified":
        return _excluded_result(
            lot,
            req,
            f"Hard exclusion: Listing status is '{lot_status}' (only verified available lots match).",
        )
    if req_cat and lot_cat and req_cat != lot_cat and req_cat not in (lot.get("title") or "").lower():
        return _excluded_result(
            lot,
            req,
            f"Hard exclusion: Material category '{lot.get('category')}' is incompatible with required '{req.get('material_category')}'.",
        )

    reasons: List[str] = []
    missing_info: List[str] = []

    # 1. Material / Category fit (35 points)
    cat_score = 0.0
    if req_cat == lot_cat:
        cat_score += 23.0
        reasons.append(f"Primary category matches ({lot.get('category')}).")
    elif req_cat in (lot.get("title") or "").lower():
        cat_score += 18.0
        reasons.append("Title matches requested material family.")

    req_sub_tokens = _tokenize(req_sub)
    lot_sub_tokens = _tokenize(f"{lot_sub} {lot.get('title', '')} {lot.get('verified_grade', '')}")
    if req_sub_tokens and lot_sub_tokens:
        overlap = req_sub_tokens & lot_sub_tokens
        ratio = len(overlap) / len(req_sub_tokens)
        cat_score += round(12.0 * min(1.0, ratio), 1)
        if overlap:
            reasons.append(f"Subtype alignment on: {', '.join(sorted(overlap))}.")
    elif not lot_sub:
        missing_info.append("Material subtype not specified on listing.")
    else:
        cat_score += 6.0

    # 2. Specification fit (25 points)
    req_spec_tokens = _tokenize(req.get("required_specs", ""))
    lot_spec_tokens = _tokenize(
        f"{lot.get('verified_grade', '')} {lot.get('condition_notes', '')} {lot.get('description', '')} {lot.get('tester_notes', '')} {lot.get('source_process', '')}"
    )
    if not lot.get("verified_grade"):
        missing_info.append("Verified alloy/material grade missing.")
    if lot.get("purity_percent") is None:
        missing_info.append("Purity percentage not recorded.")

    if req_spec_tokens:
        overlap = req_spec_tokens & lot_spec_tokens
        spec_ratio = len(overlap) / len(req_spec_tokens)
        spec_score = round(25.0 * min(1.0, spec_ratio + (0.25 if lot.get("purity_percent", 0) >= 95 else 0.0)), 1)
        if overlap:
            spec_compat = f"Matched {len(overlap)}/{len(req_spec_tokens)} spec terms ({', '.join(sorted(overlap))})."
            reasons.append(spec_compat)
        else:
            spec_compat = "No direct keyword overlap with buyer spec tokens; manual engineering review advised."
            missing_info.append("Direct confirmation of buyer spec tolerances.")
    else:
        spec_score = 20.0 if lot.get("verified_grade") else 12.0
        spec_compat = "General specification check passed via QA verifier notes."

    if spec_score < 6.0:
        return _excluded_result(
            lot,
            req,
            "Hard exclusion: Specification compatibility below minimum threshold (<25% spec match).",
        )

    # 3. Quantity fit (15 points)
    lot_qty = float(lot.get("quantity_kg") or 0.0)
    min_qty = float(req.get("min_quantity_kg") or 0.0)
    max_qty = float(req.get("max_quantity_kg") or max(lot_qty, min_qty, 1.0))
    if min_qty <= lot_qty <= max_qty:
        qty_score = 15.0
        qty_suitability = f"Optimal: {lot_qty:g} kg falls within requested {min_qty:g}–{max_qty:g} kg range."
        reasons.append(qty_suitability)
    elif lot_qty < min_qty and min_qty > 0:
        ratio = lot_qty / min_qty
        qty_score = round(15.0 * max(0.2, ratio), 1)
        qty_suitability = f"Partial lot: {lot_qty:g} kg is below minimum {min_qty:g} kg (aggregation may be needed)."
    else:
        ratio = max_qty / lot_qty if lot_qty > 0 else 0
        qty_score = round(15.0 * max(0.35, ratio), 1)
        qty_suitability = f"Surplus lot: {lot_qty:g} kg exceeds max {max_qty:g} kg (partial offer possible)."

    # 4. Distance band (15 points)
    lot_band = _region_band(f"{lot.get('region', '')} {lot.get('approx_location', '')}")
    req_band = _region_band(req.get("preferred_region", ""))
    diff = abs(lot_band - req_band)
    max_diff = DISTANCE_BAND_LIMIT.get(req.get("max_distance_band", "regional"), 2)
    if diff == 0:
        dist_score = 15.0
        reasons.append(f"Same industrial cluster band ({lot.get('region') or lot.get('approx_location')}).")
    elif diff <= max_diff:
        dist_score = round(15.0 * max(0.4, 1.0 - diff * 0.25), 1)
        reasons.append(f"Within acceptable transport band ({lot.get('region') or lot.get('approx_location')}).")
    else:
        dist_score = 4.0
        missing_info.append("Longer haul freight estimate required (outside preferred distance band).")

    # 5. Availability (10 points)
    lot_avail = (lot.get("availability_status") or "").lower()
    req_avail = (req.get("required_availability") or "").lower()
    if "immediate" in lot_avail or (req_avail and req_avail in lot_avail):
        avail_score = 10.0
        avail_note = f"Available: {lot.get('availability_status') or 'Immediate'}."
        reasons.append(avail_note)
    elif lot_avail:
        avail_score = 7.0
        avail_note = f"Scheduled availability: {lot.get('availability_status')}."
    else:
        avail_score = 4.0
        avail_note = "Availability schedule not explicitly stated."
        missing_info.append("Pickup window / availability confirmation.")

    if not lot.get("handling_requirements"):
        missing_info.append("Handling / PPE requirements not specified.")

    total_score = round(min(100.0, cat_score + spec_score + qty_score + dist_score + avail_score), 1)

    return {
        "lot": lot,
        "requirement_id": req["id"],
        "score": total_score,
        "excluded": False,
        "exclusion_reason": None,
        "breakdown": {
            "category_fit": round(cat_score, 1),
            "specification_fit": round(spec_score, 1),
            "quantity_fit": round(qty_score, 1),
            "distance_band": round(dist_score, 1),
            "availability": round(avail_score, 1),
        },
        "compatibility_reasons": reasons,
        "quantity_suitability": qty_suitability,
        "spec_compatibility": spec_compat,
        "availability_note": avail_note,
        "missing_information": missing_info,
    }


def _excluded_result(lot: Dict[str, Any], req: Dict[str, Any], reason: str) -> Dict[str, Any]:
    return {
        "lot": lot,
        "requirement_id": req["id"],
        "score": 0.0,
        "excluded": True,
        "exclusion_reason": reason,
        "breakdown": {
            "category_fit": 0.0,
            "specification_fit": 0.0,
            "quantity_fit": 0.0,
            "distance_band": 0.0,
            "availability": 0.0,
        },
        "compatibility_reasons": [],
        "quantity_suitability": "Excluded from matching",
        "spec_compatibility": "Excluded",
        "availability_note": lot.get("availability_status") or "Unknown",
        "missing_information": [],
    }
