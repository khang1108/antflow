# PR Evidence — 3×3 Workflow-Stage 3D Company Campus & Live Stage Routing (`feat/3d-workflow-campus` → `develop`)

**Base:** `develop` (`3fb27af`) · **Feature Branch:** `feat/3d-workflow-campus` · **Spec:** `docs/momo_shieldops_spec.md` (`v6.4`, Mục 6.8 & 6.9)

---

## 1. Summary of Changes

- **Fixed `3×3` Workflow-Stage Company Campus (`frontend/src/features/office/simulation/campusLayout.ts`, `scene/buildWorkflowCampusScene.ts`):**
  - Replaced the per-repository Service Pod diorama + translucent `Holo-Relay` clone model with a unified **9-zone `3×3` company campus** on `X ∈ {-28, 0, 28}`, `Z ∈ {-23, 0, 23}` connected by `12` paved walkable bridges (`3.2u` wide, `3.6u` split doorways) and sub-bridge GLSL comet data conduits:
    - **Center `(0, 0)` — `Lounge` (`lounge`):** Idle & standby social hub furnished with L-sofa, coffee table, arcade cabinets, ping-pong table, espresso counter, and vending machine.
    - **`1. Threat Radar Tower` (`radar_tower`, `(-28, -23)`):** Rotating rooftop satellite dish, RF transceiver mast, and signal monitoring consoles (OSV Watchdog, runtime anomalies, intake).
    - **`2. Briefing & Triage Room` (`briefing_room`, `(0, -23)`):** 10-seat U-shaped conference table, vulnerability projection wall, and 3-column Kanban triage board.
    - **`3. Knowledge Graph Lab` (`knowledge_lab`, `(28, -23)`):** Rotating holographic `L1/L2` node-edge sphere cluster and static reachability / `CPG` workstations.
    - **`4. Shield Gateway Post` (`shield_post`, `(-28, 0)`):** Security arch with green/red beacons, `block_signature` traffic filter wall, and staging canary / rollback consoles.
    - **`5. Engineering Coding Bay` (`coding_bay`, `(28, 0)`):** Dual-monitor developer workstations and isolated per-finding Git worktree board.
    - **`6. Docker & Server Station` (`docker_station`, `(-28, 23)`):** Corrugated cyan/indigo sandbox pods, `--network=none` hazard airgap perimeter, build progress beacon column, and blinking 42U server racks.
    - **`7. Red vs Blue Arena` (`duel_arena`, `(0, 23)`):** Split Rose/Emerald battleground with Red Team offensive bastion, Blue Team defensive bastion, north-wall `G1–G7` Scoreboards, and an **Elevated Center Referee Dais (`y = 0.28u`)** with floating Oracle crystal for `Verification Arbiter` and `Security Gatekeeper`.
    - **`8. Approval & Release Hub` (`approval_hub`, `(28, 23)`):** Human sign-off desk, `GitHub Draft PR Gate` arch, and `TT 77/2025/TT-NHNN` compliance cabinet.
- **Modular 3D Primitives & Room Builders (`scene/shared/*`, `scene/rooms/*`):**
  - Extracted reusable GPU disposal (`ResourceTracker`), Titanium-Zinc `[168, 218, 255]` toon materials & `NearestFilter` pixel textures (`paletteAndTextures.ts`), slotted shell builder (`roomShell.ts`), and 15+ shared furniture/fixture primitives (`furniturePrimitives.ts`), plus 9 self-contained room modules under `scene/rooms/`.
- **Single-Physical-Body Walking, Bridge Navigation & Referee Dais Elevation (`floorPlan.ts`, `pathfinding.ts`, `walk/movement.ts`, `characterAdapter.ts`, `agentManager.ts`):**
  - Enforced **1 Digital Worker = 1 physical Chibi** across one unified `OfficeAgentManager` (zero `holo_relay` clones) walking physically across bridges on `createCampusWalkableGrid()` (`160×128`) with bridge-constrained separation and smooth `pos.y` elevation onto the `y = 0.28u` Referee Dais (keeping contact shadows and selection rings planted on the dais surface).
- **Workflow Event Routing, 9-Stage Camera Switcher & Documentation (`incidentActivity.ts`, `useIncidentActivity.ts`, `departmentRoster.ts`, `campusGrid.ts`, `CampusViewport3D.tsx`, `VirtualOfficePage.tsx`, `OfficeRosterPanel.tsx`, `OfficeInspectorPanel.tsx`, `repositories/*`, `docs/momo_shieldops_spec.md`):**
  - Routed SSE incident phases, running `AuditRun` polls, Watchdog `inFlight` state, and `antflow:sandbox-preparing` build events deterministically to the matching `stageRoom` and `preferredAnchorId`.
  - Replaced repository pod selectors with the top-right 9-stage switcher (`Campus (8)`, `Lounge 8`, `1. Radar` .. `8. Approval`) and synced `docs/momo_shieldops_spec.md` (`v6.4`, Mục 6.8 & 6.9).
