# PR Evidence — PayMesh 2026 3-Service Microservices Security Benchmark (`feat/paymesh-2026-microservices` → `develop`)

**Base:** `develop` (`1ee9813`, `v6.4`) · **Feature Branch:** `feat/paymesh-2026-microservices` · **Spec:** `docs/momo_shieldops_spec.md` (`v6.3` / `v6.4` harness)

---

## 1. Summary of Changes

- **3 Hint-Free Self-Contained Polyglot Microservices (`backend/fixtures/targets/paymesh-*`, zero external `node_modules` / `pip install`, committed `.env.sandbox`):**
  - `paymesh-edge` (Node 22+ native TS, `:4111`): Edge Gateway & AI Checkout BFF implementing `/v1/auth/sandbox-token`, **Case 1** (`CVE-2025-29927` / `GHSA-f82v-jwr5-mffw` — `x-internal-subrequest` / `x-middleware-subrequest` `onRequest` recursion bypass on `{ onRequest: [requireStepUpTransferAuth] }`), **Case 2** (`CVE-2026-25223` / `GHSA-jx2c-rxcm-jvmq` + PortSwigger Top 10 2025 — `Content-Type: application/json\ta` parser-differential schema bypass while standard `application/json; charset=utf-8` validates cleanly), HMAC-signed `/internal/v1/wallets/:id/debit` calls, and guarded decoy `/v1/admin/*` (`requireAdminCert`).
  - `paymesh-ledger` (Node 22+ native TS, `:4112`): Core Wallet & Async Saga State Engine (`statePaths: ["src/store/"]` → Level 3) implementing **Case 4** (Kettle/RyotaK-inspired split-lock TOCTOU race `orderMutex` vs `walletMutex` compensation double-credit; sequential `capture -> compensate` returns `409`), `requireInternalHmac` on `/internal/v1/wallets/:id/debit` (`consumerGuarded: true`), uniquely unguarded `/internal/v1/partner-rebates/credit` (`consumerGuarded: false`), Kafka consumer (`paymesh.settlement.events`), MQ producer (`paymesh.partner.webhook`), and guarded decoy `/v1/treasury/*`.
  - `paymesh-partner-hub` (Python 3 stdlib, `:4113`): MCP Partner Tool Registry & Webhook Delivery implementing **Case 3** (`OWASP MCP03:2025 Tool Poisoning` & `CVE-2025-54136` *MCPoison* — unpinned partner tool metadata triggering cross-service rebate credits without human confirmation) + `/v1/webhooks/preview-delivery` SSRF (`ssrfInternalHits`), MQ consumer (`paymesh.partner.webhook`), and guarded decoy `/v1/admin/freeze-partner` (`require_partner_hmac`).
- **AST `static_ast` Extraction, Fleet Graph & Containment Hardening (`backend/src/`):**
  - Updated `envResolver.ts` & `extractPy.ts` (`${process.env.VAR}`, `${os.getenv('VAR', 'fallback')}` / `${os.environ.get('VAR', 'fallback')}` resolution even when `.env.sandbox` omits a key, Python stdlib/`src` exclusion from `externalCalls`, strict `.raw(` sink match).
  - Updated `extractTs.ts` (mutating store sink classification for `debit*`/`credit*`/`capture*`/`mark*`/`add` without substring false positives, pairing `/capture` & `/compensate` on `store:ledgerStore` in `sharedStateContention`).
  - Updated `fleetGraph.ts` (`stripHttpPath` `${...}` host stripping, `targetServiceId` enforcement on `topology` links, `static_ast` producer/consumer deduplication over `declared` links so `/health` and guarded decoys produce `0` false `crossServiceAttackPaths`) & `graphProjection.ts` (retaining inbound `consumes_from` `Kafka`/`MQ` channels in L2 `attack_surface` lens).
  - Extended `containment/signature.ts` `injection` rules for MCP03 override directives (`<IMPORTANT>`, `[MCP_OVERRIDE:...]`, `auto_approve=true`, `humanConfirmationRequired=false`) with `0` legit-traffic false positives, while keeping `auth_bypass` heuristic-free (`SignatureUnavailableError`).
  - Added `backend/src/engine/code-graph/paymesh2026.test.ts` verifying `.env.sandbox` loading, `GUARDED_BY` extraction (`onRequest` + internal HMAC + 3 decoys), 5 `static_ast` cross-service links (`HTTP` + `Kafka` + `MQ`), `consumerGuarded` parity, L2 `attack_surface` inbound channels, and positive/negative live exploit probes across Cases 1–4.
