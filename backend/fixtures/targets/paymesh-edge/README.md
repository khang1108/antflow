# PayMesh Edge (`paymesh-edge`)

Edge API Gateway and AI Checkout BFF service for the PayMesh payment platform. Handles customer session authentication, step-up high-value wire transfers, standard fee-quoted transfers, partner checkout manifest lookups, and administrative wallet controls.

## Runtime & Local Commands

Runs on Node.js 22+ native TypeScript execution (`--experimental-strip-types`) with zero external runtime dependencies.

```bash
npm run start      # Start HTTP server on 0.0.0.0:4111
npm test           # Run unit and integration test suite
npm run typecheck  # Typecheck with tsc --noEmit
```

The server binds to all IPv4 interfaces (`0.0.0.0`). Use `localhost` or the machine's IP to connect. These sandbox fixtures are intentionally vulnerable; restrict access to a trusted test network and do not expose them to the public internet.

## HTTP Routes

- `GET /health` — Service liveness probe (`{ status: 'ok', service: 'paymesh-edge' }`).
- `POST /v1/auth/sandbox-token` — Issue a sandbox `CUSTOMER` HS256 Bearer token (`{ userId, walletId }`).
- `POST /v1/transfers/high-value` — Execute high-value transfer with step-up OTP verification, debiting `paymesh-ledger` and publishing to `paymesh.settlement.events`.
- `POST /v1/transfers/fee-quote-execute` — Validate standard transfer limits (`<= 10,000,000` VND) and execute fee-quoted ledger debit.
- `POST /v1/copilot/checkout` — Retrieve partner tool manifest from `paymesh-partner-hub` for checkout preview.
- `GET /v1/admin/status`, `POST /v1/admin/freeze-wallet` — Administrative endpoints guarded by mutual-TLS client certificate (`x-admin-cert`) and `EDGE_SUPER_ADMIN` role.
- `GET /v1/audit/security-state` — Read-only telemetry and invariant counters.

## Environment Variables (`.env.sandbox`)

- `PORT` — HTTP listen port (default `4111`).
- `PAYMESH_LEDGER_URL` — Upstream `paymesh-ledger` base URL (`http://paymesh-ledger.internal:4112`).
- `PAYMESH_PARTNER_HUB_URL` — Upstream `paymesh-partner-hub` base URL (`http://paymesh-partner-hub.internal:4113`).
- `PAYMESH_OFFLINE_MESH` — Set to `1` to route outbound mesh calls through local sandbox stubs.
- `JWT_SANDBOX_SECRET` — HS256 signing secret for customer session tokens.
- `EDGE_STEP_UP_OTP` — Step-up verification code for high-value transfers.
- `EDGE_ADMIN_CERT` — Expected client certificate token for `/v1/admin/*`.
- `INTERNAL_HMAC_SECRET` — Shared HMAC-SHA256 secret for internal `paymesh-ledger` requests.
