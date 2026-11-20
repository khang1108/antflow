# Development Progress — AntFlow (Digital Workforce Studio)

## Retro 16-bit Pixel Art 3D Virtual Office (`Build` Page Default)

**Status:** Implemented (`Crisp 2×` pixel pipeline + strict Studio state binding; `typecheck`, `lint`, `test`, `build` verified in `frontend/`). Live runtime event streaming (SSE/WebSocket) and Quaternius `.glb` character asset pack import remain pending next milestones.

### Implemented
- **Modern Tech Blue-White 16-bit Pixel Art 3D Scene (`frontend/features/office/`):**
  - `pixelPipeline.ts`: `Three.js` `WebGLRenderer` (`pixelRatio = 1`, `NoToneMapping`, `BasicShadowMap`) with `OrthographicCamera`, `MapControls` (damped pan/zoom/bounded orbit, overview reset, worker focus), `EffectComposer` -> `RenderPixelatedPass(2)` (`Crisp 2×`) -> `OutputPass`, and `.pixelated-canvas` nearest-neighbor upscaling.
  - `officeGeometry.ts`: Single spacious floor (`26×18`) with 3-step `NearestFilter` cel-shading, pixel-tile floor texture, **10 workstations (Pod A/B)**, glass **Meeting Room (10 slots)**, **Collaboration Hub (4 slots)**, **Review/Approval Corner (2 slots)**, **Coffee Corner (3 slots)**, and **Corridor Queue (6 slots)**.
  - `floorPlan.ts` & `pathfinding.ts`: Walkable 0.5u grid, 8-directional A* pathfinding with line-of-sight pruning, `OccupancyManager` (prevents overlaps + overflows cleanly to queue slots), and `computeSeparationForce` crowd avoidance.
  - `characterAdapter.ts` & `agentManager.ts`: `CharacterAdapter` supporting `GLTFLoader` + `SkeletonUtils.clone` + `AnimationMixer` for Quaternius `.glb` drop-ins plus a verified 10-identity articulated 16-bit fallback (`idle`, `walk`, `sit`, `work`, `talk` with 10 FPS stepped retro motion and `reducedMotion` option).
- **Strict Studio Binding & Truthful Task Assignment:**
  - Removed all synthetic/padded mock workers and background demo timers; only real `DigitalWorker`, `Assignment`, and `WorkSession` state from `useWorkforceStore` is rendered (empty office floor when zero workers exist).
  - `OfficeRosterPanel.tsx`, `OfficeInspectorPanel.tsx`, `OfficeActivityDrawer.tsx`, and `VirtualOfficePage.tsx` keep all HTML text, forms, and nameplates crisp at native resolution and provide a single top-right `Flow Graph` switch.
  - Inline **"Giao nhiệm vụ"** creates real Studio backlog assignments (`navigate: false`) with anti-double-submit idempotency keys, returning `Accepted` without faking `working` status until a real runtime session starts.
  - Preserves existing `@xyflow/react` workflow graph (`WorkforceFlowCanvas.tsx`) via the `3D Office | Flow Graph` switch in `WorkforceCanvasPage.tsx`.

### Real vs Pending
- **Real:** Studio worker identity binding, empty state without fake workers, assignment creation from Inspector, A* pathfinding/occupancy, and fixed `Crisp 2×` `PixelRenderPipeline`.
- **Pending:** Quaternius `.glb` character assets and live backend runtime event streaming (SSE/WebSocket).

## Visual Workforce Builder Canvas (`Build` | `Run` UI)

**Status:** Implemented & verified (`typecheck`, `lint`, `test`, `build`, `build:web` in `frontend/`)

### Implemented
- **Topbar `Build` | `Run` Mode Switcher (`frontend/app/AppShell.tsx`):**
  - Default **`Build`** mode renders the full-bleed interactive node canvas (`WorkforceCanvasPage`) with Home shortcut to governance views, `AntFlow Workforce` badge, `Demo` status indicator, `Approvals` counter, `Settings`, and `Ctrl/⌘K` command palette.
  - **`Run`** mode and Home menu retain all 8 governance views (`overview`, `workforce`, `profile`, `sessions`, `assignments`, `approvals`, `deliverables`, `settings`).
- **Interactive `@xyflow/react` Canvas (`frontend/features/canvas/`):**
  - `WorkforceCanvasPage.tsx`: Dotted grid, zoom/fit `Controls`, `MiniMap`, drag-and-drop or click-to-spawn nodes, edge connection (`smoothstep` dashed handoff edges), `Test Flow` dry-run simulation, and `Reset`.
  - `nodes/WorkforceNode.tsx`: Custom node cards for `trigger`, `agent`, `tool`, `condition` (approval gate), and `note`.
  - `SpawnDock.tsx`: Bottom dock to spawn or drag `Agent`, `Tool`, `Trigger`, `Condition`, and `Note` nodes onto the canvas.
  - `NodeInspector.tsx`: Right-side drawer to bind a `DigitalWorker`, edit title/subtitle/`When to call this`, jump to `Worker Profile`, or delete a node.
  - `GettingStartedChecklist.tsx`: Collapsible top-left onboarding checklist synced with graph and session state.
  - `store/useWorkforceStore.ts`: Persists canvas graph state in `localStorage` (`antflow-canvas-v1`) separately from demo seed (`dws-studio-v2`).

## Milestone 0 — Baseline & TypeScript / Electron / React Migration

**Status:** Completed (verified `typecheck`, `lint`, `test`, `build`, `build:web`)

### Implemented
- **Modular project layout:**
  - `electron/main/` (`index.ts`, `window/createMainWindow.ts`, `ipc/registerHandlers.ts`) — Hardened Electron main process (`contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, narrow typed IPC).
  - `electron/preload/index.ts` — Typed `contextBridge` exposing only `desktopBridge.getDiagnostics()`.
  - `packages/domain/` (`entities/`, `state-machines/transitions.ts`) — Strict TypeScript domain entities (`DigitalWorker`, `JobDescriptionVersion`, `Assignment`, `WorkSession`, `ApprovalRequest`, `WorkArtifact`, `Evaluation`, `AuditEvent`, `Organization`, `HumanPrincipal`) and validated state transitions.
  - `packages/contracts/` (`schemas/`, `ipc.ts`) — Zod runtime schemas for IPC and mutation inputs.
  - `frontend/` (`app/`, `features/`, `shared/`, `store/`, `styles/`, `types/`) — React 19 + TypeScript + Tailwind CSS v4 + Zustand UI organized by feature (`overview`, `workforce`, `worker-profile`, `sessions`, `assignments`, `approvals`, `deliverables`, `settings`), with Lucide icons, `Ctrl/Cmd+K` command palette, and explicit `Demo` / `Not connected` states.
- **Tooling & quality gates:** `electron-vite`, `vite` (browser preview on port 4173), `tsc --noEmit`, `eslint`, `vitest`.

### Not yet real (next milestones)
- **Milestone 1:** SQLite persistence (`Drizzle ORM + better-sqlite3`) and control-plane Worker/Assignment CRUD.
- **Milestone 2:** Real Codex `RuntimeAdapter` (streaming, cancellation, recovery).
- **Milestone 3:** Isolated Git worktree execution, diff capture, and review.
- **Milestone 4:** Backend-enforced, single-use, action-hash-bound human approvals.
- **Milestone 5:** GitHub integration and evidence-based KPIs.