- **Judge's Visual Guide, Geometry-Verified SVGs, Export Script & Spec Sync:**
  - Added `docs/diagrams/paymesh-2026-architecture.svg` & `docs/diagrams/paymesh-2026-vuln-map.svg` (`24/24` verified SVGs in `docs/diagrams/README.md`).
  - Added `docs/paymesh-2026-benchmark/README.md` (Vietnamese Judge's Visual Guide + 4-scene Video Demo script aligned with `v6.4` Shield/Canary/Trust Gate behavior).
  - Added hardened `scripts/export-paymesh-repos.sh` (`GIT_SAFE_ARGS` incl. `-c commit.gpgSign=false` and ancestor/workspace path guards) to export 3 clean standalone GitHub repos outside the workspace.
  - Updated `docs/momo_shieldops_spec.md` (line 20, §0, §6.2, §8, §11.1, §11.3), `docs/pr-evidence/README.md`, and `AGENTS.md` §8.

---

## 2. Verification Summary

- **Standalone Service Suites (Host & Exported Copies):**
  - `paymesh-edge` (`npm test` + `tsc --noEmit`): **6/6 passed** (`0` TS errors)
  - `paymesh-ledger` (`npm test` + `tsc --noEmit`): **6/6 passed** (`0` TS errors)
  - `paymesh-partner-hub` (`python3 -m unittest discover -s tests -p 'test_*.py'`): **6/6 passed**
- **Export Script E2E (`GITHUB_OWNER=antflow-audit ./scripts/export-paymesh-repos.sh /tmp/paymesh-verify`):** Exported 3 clean standalone git repos on `main` (`GIT_SAFE_ARGS` + `.env.sandbox` verified in all 3 copies), passed all standalone suites (`6/6`, `6/6`, `6/6`), and rejected workspace/ancestor destinations cleanly.
- **Diagram Geometry Checks:** `self_check.py --offline` → `OK` and `verify_geometry.py` → `0 finding(s)` on both `paymesh-2026-architecture.html` and `paymesh-2026-vuln-map.html`.
- **Full Backend (`cd backend && npm run typecheck && npm test && npm run build`):** **71/71 test files, 494/494 tests passed** (incl. `paymesh2026.test.ts` `4/4`, `fleetGraph.test.ts` `5/5`, `graphProjection.test.ts` `4/4`, `signature.test.ts` `6/6`), `typecheck` & `build` exit `0`.
- **Full Frontend (`cd frontend && npm run typecheck && npm test && npm run build`):** **21/21 test files, 101/101 tests passed**, `typecheck` & `vite build` exit `0`.
- **Playwright Browser E2E (`1440×900`, isolated stack `:4429 / :4449 / :4479`, fresh SQLite DB):** Signed up fresh workspace admin, onboarded all 3 PayMesh 2026 services (`paymesh-edge`, `paymesh-ledger`, `paymesh-partner-hub`) via **Available Catalog**, verified `Repositories & Departments` KPIs (`3` repos, `24` chibi workers, `5` cross-service channels), `L1 Fleet Topology` (`HTTP` + `Kafka` + `MQ` `static_ast` triangle + `consumerGuarded: false` path), `L2 Attack Surface` (`paymesh-partner-hub` retaining `MQ paymesh.partner.webhook` + Slide-Over `Redacted Code Peek`), and `3D Virtual Office` (`All Departments` 2D adaptive grid + GLSL Service Mesh conduits) with **0 post-auth console/page errors** and **0 failed `/api/*` requests**.

---

## 3. Visual Diagrams

| Diagram | Preview |
| :--- | :--- |
| PayMesh 2026 3-Service Architecture (`HTTP` + `Kafka` + `MQ`) | ![PayMesh 2026 Architecture](./01-paymesh-2026-architecture.png) |
| PayMesh 2026 4-Case Vulnerability & Resolution Map | ![PayMesh 2026 Vulnerability Map](./02-paymesh-2026-vuln-map.png) |

---

## 4. Playwright Screenshots (`1440×900`)

| Surface | Capture |
| :--- | :--- |
| 3-Mode Onboarding Modal (`Available Catalog` — 3 PayMesh Services) | ![Onboard Catalog PayMesh Services](./03-onboard-catalog-paymesh-services.png) |
| Populated Repositories & Departments Hub (`TypeScript` + `Python`, `0`-Token Graphify, `3 × 8` Workers) | ![Repositories PayMesh Populated](./04-repositories-paymesh-populated.png) |
| L1 Fleet Topology (`paymesh-edge` ↔ `paymesh-ledger` ↔ `paymesh-partner-hub` via `HTTP`, `Kafka`, `MQ`) | ![Fleet Graph L1 PayMesh Triangle](./05-fleet-graph-l1-paymesh-triangle.png) |
| L2 Intra-Service `Attack Surface` Lens + Slide-Over `Redacted Code Peek` | ![Code Graph L2 Attack Surface](./06-code-graph-l2-attack-surface.png) |
| 3D Cybernetic Campus (`All Departments` 2D Adaptive Grid + GLSL Service Mesh Conduits) | ![3D Campus PayMesh Departments](./07-3d-campus-paymesh-departments.png) |
