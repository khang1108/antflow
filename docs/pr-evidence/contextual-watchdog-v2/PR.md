# PR Evidence — Contextual Watchdog v2: System-Impact Prioritization, Multi-Ecosystem Lockfile Graph & Signal Sources Overhaul (`feat/contextual-watchdog-v2` → `develop`)

**Base:** `origin/develop` (`1b40c91`, `v7.0` consolidation) · **Feature Branch:** `feat/contextual-watchdog-v2` · **Spec:** [`docs/momo_shieldops_spec.md`](../../momo_shieldops_spec.md) (Sections 3.2, 6.2, 6.4, 6.6, 6.8, 13)

---

## 1. Summary of Changes

### 1.1 Zero-Leakage Contextual System-Impact Engine & Multi-Ecosystem Lockfiles (`backend/src/intel/`, `02-reachability.step.ts`, `pipelineConfig.ts`)
- **0-Token Zero-Leakage Contextual Scorer ([`contextualRisk.ts`](../../../backend/src/intel/contextualRisk.ts)):** Replaces blind first-10 / raw CVSS ordering with deterministic `assessContextualAdvisoryImpact` (`0..100` `systemImpactScore`) and `scoreStructuralTargetSensitivity`, using strictly universal structural signals (`CPG L2` unguarded entrypoints `+18` vs guarded `+5`, `writesState`/`!txScoped`/`hasAwaitBetweenReadAndWrite` `+12`, `sink`/`ioEffects` `+8`, `APIGraph L1` `trustGaps` `+5`, Gateway traffic `+4`, and CVSS tie-break `0..4`) with zero fixture-specific identifier matching.
  - A `LOW`/`MEDIUM` CVE reaching an unauthenticated stateful sink route scores up to `94+` (`CRITICAL` System Impact), ranking strictly above a `CRITICAL` (CVSS `9.8`) CVE inside a guarded internal helper.
  - `dev_only_dep` and `uncalled_prod_dep` matches yield `shouldOpenIncident = false` during autonomous scans, preventing build/test noise from burning incident/LLM/Docker slots.
- **Multi-Ecosystem Lockfiles & Transitive BFS ([`lockfile.ts`](../../../backend/src/intel/lockfile.ts), [`pipelineConfig.ts`](../../../backend/src/targets/pipelineConfig.ts), [`02-reachability.step.ts`](../../../backend/src/incidents/pipeline/02-reachability.step.ts)):**
  - Added `readLockfileGraph` and bounded cycle-safe `traceDirectImporters` BFS across `npm` (`package-lock.json`, `npm-shrinkwrap.json`, `pnpm-lock.yaml`, `yarn.lock`), `pypi` (`poetry.lock`, `uv.lock`, `Pipfile.lock`, `requirements*.txt`), `maven` (`pom.xml`, `gradle.lockfile`), and `packagist` (`composer.lock`), explicitly preserving `prod` defaults on minimal lockfiles lacking dev flags.
  - Wired transitive lockfile importer fallback into `02-reachability.step.ts` so indirect dependency CVEs resolve their true application entrypoints.
- **Resilient OSV Parsing & Ecosystem Versioning ([`osv.ts`](../../../backend/src/intel/osv.ts), [`exposure.ts`](../../../backend/src/intel/exposure.ts)):** Added numeric/`CVSS_V2`/`CVSS_V4` handling, optional `fallbackSeverity` for unscored newly-published advisories, `extractOsvModifiedAt`, and `normalizeEcosystemVersion` for PEP 440/Maven/Packagist versions (while preserving strict `/non-semver/` fail-closed errors for `git:`/`file:` specs).

### 1.2 Watchdog Orchestration, SQLite Persistence, Radar 2 Elevation & Flow C Recovery
- **Migration [`0004_watchdog_contextual.sql`](../../../backend/src/db/migrations/0004_watchdog_contextual.sql) & [`schema.ts`](../../../backend/src/db/schema.ts):** Added `watchdog_poll_runs` and `watchdog_advisory_assessments` (purely `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS`, preserving `legacyUpgrade.test.ts`).
- **Priority Dispatch Without Silent Truncation ([`osvWatchdog.job.ts`](../../../backend/src/intel/osvWatchdog.job.ts), [`advisories.repository.ts`](../../../backend/src/intel/advisories.repository.ts), [`watchdogConfig.repository.ts`](../../../backend/src/intel/watchdogConfig.repository.ts)):**
  - Evaluates all hits + previously queued items contextually before opening incidents, filters `dev_only_dep`/`uncalled_prod_dep`, dispatches top `maxNewIncidents` sorted by `systemImpactScore DESC`, persists overflow as `queued_by_impact` for automatic draining on later ticks, refreshes modified upstream advisories, and hydrates `lastTick` from `watchdog_poll_runs` across server restarts.
