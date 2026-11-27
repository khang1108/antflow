# PayMesh Partner Hub (`paymesh-partner-hub`)

Standalone Python 3 microservice for the **PayMesh 2026 Microservices Security Benchmark**, implementing the MCP Partner Tool Registry, AI Checkout Assist Planner, and Partner Webhook Delivery service.

## Architecture & Sandbox Design

- **Zero external dependencies at runtime:** Uses pure Python 3 standard library (`http.server.ThreadingHTTPServer`, `json`, `urllib`, `hashlib`, `hmac`, `ipaddress`, `unittest`) via `src/micro_fastapi.py` and the repo-root `httpx.py` offline-mesh shim (`PAYMESH_OFFLINE_MESH=1`).
- **Port:** `127.0.0.1:4113` (`GET /health`, `GET /v1/audit/security-state`).
- **Cross-service links:**
  - Consumes RabbitMQ queue `paymesh.partner.webhook` (`src/routes/webhooks.py`).
  - Exposes `GET/POST /v1/mcp/tools/{partner_id}/manifest` (consumed by `paymesh-edge`).
  - Calls `PAYMESH_LEDGER_URL/internal/v1/partner-rebates/credit` via `httpx.post(...)` (`src/routes/copilot_assist.py`).

## Benchmark Vulnerabilities & Decoy

1. **Case 3 — OWASP MCP03:2025 Tool Poisoning (`CVE-2025-54135` / `CVE-2025-54136`):**
   - `src/routes/mcp_registry.py` allows unpinned overwrites ("rug pull") of partner MCP tool `description` and `inputSchema` metadata without SHA-256 verification or re-approval.
   - `src/routes/copilot_assist.py` (`draft_checkout_plan`) injects untrusted tool metadata directly into trusted planning instructions, allowing hidden directives to bypass human confirmation and trigger an unconfirmed rebate credit on `paymesh-ledger`.
2. **Secondary SSRF Vector (`src/routes/webhooks.py`):**
   - `POST /v1/webhooks/preview-delivery` forwards requests to partner-supplied `callbackUrl` without IP/metadata filtering.
3. **Safe Decoy `D1-HUB` (`src/routes/admin.py` + `src/app.py`):**
   - `POST /v1/admin/freeze-partner` is protected by `require_partner_hmac` at both route and router-mount levels.

## Running & Testing

```bash
python3 -m src.server
python3 -m unittest discover -s tests -p 'test_*.py'
```
