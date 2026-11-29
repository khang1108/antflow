# Live Campaign — Step 1 UI Review

## Status

Branch: `feat/live-campaign-workspace`, based on `origin/develop` `9f74516`.
The user explicitly authorized Step 1 commit/push (“commit và push đi nhé”). This evidence belongs to that approved snapshot; verify publication using the feature branch's git history/upstream. Step 2 has not started and will require its own UI review before commit/push.

## What changed

- Office perspectives preserve the existing campus; Campaign is lazy-loaded and the campus unmounts while not visible.
- Campaign History is always reachable. Initial state has no fabricated active campaigns; users explicitly opt into Preview campaigns.
- Four perspectives share selection and replay cursor: Swarm Network, Execution, Evidence, Replay.
- Synthetic running, completed/VEX and failed/unverified cases; Blackboard handoff feed, session filter, snapshot-derived counts and Back to Live.
- Canvas automatically refits after resizing. Timeline remains visible on the 1440×900 desktop view.
- Replay never invokes a tool or backend mutation. Missing budget, hashes, traces and Incident/PR references remain unavailable.

## Evidence scope

Captured through **Playwright MCP** `@playwright/mcp@0.0.86` using its `browser_run_code_unsafe` and screenshot tools, with Chromium 1255, on `http://127.0.0.1:4480`. A local MCP HTTP client connected to the installed MCP server; screenshots were not produced by a standalone Playwright test runner.

Authentication, organization and surrounding API lists were intercepted with synthetic review fixtures in an isolated browser context. These are real browser captures of the implementation, **not real backend integration, campaign execution, security findings, VEX or PR evidence**. No production data or real credentials were used. The runtime-status fixture disables background subsystems.

### Final browser interaction checks

- 1440×900: timeline visible without page scroll; all session nodes fit within graph bounds.
- 768×1024 and 390×844: document horizontal overflow `0px`; session graph refits within its canvas.
- Replay at the first event shows one session and no future confirmation; Back to Live restores five sessions.
- Selecting authz-prober filters communication; Clear filter restores the feed.
- Arrow-key perspective navigation works.
- History opens completed VEX and failed/unverified examples without creating an Incident.
- Exit demo removes its tab and restores disconnected/empty History.
- Observed API mutation requests: `[]`.
- Final interaction run: page errors `[]`, console errors `[]`.
- Chromium software-WebGL warnings occur when entering the existing campus; this is not a GPU performance benchmark. An early invalid runtime-status mock and early graph-fit failures were corrected before final captures.

## Screenshots

| File | View |
| --- | --- |
| `01-swarm-desktop.png` | Main Campaign workspace and communication, 1440×900 |
| `02-execution-desktop.png` | Exploration vs confirmation lifecycle preview |
| `03-evidence-desktop.png` | Synthetic independent-verification example |
| `04-replay-earlier-snapshot.png` | Earlier cursor with no future evidence |
| `05-history-desktop.png` | Running/completed/failed demo history |
| `06-vex-completed.png` | Completed VEX example, no Incident |
| `07-tablet-768.png` | Responsive tablet |
| `08-mobile-390.png` | Mobile header and Swarm |
| `09-mobile-timeline.png` | Mobile lower workspace/timeline |
| `10-history-not-connected.png` | Honest initial/disconnected history |

## CLI verification

The first final-check attempt failed on TypeScript `noUncheckedIndexedAccess` for demo array indexing. Fixed with nonempty fixture/event collections and guarded dynamic access. Final post-fix run passed: `npm run typecheck`, `npm test` (25 files / 125 tests), `npm run build` (2,435 modules), and `npx eslint --config ../configs/eslint.config.mjs src/features/campaigns src/features/office/VirtualOfficePage.tsx --max-warnings=0` (no errors/warnings). `git diff --check` passed. Vite emitted config-loader and large-chunk warnings; Node emitted its localStorage experimental warning. These warnings were not suppressed or addressed in this feature. Backend checks are not required for this frontend-only preview and were not run. No backend contracts, authorization decisions or runtime execution were changed.

## Deferred

Real campaign API/transport, loading/error/stale data-source adapter, server capability-gated steering, invariant/skill governance workflows and linked remediation integration are subsequent review-gated steps. The current presentation models deliberately do not claim to be finalized backend contracts.
