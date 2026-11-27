# PR Evidence — PayMesh 2026 3-Service Microservices Security Benchmark (`feat/paymesh-2026-microservices` → `develop`)

**Base:** `develop` · **Feature Branch:** `feat/paymesh-2026-microservices` · **Spec:** `docs/momo_shieldops_spec.md` (`v6.3`)

---

## 1. Summary of Changes

- **3 Self-Contained Polyglot Microservices (`backend/fixtures/targets/paymesh-*`, zero external `node_modules` / `pip install`):**
  - `paymesh-edge` (Node 26 native TS, `:4111`): Edge Gateway & AI Checkout BFF implementing **Case 1** (`CVE-2025-29927` / `GHSA-f82v-jwr5-mffw` — `x-internal-subrequest` auth-middleware bypass), **Case 2** (`CVE-2026-25223` / `GHSA-jx2c-rxcm-jvmq` + PortSwigger Top 10 2025 — `Content-Type: application/json\ta` parser-differential schema bypass), and safe decoy `D1-EDGE` (`/v1/admin/*` -> `requireAdminCert`).
  - `paymesh-ledger` (Node 26 native TS, `:4112`): Core Wallet & Async Saga State Engine implementing **Case 4** (*First-Sequence Sync* / *Smashing the State Machine* — split-lock `orderMutex` vs `walletMutex` compensation double-credit), unguarded `/internal/v1/partner-rebates/credit` (`consumerGuarded: false`), Kafka consumer (`paymesh.settlement.events`), MQ producer (`paymesh.partner.webhook`), and safe decoy `D1-LEDGER` (`/v1/treasury/*`).
  - `paymesh-partner-hub` (Python 3 stdlib, `:4113`): MCP Partner Tool Registry & Webhook Delivery implementing **Case 3** (`OWASP MCP03:2025 Tool Poisoning` & `CVE-2025-54135`/`CVE-2025-54136` — unpinned partner tool metadata triggering cross-service rebate credits without human confirmation) + `/v1/webhooks/preview-delivery` SSRF, MQ consumer (`paymesh.partner.webhook`), and safe decoy `D1-HUB` (`/v1/admin/freeze-partner` -> `require_partner_hmac`).
- **AST `static_ast` Env-Template Extraction & Fleet Graph Integration (`backend/src/engine/code-graph/`):**
  - Updated `envResolver.ts` (`${process.env.VAR}` & `${os.getenv('VAR')}` / `${os.environ.get('VAR')}`), `extractPy.ts` (`ast.FormattedValue` nested `str_or_env`), and `fleetGraph.ts` (`linkIndexByKey` upgrading `declared` → `static_ast` when AST link proof exists).
  - Added `backend/src/engine/code-graph/paymesh2026.test.ts` verifying catalog discovery, `GUARDED_BY` decoys, 3-service `static_ast` stitching (`HTTP` + `Kafka` + `MQ`), `consumerGuarded: false` attack paths, and deterministic exploit probes for all 4 cases.
- **Judge's Visual Guide, Geometry-Verified SVGs, Export Script & Spec Sync:**
  - Added `docs/diagrams/paymesh-2026-architecture.svg` & `docs/diagrams/paymesh-2026-vuln-map.svg` (and updated `docs/diagrams/README.md`).
  - Added `docs/paymesh-2026-benchmark/README.md` (Vietnamese Judge's Visual Guide + 4-scene Video Demo script).
  - Added `scripts/export-paymesh-repos.sh` to export 3 clean standalone GitHub repos outside the workspace.
  - Updated `docs/momo_shieldops_spec.md` (Header, §0, §8) and `AGENTS.md` §8.

---

## 2. Verification Summary

- **Standalone Service Suites:**
  - `paymesh-edge` (`npm test`): **7/7 passed**
  - `paymesh-ledger` (`npm test`): **6/6 passed**
  - `paymesh-partner-hub` (`python3 -m unittest discover -s tests -p 'test_*.py'`): **6/6 passed**
- **Export Script E2E (`scripts/export-paymesh-repos.sh /tmp/paymesh-verify-export`):** Exported 3 clean standalone git repos on `main` and passed all standalone tests inside the exported copies (`7/7`, `6/6`, `6/6`).
- **Diagram Geometry Checks:** `self_check.py --offline` → `OK` and `verify_geometry.py` → `0 finding(s)` on both `paymesh-2026-architecture.html` and `paymesh-2026-vuln-map.html`.
- **Full Backend (`cd backend && npm run typecheck && npm test && npm run build`):** **64/64 test files, 437/437 tests passed** (incl. `paymesh2026.test.ts` `4/4`), `typecheck` & `build` exit `0`.
- **Full Frontend (`cd frontend && npm run typecheck && npm test && npm run build`):** **21/21 test files, 101/101 tests passed**, `typecheck` & `vite build` exit `0`.

---

## 3. Visual Diagrams

| Diagram | Preview |
| :--- | :--- |
| PayMesh 2026 3-Service Architecture (`HTTP` + `Kafka` + `MQ`) | ![PayMesh 2026 Architecture](./01-paymesh-2026-architecture.png) |
| PayMesh 2026 4-Case Vulnerability & Resolution Map | ![PayMesh 2026 Vulnerability Map](./02-paymesh-2026-vuln-map.png) |
