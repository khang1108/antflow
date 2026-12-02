# Issue #34 — Concise Overview

**Branch:** `feat/34-simplify-overview` → `develop`

**Issue:** [#34](https://github.com/khang1108/digital-workers-studio/issues/34)

## Summary of Changes

- **Banner:** removed Gateway, Watchdog, Anomaly and Sandbox subsystem pills; retained the greeting and visual design. Removed unused banner props and their now-unused loading state.
- **KPI strip:** removed visible M1–M8 suffixes without changing backend field names, measured values or sparklines.
- **Traffic chart:** shortened the heading to **Security Traffic** and description to **Requests and attacks over time.** Retained the chart, legend, event markers and time-window selector.
- **Priority queue:** shortened the insight heading to **Defense Status** and its description to a review count or **No pending reviews.** Before telemetry arrives, this insight remains neutral with **Awaiting telemetry.**
- **Controls:** removed the **Live · 5s** badge; retained 5-second polling, Refresh/Retry, target filtering and view tabs.
- **Regression coverage:** eight new rendered tests reproduced the previous presentation before the fix and passed afterward, including singular/plural review summaries and the pre-telemetry insight state.

## CLI Verification

- `cd frontend && npm run typecheck` — passed.
- `cd frontend && npm test` — **24 files / 123 tests passed**.
- `cd frontend && npm run build` — passed, **2,430 modules**.
- Targeted ESLint on all six modified Overview source/test files with `--max-warnings=0` — passed.
- `git diff --check` — passed.

Existing Vite config-loader/chunk-size and Node localStorage warnings remain.

## Playwright MCP Desktop Verification

Verified the production build on `http://127.0.0.1:4484/` with the installed **Playwright MCP 0.0.86** server (MCP SDK stdio client, `browser_run_code_unsafe`), isolated Chromium and synthetic GET responses. Reference viewport: **1440×900**; screenshots capture the full desktop page.

- Removed subsystem pills, M-code KPI suffixes and live badge; concise chart and pending-review text present.
- Manual Refresh, target filter and chart time-window selection issue the expected requests; automatic polling remains active after removing the badge.
- Pending and clear review summaries display correctly.
- A deliberately injected telemetry **HTTP 503** shows **Telemetry feed unavailable**; Retry restores the pending-review view.
- Gateway & Canary → Dashboard tab navigation remains available.
- **0px horizontal overflow**, **0 unexpected page/console errors**, **0 API mutation requests**.
- The deliberate HTTP 503 produces **one expected browser console error**. Software-WebGL extension/performance warnings occur while entering through 3D Office; these are not represented as a clean warning-free browser run.

| View verified | Screenshot |
| :--- | :--- |
| Overview — banner, KPI labels, concise chart and pending review | ![Overview desktop](./01-overview-desktop.png) |
| Target and time-window filters, chart retained | ![Filtered traffic](./02-filtered-traffic.png) |
| Clear review state | ![No pending reviews](./03-clear-review-state.png) |
| Injected telemetry failure and Retry control | ![Telemetry unavailable](./04-telemetry-unavailable.png) |

Machine-readable MCP transcript: [`mcp-results.json`](./mcp-results.json). Reproducible driver: [`capture.mjs`](./capture.mjs).

## Reproducing the Browser Run

1. Build the frontend and start the production preview: `cd frontend && npm run build && npm run preview -- --port 4484 --strictPort`.
2. From the repository root, set `MCP_SDK_ESM_ROOT` to the installed MCP SDK's `dist/esm` directory, `PLAYWRIGHT_MCP_CLI` to the installed `@playwright/mcp/cli.js`, and `PLAYWRIGHT_CHROMIUM` to an installed Chromium executable.
3. Run `node docs/pr-evidence/overview-issue34/capture.mjs`. The script uses the MCP SDK over stdio to invoke the installed Playwright MCP tools, with an isolated in-memory browser profile and synthetic GET responses. No package installation is performed.
4. Review the generated screenshots and `mcp-results.json`. Initial harness setup iterations (MCP tool naming, principals fixture, and a duplicate Overview button selector) are not successful browser evidence; only a completed final run establishes the checks.

## Scope and Limitations

Frontend presentation only. No backend contracts, IAM checks, approval gates, worker behavior or production infrastructure changed. During setup, a default center-click on the collapsed Overview sidebar button was intercepted by the Office roster. This unrelated hit-testing issue is not fixed here; the evidence run enters Overview using keyboard focus + Enter, and does not claim pointer-navigation coverage. Browser fixtures use synthetic telemetry and a dummy local session, not a real authenticated backend. They do not establish security-engine accuracy, real approvals, canary results, PR publication or deployment. Desktop scope: **1440×900** only.

## UI Review

Open **Overview → Dashboard**:

1. Check the hero banner no longer contains subsystem pills.
2. Check the four KPI headings no longer contain internal M-codes.
3. Check the shorter traffic chart heading/description while the legend and time filter remain.
4. Check **Defense Status** at the bottom of **Priority Action Queue**.
5. Confirm the **Live · 5s** badge is absent beside **Refresh**.
