import base64
import json
import mimetypes
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from backend.config import GEMINI_API_KEY, GEMINI_MODEL, UPLOAD_DIR


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _load_image_parts(image_urls: List[str]) -> List[Dict[str, Any]]:
    parts: List[Dict[str, Any]] = []
    for url in image_urls[:4]:
        if url.startswith("data:") and ";base64," in url:
            header, b64_data = url.split(";base64,", 1)
            mime = header.replace("data:", "") or "image/jpeg"
            if mime.startswith("image/"):
                parts.append({"inline_data": {"mime_type": mime, "data": b64_data}})
        elif url.startswith("/uploads/"):
            filename = Path(url).name
            file_path = UPLOAD_DIR / filename
            if file_path.exists() and file_path.is_file():
                mime, _ = mimetypes.guess_type(str(file_path))
                data = base64.b64encode(file_path.read_bytes()).decode("ascii")
                parts.append(
                    {
                        "inline_data": {
                            "mime_type": mime or "image/jpeg",
                            "data": data,
                        }
                    }
                )
    return parts


def manual_fallback_screening(
    title: str,
    category: str,
    subtype: str,
    condition_notes: str,
    description: str,
    handling_requirements: str,
    images: List[str],
    reason: str = "AI service unavailable; deterministic fallback applied.",
    manual_override: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    if manual_override:
        return {
            "suggested_categories": manual_override.get("suggested_categories") or [category, subtype or "Industrial Scrap"],
            "visible_characteristics": manual_override.get("visible_characteristics")
            or [condition_notes or "Manual operator inspection submitted"],
            "missing_specifications": manual_override.get("missing_specifications")
            or ["Spectrometer / lab grade confirmation", "Moisture & contamination %"],
            "uncertainty_notes": manual_override.get("uncertainty_notes")
            or "Entered via manual classification fallback; requires QA verifier sign-off.",
            "hazard_or_residue_flags": manual_override.get("hazard_or_residue_flags") or [],
            "advisory_summary": manual_override.get("advisory_summary")
            or f"Manual Advisory Classification for {title}: {category} ({subtype}). Pending human QA verification.",
            "is_advisory_only": True,
            "source": "manual-fallback",
            "model": "manual-classification",
            "screened_at": _now_iso(),
        }

    combined = f"{title} {category} {subtype} {condition_notes} {description} {handling_requirements}".lower()
    suggested = [category or "Industrial By-Product"]
    characteristics = []
    missing = []
    hazards = []

    if "alum" in combined or "6061" in combined:
        suggested = ["Non-Ferrous Metal / Aluminium Alloy", "CNC & Extrusion Offcuts"]
        characteristics.append("Metallic grey sheen consistent with wrought/machined aluminium")
        missing.extend(["Exact alloy series (e.g., 6061 vs 6063)", "Coolant or cutting oil %"])
    elif "copper" in combined:
        suggested = ["Non-Ferrous Metal / Copper", "Bare Wire & Tubing Scrap"]
        characteristics.append("Reddish-orange copper surface; check for brazed brass joints")
        missing.extend(["Copper purity grade (Millberry vs Berry)", "Oxidation / insulation %"])
    elif "steel" in combined or "iron" in combined:
        suggested = ["Ferrous Metal / Carbon Steel", "Sheet Punchings / Coil Offcuts"]
        characteristics.append("Ferrous stamped or coiled steel profile")
        missing.extend(["Thickness gauge (mm)", "Surface rust / mill scale rating"])
    elif "hdpe" in combined or "plastic" in combined or "polymer" in combined:
        suggested = ["Industrial Polymer / HDPE", "Regrind / Drum Scrap"]
        characteristics.append("Rigid industrial polymer packaging or trim")
        missing.extend(["Melt flow index (MFI)", "Previous drum contents / wash certificate"])
    else:
        characteristics.append(condition_notes or "Industrial secondary material stream")
        missing.extend(["Alloy/polymer grade", "Moisture & contamination bounds"])

    if not images:
        missing.append("High-resolution material photographs for visual triage")
    if any(word in combined for word in ("oil", "coolant", "chemical", "residue", "acid", "paint")):
        hazards.append("Possible surface coolant, oil, or chemical residue — PPE & containment check required.")
    if "mixed" in combined:
        hazards.append("Mixed-lot sorting uncertainty — segregate before smelting.")

    return {
        "suggested_categories": suggested,
        "visible_characteristics": characteristics,
        "missing_specifications": missing,
        "uncertainty_notes": f"Advisory fallback ({reason}). Visual & chemical lab certification must be performed by an authorized human verifier.",
        "hazard_or_residue_flags": hazards,
        "advisory_summary": f"Advisory Screening ({suggested[0]}): {len(characteristics)} visible cue(s) noted; {len(missing)} missing spec(s) flagged for verifier review.",
        "is_advisory_only": True,
        "source": "manual-fallback",
        "model": "deterministic-fallback",
        "screened_at": _now_iso(),
    }


def run_gemini_screening(
    title: str,
    category: str,
    subtype: str,
    source_process: str,
    condition_notes: str,
    description: str,
    handling_requirements: str,
    images: List[str],
) -> Dict[str, Any]:
    if not GEMINI_API_KEY:
        return manual_fallback_screening(
            title,
            category,
            subtype,
            condition_notes,
            description,
            handling_requirements,
            images,
            reason="GEMINI_API_KEY is not configured",
        )

    prompt = (
        "You are an industrial scrap & by-product screening assistant for ECO LOOP CHAIN. "
        "Analyze the material listing details and any attached photographs. "
        "IMPORTANT: Your output is strictly advisory and NEVER constitutes material certification. "
        "Return ONLY valid JSON with keys: "
        "suggested_categories (array of strings), "
        "visible_characteristics (array of strings), "
        "missing_specifications (array of strings), "
        "uncertainty_notes (string), "
        "hazard_or_residue_flags (array of strings), "
        "advisory_summary (string).\n\n"
        f"Title: {title}\n"
        f"Category: {category} / {subtype}\n"
        f"Source Process: {source_process}\n"
        f"Condition: {condition_notes}\n"
        f"Description: {description}\n"
        f"Handling: {handling_requirements}\n"
        f"Image count attached: {len(images)}"
    )

    parts: List[Dict[str, Any]] = [{"text": prompt}]
    parts.extend(_load_image_parts(images))

    body = json.dumps(
        {
            "contents": [{"parts": parts}],
            "generationConfig": {
                "temperature": 0.2,
                "responseMimeType": "application/json",
            },
        }
    ).encode("utf-8")

    endpoint = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent"
    req = urllib.request.Request(
        endpoint,
        data=body,
        headers={
            "Content-Type": "application/json",
            "x-goog-api-key": GEMINI_API_KEY,
        },
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
        text = raw["candidates"][0]["content"]["parts"][0]["text"]
        parsed = json.loads(text)
        return {
            "suggested_categories": parsed.get("suggested_categories") or [category],
            "visible_characteristics": parsed.get("visible_characteristics") or [],
            "missing_specifications": parsed.get("missing_specifications") or [],
            "uncertainty_notes": parsed.get("uncertainty_notes")
            or "AI advisory output requires human QA verification.",
            "hazard_or_residue_flags": parsed.get("hazard_or_residue_flags") or [],
            "advisory_summary": parsed.get("advisory_summary")
            or "Gemini Vision screening completed; pending human verifier sign-off.",
            "is_advisory_only": True,
            "source": "gemini-vision",
            "model": GEMINI_MODEL,
            "screened_at": _now_iso(),
        }
    except urllib.error.HTTPError as exc:
        err_msg = f"Gemini HTTP {exc.code}"
        return manual_fallback_screening(
            title,
            category,
            subtype,
            condition_notes,
            description,
            handling_requirements,
            images,
            reason=err_msg,
        )
    except Exception as exc:
        return manual_fallback_screening(
            title,
            category,
            subtype,
            condition_notes,
            description,
            handling_requirements,
            images,
            reason=f"Gemini request failed ({type(exc).__name__})",
        )
