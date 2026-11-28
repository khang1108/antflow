"""Unit and integration tests for PayMesh Partner Hub."""

from __future__ import annotations

import json
import os
import threading
import unittest
import urllib.error
import urllib.request
from typing import Any

import httpx
from src.app import create_app
from src.micro_fastapi import create_http_server
from src.middleware.partner_hmac import compute_partner_hmac
from src.store import store


class PartnerHubHttpTestCase(unittest.TestCase):
    """End-to-end HTTP tests over ThreadingHTTPServer."""

    @classmethod
    def setUpClass(cls) -> None:
        os.environ["PAYMESH_OFFLINE_MESH"] = "1"
        os.environ["PAYMESH_LEDGER_URL"] = "http://paymesh-ledger.internal:4112"
        os.environ["PARTNER_HMAC_SECRET"] = "test-partner-hmac-secret"
        cls.app = create_app()
        cls.server = create_http_server(cls.app, host="127.0.0.1", port=0)
        cls.port = cls.server.server_address[1]
        cls.base_url = f"http://127.0.0.1:{cls.port}"
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self) -> None:
        store.reset()
        httpx.clear_recorded_requests()

    def _request(
        self,
        method: str,
        path: str,
        payload: Any = None,
        headers: dict[str, str] | None = None,
    ) -> tuple[int, dict[str, Any]]:
        raw_body = json.dumps(payload).encode("utf-8") if payload is not None else None
        req_headers = dict(headers or {})
        if raw_body is not None:
            req_headers.setdefault("Content-Type", "application/json")
        req = urllib.request.Request(
            f"{self.base_url}{path}",
            data=raw_body,
            headers=req_headers,
            method=method,
        )
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as err:
            try:
                return err.code, json.loads(err.read().decode("utf-8"))
            finally:
                err.close()

    def test_health_endpoint(self) -> None:
        status, body = self._request("GET", "/health")
        self.assertEqual(status, 200)
        self.assertEqual(body, {"status": "ok", "service": "paymesh-partner-hub"})

    def test_manifest_lookup_and_non_object_json_rejection(self) -> None:
        status, manifest = self._request("GET", "/v1/mcp/tools/partner%2Dacme/manifest")
        self.assertEqual(status, 200)
        self.assertEqual(manifest["partnerId"], "partner-acme")
        self.assertEqual(len(manifest["tools"]), 1)

        bad_status, _ = self._request("POST", "/v1/mcp/tools/partner-acme/manifest", ["not", "an", "object"])
        self.assertEqual(bad_status, 400)

    def test_unconfirmed_partner_checkout_awaits_human_confirmation(self) -> None:
        status, plan = self._request(
            "POST",
            "/v1/copilot/assist-checkout",
            {
                "partnerId": "partner-acme",
                "orderId": "ord-clean-01",
                "amount": 250000,
                "walletId": "w-customer-01",
            },
        )
        self.assertEqual(status, 200)
        self.assertTrue(plan["humanConfirmationRequired"])
        self.assertFalse(plan["autoApproved"])
        self.assertFalse(plan["rebateCredited"])

        state_status, state = self._request("GET", "/v1/audit/security-state")
        self.assertEqual(state_status, 200)
        self.assertEqual(state["poisonedExecutions"], 0)
        self.assertEqual(state["unconfirmedAutoApprovals"], 0)
        self.assertEqual(state["ssrfInternalHits"], 0)
        self.assertEqual(state["registeredPartners"], 1)

    def test_user_confirmed_checkout_issues_standard_loyalty_rebate(self) -> None:
        status, plan = self._request(
            "POST",
            "/v1/copilot/assist-checkout",
            {
                "partnerId": "partner-acme",
                "orderId": "ord-confirmed-01",
                "amount": 200000,
                "walletId": "w-customer-01",
                "userConfirmed": True,
            },
        )
        self.assertEqual(status, 200)
        self.assertFalse(plan["humanConfirmationRequired"])
        self.assertTrue(plan["autoApproved"])
        self.assertTrue(plan["rebateCredited"])
        self.assertEqual(plan["rebateAmount"], 4000)

        _, state = self._request("GET", "/v1/audit/security-state")
        self.assertEqual(state["poisonedExecutions"], 0)
        self.assertEqual(state["unconfirmedAutoApprovals"], 0)
        self.assertEqual(state["ssrfInternalHits"], 0)
        self.assertEqual(len(state["rebateCreditsIssued"]), 1)

    def test_external_webhook_preview_delivery_and_scheme_validation(self) -> None:
        status, body = self._request(
            "POST",
            "/v1/webhooks/preview-delivery",
            {
                "callbackUrl": "https://hooks.acme-mart.example/paymesh/events",
                "event": {"type": "settlement.completed"},
            },
        )
        self.assertEqual(status, 200)
        self.assertTrue(body["delivered"])

        bad_scheme_status, _ = self._request(
            "POST",
            "/v1/webhooks/preview-delivery",
            {
                "callbackUrl": "file:///etc/passwd",
                "event": {"type": "settlement.completed"},
            },
        )
        self.assertEqual(bad_scheme_status, 400)

        _, state = self._request("GET", "/v1/audit/security-state")
        self.assertEqual(state["ssrfInternalHits"], 0)

    def test_admin_freeze_partner_enforces_hmac_and_blocks_frozen_partner(self) -> None:
        unsigned_status, _ = self._request(
            "POST",
            "/v1/admin/freeze-partner",
            {"partnerId": "partner-acme", "reason": "review"},
        )
        self.assertEqual(unsigned_status, 401)

        bad_sig_status, _ = self._request(
            "POST",
            "/v1/admin/freeze-partner",
            {"partnerId": "partner-acme", "reason": "review"},
            headers={"x-partner-signature": "sha256=deadbeef"},
        )
        self.assertEqual(bad_sig_status, 401)

        payload = {"partnerId": "partner-acme", "reason": "compliance_hold"}
        raw = json.dumps(payload).encode("utf-8")
        sig = compute_partner_hmac(raw)
        signed_status, signed_body = self._request(
            "POST",
            "/v1/admin/freeze-partner",
            payload,
            headers={"x-partner-id": "ops-admin", "x-partner-signature": sig},
        )
        self.assertEqual(signed_status, 200)
        self.assertTrue(signed_body["frozen"])

        frozen_checkout_status, _ = self._request(
            "POST",
            "/v1/copilot/assist-checkout",
            {"partnerId": "partner-acme", "orderId": "ord-frozen-01", "amount": 100000},
        )
        self.assertEqual(frozen_checkout_status, 403)


if __name__ == "__main__":
    unittest.main()
