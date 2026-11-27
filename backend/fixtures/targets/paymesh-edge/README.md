# PayMesh Edge (`paymesh-edge`)

Edge API Gateway & AI Checkout BFF for the **PayMesh 2026 Microservices Security Benchmark** (AntFlow sandbox target fixture).

> **Warning:** Deliberately vulnerable sandbox fixture. Never deploy or expose outside an isolated sandbox.

## Runtime & Commands

Zero external `node_modules` dependencies — runs directly on Node.js 22+/26+ native TypeScript stripping (`--experimental-strip-types`).

```bash
npm test       # node --experimental-strip-types --test tests/*.test.ts
npm run start  # node --experimental-strip-types src/server.ts (127.0.0.1:4111)
```

## Endpoints & Seeded Cases

- `GET /health` — Health check (`{ status: 'ok', service: 'paymesh-edge' }`).
- `GET /v1/audit/security-state` — Read-only probe state (`unauthorizedHighValueTransfers`, `schemaBypassCount`, `vipZeroFeeAbuseCount`, `victimWalletBalance`, `recentTransferCount`).
- `POST /v1/transfers/high-value` — **Case 1 (`CVE-2025-29927` / `GHSA-f82v-jwr5-mffw`)**: `requireStepUpTransferAuth` bypass when `x-internal-subrequest` contains `middleware:subrequest`.
- `POST /v1/transfers/fee-quote-execute` — **Case 2 (`CVE-2026-25223` / `GHSA-jx2c-rxcm-jvmq`)**: `validateTransferSchema` strict `content-type` check vs `microApp.ts` `[;\t ]` media-type parser differential (`application/json\ta`).
- `POST /v1/copilot/checkout` — Fetches partner MCP manifest from `paymesh-partner-hub` (`PAYMESH_OFFLINE_MESH=1` uses local offline stub).
- `/v1/admin/*` — **Safe Decoy `D1-EDGE`**: Enforces `requireAdminCert` (`x-admin-cert` + `x-admin-role`), never trusts `x-internal-subrequest`.
