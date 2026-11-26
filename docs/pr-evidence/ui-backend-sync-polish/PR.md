# PR Evidence — UI ↔ Backend Sync Polish (#2–#7) (`feat/ui-backend-sync-polish` → `develop`)

**Base:** `develop` (`c424e2c`) · **Feature Branch:** `feat/ui-backend-sync-polish` · **Spec:** `docs/momo_shieldops_spec.md` (`v6.3`)

---

## 1. System Operational Workflow (`/diagram-design`)

![AntFlow System Control Plane & Runtime Workflow](../../diagrams/ui-backend-sync-workflow.svg)

Source HTML: [`docs/diagrams/src/ui-backend-sync-workflow.html`](../../diagrams/src/ui-backend-sync-workflow.html) · Verified with `self_check.py --offline` (`OK`) and `verify_geometry.py` (`0 findings`).

---

## 2. Summary of Changes (#2–#7)

- **#2 — Overview Telemetry Dashboard & Approvals Sync:**
  - Extended `GET /api/v1/security/telemetry/dashboard` (`backend/src/monitoring/telemetry.{schemas,service,test}.ts`) with org-scoped `activeDefenses.pendingApprovals` and chronological `kpiSeries` (`m1ContainmentMs`, `m4TrustPassRatePct`, `m7SpendUsd`).
  - Wired `PriorityActionQueue.tsx` and the `AppShell.tsx` sidebar `Approvals` badge to real backend pending approvals (`Draft PR` + `Containment`); replaced mixed-unit fake sparklines in `HeroKpiStrip.tsx`; aligned Trust Gate `G1–G7` labels in `WorkforceCostPanel.tsx` to `trustGate.ts`; populated `TrustBenchPanel.tsx` targets dynamically from `dashboard.targets`.
- **#3 — Targets `GET`/`POST` Contract & `NewSecurityAuditModal`:**
  - Flattened `language` and `defaultSkillPacks` consistently on `GET /api/v1/security/targets` (`backend/src/api/v1/security/targets-intel.routes.ts` + new `targets-intel.routes.test.ts`) and exposed safe on-disk `availableManifests` discovery from `fixturesRoot` (preserving the security invariant that sandbox commands come strictly from on-disk `antflow.target.json`, never HTTP bodies).
  - Updated `NewSecurityAuditModal.tsx` *Register Product Target* tab around vetted on-disk manifests + optional `githubRepo` override.
- **#4 — Settings Workspace Profile Persistence (`PATCH /api/v1/auth/me`):**
  - Added `PATCH /api/v1/auth/me` (`backend/src/auth/auth.{schemas,repository,service,test}.ts`, `backend/src/api/v1/auth.routes.ts`) enforcing `org_admin` RBAC for organization renames (`403` for non-admin), allowing any authenticated user to update `displayName`, and recording `auth.profile.updated` in `audit_events`.
  - Wired `authApi.ts`, `authClient.ts`, `useWorkforceStore.ts`, and `SettingsPage.tsx` to persist profile changes to SQLite.
- **#5 — Worker Profile Real JD & Operational Metrics:**
  - Computed org-scoped per-worker operational telemetry (`runsCount`, `inputTokens`, `outputTokens`, `estimatedUsd`, `sandboxRuns`, `sandboxMs`, `iamDeniedCount`, `lastActiveAt`, deduplicating Recon runs billed on incidents) in `backend/src/workers/workers.service.ts` (+ `workers.service.test.ts`).
  - Wired `WorkerProfilePage.tsx` to display `backendDetail.activeJd` and real operational metrics (replacing empty local JD & hardcoded `0% success`), and aligned `WorkforcePage.tsx` / `WorkerCard.tsx`.
