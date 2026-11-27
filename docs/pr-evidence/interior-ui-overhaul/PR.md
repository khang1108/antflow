# PR Evidence — Floating Capsule Islands Console Overhaul, Concept C 8-Agent 3D Campus & 120fps Clip-Path Hover Rails (`feat/interior-ui-overhaul` → `develop`)

**Base:** `develop` (`1ee9813`, incl. PR #25) · **Feature Branch:** `feat/interior-ui-overhaul` · **Spec:** `docs/momo_shieldops_spec.md` (`v6.3+`)

---

## 1. Summary of Changes

- **Floating Capsule Islands Interior Design System (`frontend/src/styles/floating-islands.css`, `frontend/src/shared/ui/` & all 11 interior workspace pages):**
  - Overhauled the entire interior console (`AppShell`, `Overview`, `Fleet Graph`, `Repositories`, `Incidents`, `Incident Command`, `Signal Sources`, `Policies`, `Approvals`, `Response Team`, `Worker Profile`, `3D Office`, `Settings`, `Admin Portal`) into the **Floating Capsule Islands** visual language (Dark Monochrome Zinc `#09090b`/`#111115`/`#16161c` with strict semantic Emerald/Amber/Rose/Sky status discipline, zero decorative gradients).
  - Added reusable primitives (`IslandCard`, `SubCard`, `InsightCard`, `SegmentedMeter`) and wrapped `.af-spatial-canvas` / `.af-island` / `.af-capsule-input` inside CSS `@layer components` so Tailwind v4 padding/spacing utilities (`pl-9`, `h-[34px]`) always take clean precedence over base capsule inputs.
- **Self-Hosted Variable Typography (`frontend/package.json`, `frontend/index.html`, `frontend/src/main.tsx`, `frontend/src/styles/index.css`):**
  - Bundled `@fontsource-variable/plus-jakarta-sans` (UI sans-serif) and `@fontsource-variable/jetbrains-mono` (metrics, IDs, code snippets, `tabular-nums`) locally under strict `font-src 'self' data:;` CSP — zero external font CDN calls.
  - Tuned KPI card & micro-text typography floor (`.af-kpi-label`, `.af-kpi-value`, readable `12px–13px` labels) for immediate multi-panel scannability.
- **Concept C 3D Virtual Office Re-Architecture (`frontend/src/features/office/`):**
  - Aligned the 3D Virtual Office truthfully to AntFlow's **single shared 8-Digital-Worker team per org** via `buildCampusDeploymentPlan`, `activitiesByTarget`, `buildServicePodScene`, and `setHologramMode`: all **8 real Chibis** station at **`Security HQ`** (`desk-a-01..05`, `desk-b-01..03`), actively deploying as field specialists into compact **`Target Service Pods`** (3 stations per repo) during incidents and projecting translucent cyan **`Holo-Relay`** avatars when handling concurrent multi-repo operations — preserving the invariant that an organization has strictly 8 Digital Workers.
  - Updated `CampusViewport3D`, `campusConduits`, `officeGeometry`, and `OfficeViewport3D` to a calibrated Titanium-Zinc Diorama palette under `THREE.NoToneMapping`, lifted `[168, 218, 255]` toon shading steps, and bloom threshold `0.98` so dark structural walls remain distinct without Chibi/floor over-exposure.
  - Updated `Repositories` Hub & Onboarding modals (`RepositoriesPage`, `OnboardRepositoryModal`, `RemoveRepositoryModal`) copy from isolated per-repo 8-worker rooms to **Service Pods** linked to `Security HQ`'s shared 8-specialist team.
- **Hardware-Composited 60–120fps Hover-Expand Rails & WebGL Frame Coordinator (`AppShell.tsx`, `OfficeRosterPanel.tsx`, `uiMotionGate.ts`, `CampusViewport3D.tsx`, `OfficeViewport3D.tsx`):**
  - Replaced dual-tree `scaleX`/crossfade panels and hit-blocking `::after` overlays with **single-capsule GPU `clip-path: inset(... round ...)`** rails (`AppShell`: `68px -> 236px`; unified single-list `OfficeRosterPanel` at `z-20`: `64px -> 296px`) paired with synchronized `translate3d` right-border caps (`220ms cubic-bezier(0.23, 1, 0.32, 1)`), non-blocking `z-index: 0` proximity sensors, fixed `(x, y)` Chibi avatar slots across collapse/expand states, and an unclipped overlay for `NotificationBell`/`UserMenu` popovers.
  - Added `uiMotionGate.ts` (`markUiMotionActive` / `isUiMotionActive`) to pause heavy WebGL `EffectComposer` post-processing passes during the `~240ms` rail transition, cached `ResizeObserver` viewport dimensions out of `requestAnimationFrame`, and memoized projected DOM badge/nameplate transforms (`applyProjectedStyle`).
- **Regression Coverage:** Added `OfficeRosterPanel.test.ts` verifying `uiMotionGate`, single-tree `OfficeRosterPanel` SSR rendering (1 row per agent, interactive search/filters/pin/onboard controls), and CSS `clip-path` + `z-index` + zero-`::after` invariants.

---

## 2. Verification Summary

- **Frontend Checks (`cd frontend && npm run typecheck && npm test && npm run build`):**
  - `tsc --noEmit`: **0 errors**
  - `vitest run` (Node/SSR environment): **23/23 test files, 112/112 tests passed** (including `floatingIslands.test.ts` and `OfficeRosterPanel.test.ts`).
  - `vite build`: **succeeded** (`2,440` modules transformed, bundled `Plus Jakarta Sans Variable` & `JetBrains Mono Variable`).
- **Frontend ESLint (`npx eslint --config ../configs/eslint.config.mjs --max-warnings=0 src/app src/shared src/features/office`):** **0 errors, 0 warnings**.
- **Playwright MCP Real Browser E2E (`1440×900` & `390×844`, isolated `:4425` backend / `:4445` gateway / `:4485` Vite / synthetic `AntFlow Security Ops` org + onboarded `finledger-pay` & `minibank-mobile`):**
  - Verified compact/hover-expanded `AppShell` navigation dock, Concept C `3D Virtual Office` (`Security HQ · 8/8` + `FinLedger Pay` & `MiniBank Mobile` compact Service Pods + `KAFKA` optical conduit), interactive expanded `OfficeRosterPanel` (pinning, Chibi selection flying 3D camera + opening `OfficeInspectorPanel` + sliding `SOC War Room`), clean `.af-capsule-input` icon-input spacing, `Fleet Knowledge Graph`, `Response Team`, and `390×844` mobile layout (`scrollWidth: 390`, `innerWidth: 390`, `overflowPx: 0`).
  - Browser console error check (`browser_console_messages` `level: "error"`): **0 errors** across all 8 views and interactions.

---

## 3. Screenshots

| View | Capture |
| :--- | :--- |
| Overview — Floating Capsule Islands & Compact 68px Dock (`1440×900`) | ![Overview Capsule Islands](./01-overview-capsule-islands.png) |
| AppShell Primary Dock Hover-Expanded 236px via `clip-path` (`1440×900`) | ![AppShell Hover Expanded Dock](./02-appshell-hover-expanded-dock.png) |
| 3D Office — Concept C `Security HQ (8/8)` + 2 Service Pods & Compact Chibi Rail (`1440×900`) | ![3D Office Campus HQ and Service Pods](./03-3d-office-campus-hq-and-service-pods.png) |
| 3D Office — Unified Chibi Rail Expanded + Chibi Selection Inspector + War Room (`1440×900`) | ![3D Office Chibi Rail Expanded and Inspector](./04-3d-office-chibi-rail-expanded-and-inspector.png) |
| Repositories & Service Pods Hub (`1440×900`) | ![Repositories & Service Pods Hub](./05-repositories-service-pods-hub.png) |
| Fleet Knowledge Graph L1 Topology (`1440×900`) | ![Fleet Knowledge Graph Islands](./06-fleet-knowledge-graph-islands.png) |
| Response Team — Shared 8 Specialists (`1440×900`) | ![Response Team 8 Specialists](./07-response-team-8-specialists.png) |
| Mobile Responsive (`390×844`, `0px` Horizontal Overflow) | ![Mobile Responsive 390px](./08-mobile-responsive-390px.png) |
