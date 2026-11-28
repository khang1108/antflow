# PR: Dual-Radar Autonomous Watchdog (`feat/auto-threat-watchdog` → `develop`)

## Summary

- **Database (`0003_watchdog_intel.sql` + `schema.ts`):** Added `watchdog_configs`, `threat_bulletins`, and `threat_hunt_runs` (strictly `orgId`-isolated; post-squash `0003` migration after `0002_target_cicd_config.sql`).
- **Dual-Radar Watchdog Engine (`backend/src/intel/`, Zero-Leakage `v7.0`-aligned):**
  - **Track 1 (OSV Lockfile):** Continues exact lockfile matching against `api.osv.dev` with `advisoryId` + `aliases` deduplication.
  - **Track 2 (Threat Pattern & Emerging Research):** Distills CVE/research bulletins into fixture-agnostic `AttackPatternCard`s (curated protocol/structural presets for `CVE-2025-29927`, `CVE-2026-25223`, `OWASP-MCP03-2025`, and `RESEARCH-FIRST-SEQUENCE-SYNC`), runs a **Zero-Token Graph Pre-Filter** via `Security Graphify` (with `guardIndicators` & graph `entrypoints`), deduplicates `(orgId, bulletinId, targetId, headCommit)` using real `git rev-parse HEAD` SHAs (`already_open` on manual repeat), and opens grounded `source: 'audit'` incidents.
  - **Background Ticker (`AutoWatchdogJob`):** Polls orgs with `enabled = 1 AND paused = 0` on schedule with per-org `inFlight` isolation.
- **API & Web UI:**
  - Added `/api/v1/security/watchdog/{config,run-now,bulletins}` (`org_admin` guarded).
  - Upgraded `AdvisoryImportPage.tsx` with the **Dual-Radar Autonomous Watchdog Control Center**, **Threat Pattern Intelligence & Hunt Campaigns**, and **2-tab Manual Signal Intake** (preserving manual OSV JSON 100%).
- **Spec & Docs:** Updated `docs/momo_shieldops_spec.md` (Section 13) and `AGENTS.md` (Section 8).

## Verification

- **Backend:** `npm run typecheck`, `npm test` (`64/64` suites, `436/436` tests), `npm run build` — **PASS**.
- **Frontend:** `npm run typecheck`, `npm test` (`21/21` suites, `101/101` tests), `npm run build`, `eslint --max-warnings=0 src/features/watchdog src/shared/api/securityApi.ts` — **PASS (0 errors/warnings)**.
- **Playwright MCP UI:** Verified on `http://127.0.0.1:4173` (`0` console errors).

## Screenshots

![Auto-Watchdog Control Center](./01-auto-watchdog-control-center.png)
![Manual Threat Bulletin & Presets](./02-manual-threat-bulletin-presets.png)
![Manual OSV Intake Preserved](./03-manual-osv-preserved.png)
