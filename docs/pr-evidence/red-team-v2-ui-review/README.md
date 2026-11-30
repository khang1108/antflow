# Red Team v2 — current frontend evidence

Start with [`PR.md`](PR.md). This bundle refreshes both FE deliveries: the primary Campaign workspace and the isolated engineer-review workflows. Earlier eight-image captures in this directory are superseded by the fresh 21-view capture.

## Evidence boundary

- Real application bundle, production Vite preview, installed Chromium, **Playwright MCP over MCP SDK stdio**.
- Every authentication/API response is synthetic and browser-intercepted by `setup.js`. No backend `.env`, real session, API key, production data or real-user PII is read.
- Negative/unreviewed VEX semantics, exact-version decisions, member controls and reset behavior are FE guards only. No real test, attack, authorization, approval, worker execution or deployment is claimed.
- The new preview must issue no integration requests for invariants/missed bugs/VEX/feedback/skill versions and no non-GET API requests.

## Files

- `capture.mjs`: MCP transport/tool discovery, eight Campaign captures, review-workflow delegation, diagnostics and status manifest.
- `setup.js`: browser-only synthetic fixture; preview URL `http://127.0.0.1:4491`.
- `review-workflows.mjs`: new review states plus lifecycle/negative-path assertions, executed through MCP, not a standalone Playwright browser launch.
- `mcp-tools.json`: actual discovered tool schemas.
- `mcp-transcript.json`: chronological MCP calls/results, including capture code and diagnostics.
- `capture-status.json`: source commit, capture time, diagnostics, image index, geometry and image SHA-256 values. A failed capture writes `status: failed` rather than silently retaining success.
- `01`–`21` PNGs: current views; nine panel views are coordinate-only crops of unmodified full-page MCP captures in `full-pages/`. No UI styling/content is altered for the pictures.
- `console-2026-11-30T18-00-50-968Z.log`: final run's disclosed software-WebGL warnings.
- `antflow-vex-SYNTHETIC-PREVIEW-{6,7}.json`: final run's unreviewed/reviewed sample downloads; no real security conclusion.
- `attempts/`: retained metadata for preliminary capture-driver failures; superseded by the passed full capture `b012ade31`.

## Reproduce

Requirements: Node, the project's already-installed frontend dependencies, an installed `@playwright/mcp` CLI, installed MCP SDK ESM files, installed Chromium, and Python 3 with Pillow (for panel crops). The scripts do not auto-install packages or start a backend. The source tree must match HEAD under `frontend/src`.

From the repository root, build and serve the production frontend:

```bash
cd frontend
npm run build
npm run preview -- --host 127.0.0.1 --port 4491 --strictPort
```

In a separate terminal at the repository root, run:

```bash
node docs/pr-evidence/red-team-v2-ui-review/capture.mjs
```

Defaults point to the installed tooling paths used for this run. On a different machine, set `MCP_SDK_ESM` to the SDK's `dist/esm` directory, `PLAYWRIGHT_MCP_CLI` to the installed MCP `cli.js`, and `CHROMIUM_PATH` to the Chromium executable before invoking the script. These are tooling paths, not credentials.

The capture exits nonzero on a failed MCP call, assertion, missing screenshot/crop, browser error, horizontal overflow, unexpected API mutation or new preview integration request. The MCP client/browser closes in `finally`; stop the separately launched preview server afterwards. Rerunning replaces the bundle's generated captures/transcript and records the new HEAD/time in `capture-status.json`.

The published evidence follows source commit `43d13bb34a66cb26c54e322e23fc0a3235c254f5`; the PR description links to the subsequent immutable evidence commit. The snapshot backend contract reference is local `e7bcd65`, not a live integration claim. Historical evidence in `../live-campaign-workspace/` remains unchanged.
