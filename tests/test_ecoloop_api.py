import os
import tempfile
import unittest
from pathlib import Path

from fastapi import HTTPException, Request, UploadFile
from pydantic import ValidationError

_TMP_DIR = tempfile.TemporaryDirectory()
os.environ["ECOLOOP_DB_PATH"] = str(Path(_TMP_DIR.name) / "test_ecoloop.db")
os.environ["ECOLOOP_UPLOAD_DIR"] = str(Path(_TMP_DIR.name) / "uploads")

import main  # noqa: E402
from backend.auth import decode_access_token, require_roles  # noqa: E402
from backend.database import _adapt_sql  # noqa: E402
from backend.rate_limit import rate_limit, reset_rate_limits  # noqa: E402
from backend.routes import auth_routes, lots_routes, matching_routes, transactions_routes  # noqa: E402
from backend.schemas import RegisterRequest  # noqa: E402


class EcoLoopChainTests(unittest.TestCase):
    @classmethod
    def tearDownClass(cls):
        _TMP_DIR.cleanup()

    def _expect_http(self, fn, expected_status: int):
        with self.assertRaises(HTTPException) as ctx:
            fn()
        self.assertEqual(ctx.exception.status_code, expected_status)

    def test_01_auth_and_privilege_escalation_blocked(self):
        health = main.health_check()
        self.assertEqual(health["status"], "running")

        # Self-registering as admin must be rejected by schema validation
        with self.assertRaises(ValidationError):
            RegisterRequest(
                email="hack@ecoloop.demo",
                password="StrongPassword123",
                full_name="Escalation Attempt",
                role="admin",
            )

        # Short password rejected
        with self.assertRaises(ValidationError):
            RegisterRequest(
                email="short@ecoloop.demo",
                password="123",
                full_name="Short Pass",
                role="generator",
            )

        # Wrong password rejected (401)
        self._expect_http(
            lambda: auth_routes.login(auth_routes.LoginRequest(email="generator@ecoloop.demo", password="wrong")),
            401,
        )

    def _make_upload(self, filename: str, data: bytes) -> UploadFile:
        spooled = tempfile.SpooledTemporaryFile(max_size=1024 * 1024)
        spooled.write(data)
        spooled.seek(0)
        self.addCleanup(spooled.close)
        return UploadFile(filename=filename, file=spooled)

    def test_02_upload_magic_bytes_and_extension_validation(self):
        gen_auth = auth_routes.login(auth_routes.LoginRequest(email="generator@ecoloop.demo", password="EcoLoopDemo@2026"))
        gen_tok = decode_access_token(gen_auth["access_token"])

        bad_ext = self._make_upload("payload.exe", b"MZ1234")
        with self.assertRaises(HTTPException) as ctx1:
            auth_routes.upload_evidence_files(files=[bad_ext], token=gen_tok)
        self.assertEqual(ctx1.exception.status_code, 400)

        spoofed_png = self._make_upload("fake.png", b"not-actually-a-png")
        with self.assertRaises(HTTPException) as ctx2:
            auth_routes.upload_evidence_files(files=[spoofed_png], token=gen_tok)
        self.assertEqual(ctx2.exception.status_code, 400)

        valid_png_bytes = (
            b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
            b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc```\x00\x00\x00\x04\x00\x01"
            b"\xf6\x178U\x00\x00\x00\x00IEND\xaeB`\x82"
        )
        valid_png = self._make_upload("valid.png", valid_png_bytes)
        res = auth_routes.upload_evidence_files(files=[valid_png], token=gen_tok)
        self.assertEqual(len(res["urls"]), 1)

    def test_03_postgres_sql_adapter(self):
        self.assertEqual(
            _adapt_sql("SELECT * FROM users WHERE email = ? AND role = ?", True),
            "SELECT * FROM users WHERE email = %s AND role = %s",
        )

    def test_04_full_industrial_lifecycle_and_idor_guards(self):
        # Register a second buyer & new generator
        new_gen = auth_routes.register(
            RegisterRequest(
                email="auditgen@industry.demo",
                password="StrongPassword123",
                full_name="Audit Generator",
                role="generator",
            )
        )
        other_buyer = auth_routes.register(
            RegisterRequest(
                email="otherbuyer@industry.demo",
                password="StrongPassword123",
                full_name="Other Buyer",
                role="buyer",
            )
        )
        new_gen_tok = decode_access_token(new_gen["access_token"])
        other_buy_tok = decode_access_token(other_buyer["access_token"])

        buy_tok = decode_access_token(
            auth_routes.login(auth_routes.LoginRequest(email="buyer@ecoloop.demo", password="EcoLoopDemo@2026"))["access_token"]
        )
        col_tok = decode_access_token(
            auth_routes.login(auth_routes.LoginRequest(email="collector@ecoloop.demo", password="EcoLoopDemo@2026"))["access_token"]
        )
        adm_tok = decode_access_token(
            auth_routes.login(auth_routes.LoginRequest(email="admin@ecoloop.demo", password="EcoLoopDemo@2026"))["access_token"]
        )

        # Role enforcement checks
        self._expect_http(lambda: require_roles("admin")(buy_tok), 403)
        self._expect_http(lambda: require_roles("collector")(new_gen_tok), 403)

        # Create draft -> verify hidden from marketplace -> submit -> manual fallback -> verify
        draft = lots_routes.create_scrap_lot(
            lots_routes.CreateLotRequest(
                title="Audit Aluminium 6061 Batch",
                category="Metal",
                subtype="Aluminium 6061",
                source_process="CNC Milling",
                quantity_kg=240,
                unit="kg",
                condition_notes="Dry sorted machine offcuts",
                description="Clean 6061 offcuts",
                approx_location="Bhosari MIDC",
                region="Pune",
                availability_status="Immediate",
                handling_requirements="Dry pallet",
                images=[],
                estimated_value_inr=45000,
                restricted_flag=False,
                submit_for_verification=False,
            ),
            token=new_gen_tok,
        )
        lot_id = draft["lot"]["id"]
        self._expect_http(lambda: lots_routes.get_lot_detail(lot_id, token=buy_tok), 403)

        lots_routes.submit_draft_lot(lot_id, token=new_gen_tok)
        lots_routes.manual_screen_lot(
            lot_id,
            lots_routes.ManualScreenRequest(
                suggested_categories=["Aluminium 6061"],
                visible_characteristics=["Dry CNC offcuts"],
                missing_specifications=["Spectrometer assay"],
                uncertainty_notes="Manual advisory check",
                hazard_or_residue_flags=[],
                advisory_summary="Advisory fallback saved",
            ),
            token=new_gen_tok,
        )

        # Offer before verification blocked
        self._expect_http(
            lambda: matching_routes.create_offer(
                matching_routes.OfferRequest(
                    lot_id=lot_id,
                    requested_quantity_kg=200,
                    proposed_price_basis="INR 180/kg",
                    terms="48h pickup",
                    acceptance_criteria="Dry 6061",
                ),
                token=buy_tok,
            ),
            400,
        )

        lots_routes.verify_scrap_lot(
            lot_id,
            lots_routes.VerifyLotRequest(
                verified_grade="Grade A / Al-6061",
                purity_percent=98.2,
                tester_notes="Verified clean offcuts",
                approve=True,
            ),
            token=adm_tok,
        )
        self.assertTrue(any(l["id"] == lot_id for l in lots_routes.list_lots(marketplace_only=True)["lots"]))

        # Requirement & IDOR check
        req = matching_routes.create_requirement(
            matching_routes.RequirementRequest(
                material_category="Metal",
                subtype="Aluminium 6061",
                required_specs="Grade A Al-6061 dry",
                min_quantity_kg=100,
                max_quantity_kg=400,
                preferred_region="Pune",
                max_distance_band="regional",
                required_availability="Immediate",
                exclude_hazards=True,
            ),
            token=buy_tok,
        )
        req_id = req["requirement"]["id"]
        self._expect_http(lambda: matching_routes.run_matching_for_requirement(req_id, token=other_buy_tok), 403)
        matches = matching_routes.run_matching_for_requirement(req_id, token=buy_tok)["matches"]
        matched = next(m for m in matches if m["lot"]["id"] == lot_id)
        self.assertFalse(matched["excluded"])
        self.assertGreater(matched["score"], 70)

        # Offer -> Accept -> Collector -> Receipt discrepancy dispute -> Resolve -> Reuse -> Impact
        off = matching_routes.create_offer(
            matching_routes.OfferRequest(
                lot_id=lot_id,
                requested_quantity_kg=240,
                proposed_price_basis="INR 185/kg",
                terms="24h pickup",
                acceptance_criteria="Dry 6061",
            ),
            token=buy_tok,
        )
        tx_id = matching_routes.respond_to_offer(
            off["offer"]["id"],
            matching_routes.OfferResponseRequest(action="accept", note="Accepted"),
            token=new_gen_tok,
        )["transaction"]["id"]

        transactions_routes.collector_accept_task(tx_id, token=col_tok)
        transactions_routes.collector_record_pickup(
            tx_id,
            transactions_routes.PickupRecordRequest(
                actual_collected_kg=238.0,
                pickup_notes="Weighbridge #WB-11",
                pickup_evidence=[],
                confirm_handover=True,
            ),
            token=col_tok,
        )

        rcpt = transactions_routes.buyer_confirm_receipt(
            tx_id,
            transactions_routes.ReceiptConfirmRequest(
                received_quantity_kg=235.0,
                accepted_quantity_kg=235.0,
                discrepancy_note="3 kg moisture loss",
            ),
            token=buy_tok,
        )
        self.assertTrue(rcpt["dispute_created"])

        # Other unrelated buyer must NOT see this dispute
        self.assertFalse(
            any(d["transaction_id"] == tx_id for d in transactions_routes.list_disputes(token=other_buy_tok)["disputes"])
        )
        open_d = next(d for d in transactions_routes.list_disputes(token=adm_tok)["disputes"] if d["transaction_id"] == tx_id)
        transactions_routes.resolve_dispute(
            open_d["id"],
            transactions_routes.ResolveDisputeRequest(resolution_notes="Net weight agreed"),
            token=adm_tok,
        )

        transactions_routes.submit_reuse_evidence(
            tx_id,
            transactions_routes.ReuseEvidenceRequest(reuse_summary="Melted in furnace #F2", reuse_evidence=[]),
            token=buy_tok,
        )
        transactions_routes.verify_reuse_evidence(
            tx_id,
            transactions_routes.VerifyReuseRequest(approve=True, reviewer_notes="Verified"),
            token=adm_tok,
        )

        impact = transactions_routes.get_impact()
        self.assertEqual(impact["verified_reuse_kg"], 1035.0)
        events = transactions_routes.get_custody_events(lot_id=lot_id)["events"]
        self.assertGreaterEqual(len(events), 8)

    def test_05_rate_limiter_enforces_429(self):
        reset_rate_limits()
        limiter = rate_limit("test-scope", max_requests=2, window_seconds=60)
        fake_req = Request({"type": "http", "client": ("10.0.0.1", 12345), "headers": []})
        limiter(fake_req)
        limiter(fake_req)
        with self.assertRaises(HTTPException) as ctx:
            limiter(fake_req)
        self.assertEqual(ctx.exception.status_code, 429)


if __name__ == "__main__":
    unittest.main()