- **#6 — Honest Shield Gateway Runtime Status (`orgId`-Isolated):**
  - Extended `/api/v1/security/runtime-status` `gateway` payload with real `listening` lifecycle state (`server.ts`) and `orgId`-filtered `servingTargetsCount` (`container.ts`, `defense-rollouts.routes.ts`, cross-org test in `p4-routes.test.ts`); replaced hardcoded `"connected"` pill in `AdminPage.tsx`.
- **#7 — Dead Legacy Endpoint & UI Cleanup:**
  - Removed calls to non-existent `/security/health` and `/security/sessions/*` endpoints from `endpoints.ts`, `securityApi.ts`, `VirtualOfficePage.tsx`, and removed dead local legacy sections from `ApprovalsPage.tsx`.

*(Item #1 — Multi-Department `FleetCoordination` persistence/pipeline & per-repo 3D Campus sync — was intentionally left out of scope for a separate PR.)*

---

## 3. Verification Summary

- **Backend:** `cd backend && npm run typecheck && npm test && npm run build` — **61/61 test files, 422/422 tests passed** (`tsc --noEmit` & `tsc` build exit 0).
- **Frontend:** `cd frontend && npm run typecheck && npm test && npm run build` — **17/17 test files, 76/76 tests passed** (`vite build` exit 0).
- **Frontend ESLint:** `npx eslint --max-warnings=0 -c ../configs/eslint.config.mjs` across all 23 modified frontend files — **0 errors, 0 warnings**.
- **Diagram Design Gates:** `self_check.py --offline` (`OK`) + `verify_geometry.py` (`0 findings`) + rendered PNG inspection.
- **Playwright MCP Browser QA (Isolated stack `:4418` API / `:4438` Shield Gateway / `:4478` Vite, isolated SQLite DB):** Verified all 7 flows end-to-end with **0 console errors**, **0 page errors**, **0 failed `/api/*` calls**, and **0 dead legacy calls** (`/security/health`, `/security/sessions/*`).

---

## 4. Playwright MCP Screenshots

| # | Flow Verified | Capture |
| :--- | :--- | :--- |
| 01 | Overview Bento Dashboard — real `kpiSeries` sparklines, `Priority Action Queue` (Draft PR + Containment), sidebar `Approvals 2` badge | ![Overview Telemetry & Approvals](./01-overview-telemetry-approvals.png) |
| 02 | Overview → `Workforce & Trust` — exact `trustGate.ts` `G1–G7` labels, dynamic `Bad Patch Bench` target dropdown (`finledger-pay`), live IAM denial feed | ![Workforce & Trust G1-G7](./02-workforce-trust-g1-g7.png) |
| 03 | Signal Sources → `New Security Audit` → `Register Product Target` — on-disk `antflow.target.json` trust boundary, `availableManifests` cards (`finledger-pay` Registered, `minibank-mobile` selectable), Manifest Preview | ![Register Target Manifest Modal](./03-register-target-manifest-modal.png) |
| 04 | `Settings` → `PATCH /api/v1/auth/me` — updated org name (`MoMo ShieldOps Studio`) & display name (`Linh Tran (SecOps Lead)`) persisted in SQLite across full reload | ![Settings Profile Persisted](./04-settings-profile-persisted.png) |
| 05 | `Response Team` → `Worker Profile` (`Red Team Operator`) — persisted `Job Description · v1` + real `Performance Contract` (`3 runs`, `146,200 tokens`, `$0.7380`, `12 sandbox runs`, `1 IAM denial`) | ![Worker Profile Real JD & Metrics](./05-worker-profile-real-jd-metrics.png) |
| 06 | `Admin Portal` (`/admin`) → `Runtime Subsystems` — honest live Shield Gateway posture (`127.0.0.1:4438 · 0 targets · Connected`) driven by `gateway.listening` & org-scoped route count | ![Admin Honest Gateway Status](./06-admin-honest-gateway-status.png) |
| 07 | `Approvals` — clean real `Containment Requests (1)` + `Security PR Requests (1)` with zero dead local legacy section | ![Approvals Clean](./07-approvals-clean.png) |