- **Static Mesh Batching & Single-Pass Render Optimization (`scene/shared/bakeStaticScene.ts`, `buildWorkflowCampusScene.ts`, `CampusViewport3D.tsx`, `characterAdapter.ts`, `agentManager.ts`):**
  - Batches static scene geometry by `(material, shadowBits)` via `mergeGeometries` (`>700` source meshes → `84` merged meshes / `122` total scene meshes, frozen `matrixAutoUpdate = false`), removes all 9 per-room `PointLight`s (`0` `PointLight`s) in favor of studio directional + hemisphere lighting with a `1024×1024` static shadow map (`shadowMap.autoUpdate = false`), disables shadow-map casting on Chibis (`castShadows: false` with grounded contact `shadowDisc`s), defaults to single-pass native MSAA (`dpr <= 1.5`, `compileAsync`) with an optional lazy half-res `FX` bloom toggle (`bloomEnabled` default `false`), caches `canvasRect`, and throttles `pointermove` picking (`>= 28ms`, skipped while dragging).
- **Scaled-Up Room Proportions & Interior Furniture (`roomShell.ts`, `furniturePrimitives.ts`, `scene/rooms/build*.ts`):**
  - Raised wall height (`wallH = 2.95u`) and scaled up workstations (`2.80 × 1.38`), ergonomic chairs (`0.92 × 0.86`), dual monitors (`1.20 × 0.74`), wall screens, 42U server racks, holographic graph table, Lounge furniture, and Arena Referee Dais/bastions so rooms read clearly at both overview and room-focus zoom levels.

---

## 2. Verification Summary

- **Frontend Checks (`cd frontend && npm run typecheck && npm test && npm run build`):**
  - `tsc --noEmit`: **0 errors**
  - `vitest run` (Node/SSR environment): **24/24 test files, 115/115 tests passed** (covering A* walkability from `lounge` to all 8 stage rooms, `stageRoom` event routing across all 9 zones, `computeWorkflowCampusOverviewCamera`, `computeStageRoomFocusTarget`, and `buildWorkflowCampusScene.test.ts` asserting `sourceMeshCount > 700`, `mergedMeshCount <= 95`, `meshCount <= 130`, `pointLightCount === 0`, `update()`, and `dispose()`).
  - `vite build`: **succeeded** (`2,430` modules).
- **Frontend ESLint (`npx eslint --config ../configs/eslint.config.mjs src/features/office src/features/repositories --max-warnings=0`):** **0 errors, 0 warnings**.
- **Diff Hygiene (`git diff --check`):** **clean**.
- **Playwright MCP Real Browser E2E (`1440×900`, isolated backend `:4310` / gateway `:4330` / Vite `:4173` / `/tmp/antflow-3d-campus-e2e.db`, synthetic `AntFlow Security Ops` org):**
  - Verified full 3×3 overview (`01`), `Central Lounge` with all 8 Chibis occupying idle furniture/bar zones (`02`), `7. Arena` with split Rose/Emerald court, Red/Blue bastions, `G1–G7` scoreboards & elevated `y = 0.28u` Referee Dais (`03`), `6. Docker` corrugated pods, hazard airgap perimeter & 42U racks (`04`), `3. Graph Lab` floating holographic cluster (`05`), and expanded `OfficeRosterPanel` + `OfficeInspectorPanel` + shifted `SOC War Room` (`06`).
  - Post-authentication browser console check (`browser_console_messages` `level: "error"`, `all: false`): **0 runtime/WebGL/API console errors** (the only 2 initial entries pre-signup were the expected unauthenticated `401 Unauthorized` `/api/v1/auth/me` probes on `/login`).

---

## 3. Screenshots

| View | Capture |
| :--- | :--- |
| Full `3×3` Workflow-Stage Campus Overview — 9 Fixed Stage Rooms & 12 Bridges (`1440×900`) | ![Campus Overview 3x3 Grid](./01-campus-overview-3x3-grid.png) |
| Central `Lounge` — All 8 Physical Chibis Idling on L-Sofa, Arcade & Espresso Bar (`1440×900`) | ![Central Lounge Hub](./02-central-lounge-hub.png) |
| `7. Arena` (`Red vs Blue Arena`) — Split Court, `G1–G7` Scoreboards & `y = 0.28u` Referee Dais (`1440×900`) | ![Red vs Blue Arena and Referee Dais](./03-duel-arena-referee-dais.png) |
| `6. Docker` (`Docker & Server Station`) — Sandbox Pods, Airgap Trim & 42U Racks (`1440×900`) | ![Docker and Server Station](./04-docker-and-server-station.png) |
| `3. Graph Lab` (`Knowledge Graph Lab`) — Holographic Graph Cluster & Analyst Stations (`1440×900`) | ![Knowledge Graph Lab](./05-knowledge-lab-and-briefing.png) |
| Expanded `OfficeRosterPanel` + `OfficeInspectorPanel` (`Lounge`) + Auto-Shifted `SOC War Room` (`1440×900`) | ![Roster Rail, Inspector, and War Room](./06-roster-rail-inspector-war-room.png) |
