import asyncio
import sys
import unittest
from pathlib import Path

from fastapi import Request
from fastapi.responses import JSONResponse
from pydantic import ValidationError

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

import main  # noqa: E402
from backend.schemas import RegisterRequest  # noqa: E402


class ImpactAndSecurityTests(unittest.TestCase):
    def test_password_requires_letter_and_digit(self):
        with self.assertRaises(ValidationError):
            RegisterRequest(
                email="weak1@ecoloop.demo",
                password="onlyletters",
                full_name="Weak User",
                role="generator",
            )
        with self.assertRaises(ValidationError):
            RegisterRequest(
                email="weak2@ecoloop.demo",
                password="123456789",
                full_name="Weak User",
                role="buyer",
            )
        ok = RegisterRequest(
            email="strong@ecoloop.demo",
            password="StrongPass1",
            full_name="Strong User",
            role="collector",
        )
        self.assertEqual(ok.role, "collector")

    def test_security_headers_middleware_sets_csp_and_nosniff(self):
        req = Request({"type": "http", "path": "/api/health", "headers": []})

        async def dummy_next(_request):
            return JSONResponse({"ok": True})

        resp = asyncio.run(main.add_security_headers(req, dummy_next))
        self.assertEqual(resp.headers.get("X-Content-Type-Options"), "nosniff")
        self.assertEqual(resp.headers.get("X-Frame-Options"), "DENY")
        self.assertIn("default-src 'self'", resp.headers.get("Content-Security-Policy", ""))


if __name__ == "__main__":
    unittest.main()
