# Issue #35 — Concise Fleet Graph and pipeline copy

## Scope

- Branch: `feat/35-simplify-fleet-graph-copy`, based on `origin/develop` at `c5505a3`.
- Fleet description: `Service connections, CVE reachability, and response planning.`
- Rename the breadcrumb to `Fleet Topology` and lookup label to `CVE Package Lookup`.
- Remove the pipeline's `Auto-Detect Stack · Polyglot CI/CD` badge and storage/polyglot explanation. The last two screenshots in the issue show the same pipeline section.
- Preserve YAML editing/reset, sandbox environment editing, vault security messaging, graph navigation, rescan and CVE lookup. No backend, API, graph algorithm or authorization changes.

## Automated verification

Four rendered regressions failed against the original copy before implementation.
After final source changes:

```text
cd frontend
npm run typecheck
npm test
npm run build
npx eslint --config ../configs/eslint.config.mjs src/features/fleet/FleetGraphPage.tsx src/features/fleet/FleetGraphPage.test.ts src/features/repositories/OnboardRepositoryModal.tsx src/features/repositories/OnboardRepositoryModal.test.ts --max-warnings=0
git diff --check
```

All passed: **27 test files / 131 tests**, typecheck, production build and targeted ESLint (zero warnings). Existing Vite config-loader/chunk-size and Node localStorage warnings remain.

## Browser review

Playwright MCP **0.0.86**, invoked through MCP SDK stdio and `browser_run_code_unsafe`, against the production preview at `127.0.0.1:4485`, with isolated Chromium and **synthetic authentication and intercepted API fixtures only**; no real backend or credentials. These screenshots supersede the initial direct-Playwright captures.

- Desktop `1440×900` and mobile `390×844`: concise header, breadcrumb, lookup label and pipeline section inspected.
- Fleet rescan verified to request `?refresh=true`; CVE lookup submitted against a mocked dispatch-plan response and cleared.
- Opened Add Repository, edited YAML, restored the starter using Reset template, verified the environment editor remains, and closed the modal.
- No page/console errors and no horizontal document overflow at 390px. Four software-WebGL warnings occur while entering through 3D Office (unsupported parallel shader compilation and ReadPixels GPU stalls); the run is not warning-free.
- The only POST was the intercepted CVE dispatch-plan query; no real repository onboarding, sandbox build, secret update or peer dispatch occurred.
- Mobile review covers changed copy and controls, not graph-canvas sizing or a full graph navigation regression.

Artifacts: `01-fleet-desktop.png`, `02-pipeline-desktop.png`, `03-pipeline-mobile.png`, `04-fleet-mobile.png`, `browser-results.json`, `mcp-results.json`, and the console log.

## Reproduce Playwright MCP capture

1. Build and preview: `cd frontend && npm run build && npm run preview -- --port 4485 --strictPort`.
2. From the repo root, set `MCP_SDK_ESM_ROOT` to the installed MCP SDK `dist/esm` directory, `PLAYWRIGHT_MCP_CLI` to the installed `@playwright/mcp/cli.js`, and `PLAYWRIGHT_CHROMIUM` to an installed Chromium executable.
3. Run `node docs/pr-evidence/fleet-issue35/capture.mjs`. No package installation is performed. The script invokes the MCP server over stdio, captures screenshots and records its response in `mcp-results.json`.
4. Inspect the screenshots and MCP result. The browser run enters Fleet Graph using keyboard focus + Enter, so pointer-navigation coverage from Office is not claimed.

## Approval boundary

The user authorized commit, push and a PR into `develop`, with a description following prior PRs and Playwright MCP evidence. No manual issue closure, PR merge or deployment is authorized or performed. Unrelated untracked skills are excluded.