- **Radar 2 Elevation & Flow C Backoff/Re-Triage ([`threatWatchdog.service.ts`](../../../backend/src/intel/threatWatchdog.service.ts), [`threatPatternEngine.ts`](../../../backend/src/intel/threatPatternEngine.ts), [`anomaly.job.ts`](../../../backend/src/monitoring/anomaly.job.ts)):**
  - Elevates `MEDIUM`/`LOW` bulletins matching `HIGH`/`CRITICAL` structural target sensitivity (`scoreStructuralTargetSensitivity`) before applying `maxCampaignsPerTick`.
  - Replaces the 60-minute lockout on transient Flow C AI triage failures with a `120s` in-memory retry backoff (only stamping `lastTriagedAt` on valid verdicts) and exposes `reTriageCluster`.
- **Control Plane Routes ([`targets-intel.routes.ts`](../../../backend/src/api/v1/security/targets-intel.routes.ts), [`watchdog.routes.ts`](../../../backend/src/api/v1/security/watchdog.routes.ts), [`defense-rollouts.routes.ts`](../../../backend/src/api/v1/security/defense-rollouts.routes.ts), [`container.ts`](../../../backend/src/container.ts)):**
  - Added `POST /api/v1/security/advisories/lookup` (`org_admin`, `GHSA` case normalization), target-scoped `POST /watchdog/poll`, `GET /watchdog/history`, `GET /watchdog/coverage`, enriched `GET /advisories` (`maxSystemImpactLevel`, `maxSystemImpactScore`, `assessments`), `POST /monitoring/anomalies/:id/retriage`, `demoEnabled` in `GET /runtime-status`, and non-blocking background OSV scans after `onboard`/`resync`.

### 1.3 Signal Sources Capsule UI & Spec Sync (`frontend/src/features/watchdog/`, `docs/momo_shieldops_spec.md`)
- Built [`WatchdogCoverageStrip.tsx`](../../../frontend/src/features/watchdog/WatchdogCoverageStrip.tsx) (3-stream posture, `prod` vs `dev-only` counts, `queued by impact` pill, lockfile health warnings, per-target `Scan Target`, expandable `Recent OSV Poll Runs`) and [`AdvisoryExplorerPanel.tsx`](../../../frontend/src/features/watchdog/AdvisoryExplorerPanel.tsx) (dual `CVE` vs `System Impact` badges, `All`/`Actionable`/`Queued`/`Uncalled`/`Dev / Build Only` filters, per-target rationale breakdown & `Open Incident →`).
- Upgraded [`AdvisoryImportPage.tsx`](../../../frontend/src/features/watchdog/AdvisoryImportPage.tsx) (1-Click CVE/GHSA lookup, interactive target pills, collapsible raw OSV JSON), [`GatewayMonitorPanel.tsx`](../../../frontend/src/features/watchdog/GatewayMonitorPanel.tsx) (`demoEnabled === true` gate hiding demo canary in non-demo mode, AI triage rationale, `org_admin` `Re-triage`), [`AuditRunPanel.tsx`](../../../frontend/src/features/watchdog/AuditRunPanel.tsx) (`listAudits(10)` history selector), and typed API clients ([`securityApi.ts`](../../../frontend/src/shared/api/securityApi.ts), [`incidentsApi.ts`](../../../frontend/src/shared/api/incidentsApi.ts), [`shieldApi.ts`](../../../frontend/src/shared/api/shieldApi.ts)).
- Synchronized [`docs/momo_shieldops_spec.md`](../../momo_shieldops_spec.md) Sections 3.2.A, 3.2.C, 6.2, 6.4, 6.6, 6.8, and 13.

---

## 2. Geometry-Verified `/diagram-design` Architecture Diagram (`31/31` Total SVGs)

Authoring source [`docs/diagrams/src/v70-contextual-watchdog-v2.html`](../../diagrams/src/v70-contextual-watchdog-v2.html) passed `self_check.py --offline` (`OK`), `verify_geometry.py` (`0` findings), visual inspection via Playwright screenshot, and `--system-fonts` export to [`docs/diagrams/v70-contextual-watchdog-v2.svg`](../../diagrams/v70-contextual-watchdog-v2.svg) (registered in [`docs/diagrams/README.md`](../../diagrams/README.md)).

