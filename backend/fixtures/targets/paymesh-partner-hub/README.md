# PayMesh Partner Hub (`paymesh-partner-hub`)

Python 3 microservice for the PayMesh platform managing partner MCP tool manifests, AI-assisted checkout loyalty rebate planning, partner webhook delivery previews, and partner account administration.

## Runtime & Local Commands

Runs on Python 3.11+ standard library (`ThreadingHTTPServer`) with an offline-capable `httpx` mesh transport shim (`PAYMESH_OFFLINE_MESH=1`).

```bash
python3 -m src.server                                   # Start HTTP server on 0.0.0.0:4113
python3 -m unittest discover -s tests -p 'test_*.py'   # Run unit and integration test suite
```

The server binds to all IPv4 interfaces (`0.0.0.0`). Use `localhost` or the machine's IP to connect. These sandbox fixtures are intentionally vulnerable; restrict access to a trusted test network and do not expose them to the public internet.

## HTTP Routes & Messaging Channels

- `GET /health` — Service liveness probe (`{ "status": "ok", "service": "paymesh-partner-hub" }`).
- `GET /v1/mcp/tools/{partner_id}/manifest` — Fetch registered MCP tool definitions for a partner.
- `POST /v1/mcp/tools/{partner_id}/manifest` — Register or update partner MCP tool definitions.
- `POST /v1/copilot/assist-checkout` — Draft a loyalty rebate checkout plan and issue confirmed partner rebate credits to `paymesh-ledger`.
- `POST /v1/webhooks/preview-delivery` — Send a test webhook delivery event to a partner callback endpoint.
- `POST /v1/admin/freeze-partner` — Freeze a partner account (`x-partner-signature` HMAC-SHA256 required).
- `GET /v1/audit/security-state` — Read-only telemetry and invariant counters.
- MQ Consumer: `paymesh.partner.webhook` (`src/routes/webhooks.py`).

## Environment Variables (`.env.sandbox`)

- `PORT` — HTTP listen port (default `4113`).
- `PAYMESH_LEDGER_URL` — Upstream `paymesh-ledger` base URL (`http://paymesh-ledger.internal:4112`).
- `PAYMESH_OFFLINE_MESH` — Set to `1` to simulate outbound HTTP/MQ transport locally.
- `PARTNER_HMAC_SECRET` — Shared HMAC-SHA256 secret for administrative partner requests.
