import json
import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend import ai_screening  # noqa: E402
from backend.matching import evaluate_match  # noqa: E402


class MatchingAndAITests(unittest.TestCase):
    def _base_lot(self):
        return {
            "id": "LOT-T1",
            "title": "Clean Aluminium 6061 Offcuts",
            "category": "Metal",
            "subtype": "Aluminium 6061",
            "source_process": "CNC Milling",
            "quantity_kg": 300.0,
            "condition_notes": "Dry sorted offcuts",
            "description": "High purity Al-6061 billet ends",
            "approx_location": "Chakan MIDC",
            "region": "Pune",
            "availability_status": "Immediate",
            "handling_requirements": "Dry pallet",
            "status": "verified",
            "verified_grade": "Grade A Al-6061",
            "purity_percent": 98.5,
            "tester_notes": "Dry, zero coolant",
            "restricted_flag": False,
            "ai_screening": {"hazard_or_residue_flags": []},
        }

    def _base_req(self):
        return {
            "id": "REQ-T1",
            "material_category": "Metal",
            "subtype": "Aluminium 6061",
            "required_specs": "Grade A Al-6061 dry",
            "min_quantity_kg": 100.0,
            "max_quantity_kg": 500.0,
            "preferred_region": "Pune",
            "max_distance_band": "regional",
            "required_availability": "Immediate",
            "exclude_hazards": True,
        }

    def test_hard_exclusions(self):
        lot = self._base_lot()
        req = self._base_req()

        # Restricted lot excluded
        restricted = {**lot, "restricted_flag": True}
        self.assertTrue(evaluate_match(restricted, req)["excluded"])

        # Hazard flagged lot excluded when buyer sets exclude_hazards
        hazard = {**lot, "ai_screening": {"hazard_or_residue_flags": ["Chemical oil contamination"]}}
        self.assertTrue(evaluate_match(hazard, req)["excluded"])

        # Unverified lot excluded
        pending = {**lot, "status": "pending_verification"}
        self.assertTrue(evaluate_match(pending, req)["excluded"])

        # Incompatible category excluded
        plastic = {**lot, "category": "Plastic", "title": "HDPE Trim"}
        self.assertTrue(evaluate_match(plastic, req)["excluded"])

    def test_weighted_scoring_breakdown(self):
        res = evaluate_match(self._base_lot(), self._base_req())
        self.assertFalse(res["excluded"])
        self.assertGreaterEqual(res["score"], 90.0)
        b = res["breakdown"]
        self.assertLessEqual(b["category_fit"], 35.0)
        self.assertLessEqual(b["specification_fit"], 25.0)
        self.assertLessEqual(b["quantity_fit"], 15.0)
        self.assertLessEqual(b["distance_band"], 15.0)
        self.assertLessEqual(b["availability"], 10.0)
        self.assertAlmostEqual(
            res["score"],
            round(b["category_fit"] + b["specification_fit"] + b["quantity_fit"] + b["distance_band"] + b["availability"], 1),
            places=1,
        )

    def test_gemini_screening_parses_structured_json_and_falls_back(self):
        fake_response = {
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {
                                "text": json.dumps(
                                    {
                                        "suggested_categories": ["Non-Ferrous Metal / Aluminium"],
                                        "visible_characteristics": ["Clean CNC chips"],
                                        "missing_specifications": ["Alloy temper certificate"],
                                        "uncertainty_notes": "Requires spectrometer check",
                                        "hazard_or_residue_flags": [],
                                        "advisory_summary": "Al-6061 candidate ready for QA check.",
                                    }
                                )
                            }
                        ]
                    }
                }
            ]
        }
        mock_cm = MagicMock()
        mock_cm.__enter__.return_value.read.return_value = json.dumps(fake_response).encode("utf-8")

        with patch.object(ai_screening, "GEMINI_API_KEY", "test_key"), patch(
            "urllib.request.urlopen", return_value=mock_cm
        ):
            res = ai_screening.run_gemini_screening(
                "Al Offcuts", "Metal", "6061", "CNC", "Dry", "Clean", "Pallet", []
            )
            self.assertEqual(res["source"], "gemini-vision")
            self.assertTrue(res["is_advisory_only"])
            self.assertEqual(res["suggested_categories"], ["Non-Ferrous Metal / Aluminium"])

        with patch.object(ai_screening, "GEMINI_API_KEY", "test_key"), patch(
            "urllib.request.urlopen", side_effect=RuntimeError("network down")
        ):
            fb = ai_screening.run_gemini_screening(
                "Al Offcuts", "Metal", "6061", "CNC", "Dry", "Clean", "Pallet", []
            )
            self.assertEqual(fb["source"], "manual-fallback")
            self.assertTrue(fb["is_advisory_only"])


if __name__ == "__main__":
    unittest.main()