![Contextual Watchdog v2 Architecture](../../diagrams/v70-contextual-watchdog-v2.svg)

---

## 3. Verification Summary

- **Zero-Leakage & Hygiene:**
  - `git diff origin/develop..HEAD --check`: exit `0`.
  - `rg -i "paymesh|finledger|minibank|wallet|ledger" backend/src/intel/contextualRisk.ts`: `0` matches.
- **Backend (`cd backend && npm run typecheck && npm test && npm run build`):**
  - `tsc --noEmit`: `0` errors.
  - `vitest run`: **82/82 files, 570/570 tests passed** (including `legacyUpgrade.test.ts`, `intel.test.ts`, `contextualRisk.test.ts`, `watchdog.test.ts`, `threatWatchdog.test.ts`, `anomalyHeuristics.test.ts`, `p4-routes.test.ts`).
  - `tsc` build: exit `0`.
- **Frontend (`cd frontend && npm run typecheck && npm test && npm run build`):**
  - `tsc --noEmit`: `0` errors.
  - `vitest run`: **24/24 files, 122/122 tests passed** (including `WatchdogPage.test.ts` and `securityApi.test.ts`).
  - `vite build`: succeeded (`2,401` modules transformed).
  - `eslint --config ../configs/eslint.config.mjs --max-warnings=0 src/features/watchdog src/shared/api/securityApi.ts src/shared/api/incidentsApi.ts src/shared/api/shieldApi.ts`: `0` errors, `0` warnings.
- **Playwright MCP Real Browser E2E (`1440×900`, isolated stack `:4429` backend / `:4449` gateway / `:4479` Vite, `ANTFLOW_DEMO=0`, temp SQLite DB cleaned after run):**
  - Verified live `Scan Target` poll on `paymesh-partner-hub`, expandable `Recent OSV Poll Runs`, live 1-Click CVE Lookup (`GHSA-jf85-cpcp-j695`) with target pill selection (`minibank-mobile`), dual-badge `AdvisoryExplorerPanel` ranking `GHSA-jf85-cpcp-j695` (`System Impact: CRITICAL (97)`) and `GHSA-med2-fast-0002` (`CVE: MEDIUM`, `System Impact: MEDIUM (47)`) above `GHSA-dev1-vit3-0001` (`vitest` `dev_only`, `CVE: CRITICAL`, `System Impact: NONE (9)`), `Dev / Build Only` filter isolation, multi-run `AuditRunPanel` history selector, `ANTFLOW_DEMO=0` hiding the demo canary button, and Flow C AI triage rationale + `Re-triage` control with **`0` console errors** on the AntFlow app (`1` unrelated `404` for `/favicon.ico` on the temporary local static diagram server prior to opening AntFlow).

---

## 4. Playwright MCP Live Screenshots (`1440×900`)

| View / Flow | Capture |
| :--- | :--- |
| Watchdog Coverage Strip (`2/2` targets, `51` prod / `106` dev-only, `Scan Target`, expanded `Recent OSV Poll Runs`) | ![Watchdog Coverage Strip and Poll History](./01-watchdog-coverage-and-poll-history.png) |
| 1-Click CVE / GHSA Lookup (`GHSA-jf85-cpcp-j695`), clickable Target Scope pills & lookup result card | ![1-Click CVE Lookup and Target Pills](./02-1click-cve-lookup-and-target-pills.png) |
| Dual-Perspective `AdvisoryExplorerPanel` (`CRITICAL 97` & `MEDIUM 47` ranked above `CRITICAL` `vitest` `System Impact: NONE (9)`) | ![Dual-Perspective Advisory Explorer](./03-dual-perspective-advisory-explorer.png) |
| `Dev / Build Only` filter tab isolating `vitest@3.2.7` (`System Impact: NONE (9)`, `Tier: Dev-Only Dep`) | ![Dev-Only Filter Breakdown](./04-dev-only-filter-and-audit-selector.png) |
| `GatewayMonitorPanel` (`ANTFLOW_DEMO=0` hides demo canary button, Flow C AI Triage rationale & `Re-triage` action) | ![Gateway Triage Rationale and Re-triage](./05-gateway-triage-rationale-and-retriage.png) |
