# PR Evidence — Multi-Repo Lifecycle, Auto-Graphify & Adaptive 2D 3D Campus (`feat/repo-lifecycle-onboarding` → `develop`)

**Base:** `develop` (`4d8c241`, incl. PR #15) · **Feature Branch:** `feat/repo-lifecycle-onboarding` · **Spec:** `docs/momo_shieldops_spec.md` (`v6.3`)

---

## 1. Summary of Changes

- **Backend Multi-Repo Onboarding, Sync & Guarded Deboarding:**
  - Added `backend/src/targets/targetOnboarding.service.ts`, `inspectDeboardSafety` / `deboardTarget` in `backend/src/targets/targets.repository.ts`, `FleetGraphService.getCachedTargetStats` (`backend/src/engine/code-graph/fleetGraph.service.ts`), and `FleetCoordinationService` department enrichment (`displayName`, `language`) + `removeDepartmentState` (`backend/src/fleet/fleetCoordination.service.ts`).
  - Added endpoints under `/api/v1/security/targets`: `GET /targets/catalog`, `POST /targets/onboard` (`catalog` | `git_clone` | `manifest_init`, `org_admin`), enhanced `POST /targets/:id/resync` (`pullRemote` for managed Git clones + Graphify rebuild), `GET /targets/:id/deboard-check` (`org_admin`), and `DELETE /targets/:id` (`org_admin`, `409 Conflict` when rollouts/containments/audits/incidents are active, transactional revocation of active `remediation_policies`, `.antflow-managed.json` preservation of built-in `fixtures/targets/`).
  - Preserved PR #15's `availableManifests` discovery on `GET /targets` and shallow-cloned `defaultSkillPacks` so `SecretRedactor.redactObject` never triggers false `[CIRCULAR]` markers.
- **Frontend Repositories Hub & Onboarding / Deboarding Modals (`frontend/src/features/repositories/`):**
  - Added `Repositories` route (`AppRoute`, `NAV_ITEMS`, `App.tsx`) + `RepositoriesPage.tsx` (4-card KPI strip, search filter, source/language badges, Graphify metrics, per-target `auditSchedule`, and **Knowledge Graph** / **3D Room** / **Sync & Re-Graphify** / **Remove** actions).
  - Built 3-mode `OnboardRepositoryModal.tsx` (**Available Catalog**, **Git Repository** with GitHub App quick-pick, **Custom Manifest**) mounted globally in `App.tsx` (`antflow:open-repo-onboarding`), showing an immediate **Onboarding Complete** screen with `0`-token Graphify stats, cross-service links, and 3D department summary (`dept:<targetId>` · `8 Digital Workers`) + quick **Fly to 3D Department** / **Open Knowledge Graph** CTAs.
  - Built portal-centered `RemoveRepositoryModal.tsx` (`createPortal(..., document.body)`) querying `/targets/:id/deboard-check` and requiring typed `targetId` confirmation.
  - Added quick **Repositories** / **+ Add Repo** triggers in `FleetGraphPage.tsx`, `OfficeRosterPanel.tsx`, and `NewSecurityAuditModal.tsx` synced via `antflow:targets-updated`.
- **3D Cybernetic Campus 2D Adaptive Grid (`frontend/src/features/office/`):**
  - Added `frontend/src/features/office/layout/campusGrid.ts` (`computeCampusPlacements` arranging `repo_department` islands in centered rows of up to 3 columns below `Fleet Command`, `computeCampusOverviewCamera` bounding-box zoom, `getDepartmentDisplayLabel`) and wired `CampusViewport3D.tsx` + `VirtualOfficePage.tsx` for `antflow:office-focus-dept` camera fly-to and automatic overview reset on department deletion.
- **Documentation & Spec Sync:**
  - Updated `docs/momo_shieldops_spec.md` (`v6.3`) across Header, §0, §2.2, §6.2, §6.4, §6.8, §6.9.A, and §7/7.1, plus `AGENTS.md` Section 8.

---

## 2. Verification Summary

- **Backend (`cd backend && npm run typecheck && npm test && npm run build`):** **63/63 test files, 430/430 tests passed** (including `targetOnboarding.test.ts`, `targets-lifecycle.routes.test.ts`, and PR #15's `targets-intel.routes.test.ts`; `tsc --noEmit` & `tsc` build exit `0`).
- **Frontend (`cd frontend && npm run typecheck && npm test && npm run build`):** **19/19 test files, 87/87 tests passed** (including `repositories.test.ts` and `campusGrid.test.ts`; `vite build` exit `0`, `2,426` modules).
- **Frontend ESLint (`src/features/repositories`, `src/features/office`, `src/features/fleet`, `src/features/watchdog`, `src/app`, `src/store`, `src/shared/api` — `--max-warnings=0`):** **0 errors, 0 warnings**.
- **Playwright & Playwright MCP Browser E2E (`1440×900`, isolated backend & SQLite DB):** Verified empty state, 3-mode onboarding wizard, immediate `0`-token Graphify + cross-service links + 3D department summary, 4-repo populated hub, `3D Office` focus fly-to + 2D adaptive grid, `Fleet Graph` quick actions, and portal-centered `RemoveRepositoryModal` (`0` post-auth console/page errors).

---

## 3. Screenshots

| View | Capture |
| :--- | :--- |
| Repositories Empty State (`1440×900`) | ![Repositories Empty State](./01-repositories-empty-state.png) |
| 3-Mode Onboarding Wizard (`1440×900`) | ![Onboard Modal 3 Modes](./02-onboard-modal-3-modes.png) |
| Onboarding Complete — Graphify & Cross-Service Links (`1440×900`) | ![Onboard Complete Graphify Summary](./03-onboard-complete-graphify-summary.png) |
| Populated Repositories & Departments Hub (`1440×900`) | ![Repositories Hub Populated](./04-repositories-hub-populated.png) |
| 3D Office Focused Department (`FinLedger Pay`, `1440×900`) | ![3D Campus Focused Department](./05-3d-campus-focused-department.png) |
| 3D Campus 2D Adaptive Grid (`All Departments`, `1440×900`) | ![3D Campus 2D Adaptive Grid](./06-3d-campus-2d-adaptive-grid.png) |
| Fleet Graph Multi-Repo Topology & Quick Actions (`1440×900`) | ![Fleet Graph Multi-Repo](./07-fleet-graph-multi-repo.png) |
| Portal-Centered Remove Repository Safety Modal (`1440×900`) | ![Remove Repository Safety Modal](./08-remove-repository-safety-modal.png) |
