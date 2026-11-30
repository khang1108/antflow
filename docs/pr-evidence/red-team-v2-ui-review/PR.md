# Red Team v2 — frontend PR evidence

- **Source commit:** `43d13bb34a66cb26c54e322e23fc0a3235c254f5`
- **Branch / PR:** `feat/live-campaign-workspace` → `develop`, [PR #38](https://github.com/khang1108/digital-workers-studio/pull/38)
- **Viewport:** desktop, 1440 × 900
- **Browser surface:** Vite production preview at `127.0.0.1:4491`
- **Capture:** passed, task `b012ade31`, `2026-11-30T18:01:29.026Z`.

> All authentication, API records, findings, evidence text, decisions, regression outcomes and metrics shown here are synthetic. This is frontend interaction/visual evidence, not live backend authorization, model execution, exploit verification, regression execution, a real approval, or a deployment. All `/api/v1/**` requests are browser-intercepted; non-GET requests are rejected and counted. No real credentials or user PII are used.

## Delivered scope

- Campaigns is a primary navigation destination, separate from Incident remediation and the 3D Office. Search/filter, Summary / Agents / Coverage / Findings & Evidence, activity/Blackboard, explicit unavailable/partial states, and isolated Confirmed / Inconclusive / Clean examples are implemented.
- The read adapter follows the locally available Red Team v2 contract snapshot `e7bcd65`, not a freshly fetched or integrated backend. Recorded agent notes and ownership are distinct from an unavailable live spawn tree, runtime worker attribution, per-control execution results and authoritative costs. The inherited Swarm/replay workspace remains separately opt-in.
- Repository detail offers Overview, Code Graph, Campaigns, Invariants, Missed Bugs and Configuration. Registered targets retain explicit not-connected states for the new review operations; samples are not silently substituted.
- The opt-in review workspace covers invariant declaration/edit/delete, simulated failure/retry/frozen explanation/version-bound review; missed-bug validation/reporting; VEX chain/review/local watermarked OpenVEX export; independent finding feedback; exact-version skill reviews with sample-regression guards; and separately labeled computed Overview metrics.
- Review samples live only in scoped session memory keyed by org/principal/session. Exit/reload/auth-scope changes reset them. They never become operational worker/Incident/Campaign records or real capabilities/approvals. UI member restrictions are illustrative, not proof of backend IAM.

## CLI verification

Fresh publication preflight `b324c76a3`, run before publishing the source commit:

```bash
cd frontend
npm run typecheck
npm test
npm run build
npm run lint -- --max-warnings=0
```

- Typecheck: passed.
- Tests: **42/42 files, 245/245 tests passed**.
- Production build: passed, **2,483 modules**.
- Full frontend ESLint: passed, **0 errors / 0 warnings**.
- Staged whitespace check: passed.
- Existing Vite native-config/chunk-size and Node localStorage experimental warnings remain. No backend commands were run because no backend code changed.

## Fresh Playwright MCP verification

Final run `b012ade31` passed all capture/workflow assertions against the production preview:

- **21 native MCP screenshots**, with **0 page/console errors**, **0 API mutations**, **0 new preview integration requests**, and **0px horizontal overflow** in every capture.
- Invariant failure/retry/frozen review/edit invalidation/confirmed delete; missed-bug credential-shaped input rejection and cancellation; VEX classification/download/negative guards; duplicate feedback scope/history; skill failed/passed sample regression, exact-version approval/rejection/filtering; Overview denominator; exit/reset/re-entry; member read-only controls; registered-target not-connected state; and retained recorded demo.
- **Six software-WebGL warnings**: unavailable `KHR_parallel_shader_compile` and ReadPixels GPU-stall messages. These are disclosed warnings, not browser errors or a hardware/performance verification claim.
- All 21 image hashes/native screenshot calls were checked. Nine crops were compared pixel-for-pixel with their retained full-page originals. Contact sheet plus full-resolution invariant/VEX/recorded-workspace images were visually reviewed.
- Actual downloaded synthetic JSON: [unreviewed](antflow-vex-SYNTHETIC-PREVIEW-6.json) and [reviewed](antflow-vex-SYNTHETIC-PREVIEW-7.json). The first statement moves from `under_investigation` to sample `not_affected` / `component_not_present` only after review; both exports are watermarked synthetic.
- No application source changed after commit `43d13bb`; final source/whitespace checks passed. MCP/browser closed automatically; the temporary preview server was stopped intentionally.

The runner discovers MCP tool schemas, invokes `browser_run_code_unsafe` and native `browser_take_screenshot`, and records every invocation in [`mcp-transcript.json`](mcp-transcript.json). Full diagnostics and geometry/hashes are in [`capture-status.json`](capture-status.json).

### Capture-driver corrections

Preliminary runs stopped without claiming success on smooth-scroll capture geometry and the sidebar's pointer/focus state. The driver now uses instant scrolling, the visible icon point, and transfers focus/pointer to repository search before waiting for the intentionally collapsed rail and clicking the underlying card. Normal Playwright actionability checks remain enabled (no force click). The full set is rerun after these corrections; no application source changed. Failure metadata for `b20d89744`, `ba00559c3`, `b967e84d8` and `b2d07770b` is retained under [`attempts/`](attempts/).

## Screenshot index

| # | Screen / state | Image |
| --- | --- | --- |
| 01 | Campaign list and primary navigation | [Screenshot](01-campaigns-list.png) |
| 02 | Investigation summary and persistent activity | [Screenshot](02-campaign-summary.png) |
| 03 | Recorded agents, ownership and missing runtime detail | [Screenshot](03-campaign-agents.png) |
| 04 | Expanded coverage cells and supplied evidence | [Screenshot](04-campaign-coverage.png) |
| 05 | Candidate evidence without fabricated control passes | [Screenshot](05-campaign-evidence.png) |
| 06 | Inconclusive example with blocked coverage | [Screenshot](06-inconclusive-blocked.png) |
| 07 | Clean only within the sample tested scope | [Screenshot](07-clean-within-scope.png) |
| 08 | Built-in synthetic evidence preview | [Screenshot](08-synthetic-preview.png) |
| 09 | Isolated repository detail and six tabs | [Screenshot](09-repository-overview.png) |
| 10 | Frozen sample explanation and version-bound review | [Panel crop](10-invariant-frozen-review.png) |
| 11 | Statement edit invalidates the prior sample review | [Panel crop](11-invariant-version-invalidated.png) |
| 12 | Unverified missed-bug report after validation | [Panel crop](12-missed-bug-report.png) |
| 13 | VEX chain and unreviewed sample statement | [Panel crop](13-vex-unreviewed.png) |
| 14 | Reviewed sample VEX and watermarked local export | [Panel crop](14-vex-reviewed-export.png) |
| 15 | Finding feedback history and scoped duplicate | [Panel crop](15-finding-feedback.png) |
| 16 | Skill version diffs and regression-gated decisions | [Panel crop](16-skill-proposals.png) |
| 17 | Exact-version passed-sample approval and filtering | [Panel crop](17-skill-reviewed.png) |
| 18 | Computed sample metrics and explicit denominator | [Panel crop](18-overview-metrics.png) |
| 19 | Member read-only invariant controls | [Screenshot](19-member-read-only.png) |
| 20 | Registered-target review integration not connected | [Screenshot](20-integration-unavailable.png) |
| 21 | Inherited recorded-workspace demo retained separately | [Screenshot](21-recorded-workspace.png) |

Panel crops are coordinate-only crops of native MCP full-page PNGs. The unmodified originals are retained under [`full-pages/`](full-pages/), and geometry/file hashes are recorded in `capture-status.json`. No screen contents, styles, verdicts, or labels are replaced for the captures.

## Selected views

### Campaign summary
![Campaign summary](02-campaign-summary.png)

### Recorded agents
![Recorded agents](03-campaign-agents.png)

### Coverage and evidence
![Coverage](04-campaign-coverage.png)

### Repository detail
![Repository overview](09-repository-overview.png)

### Invariant explanation and review
![Frozen invariant](10-invariant-frozen-review.png)

### VEX review and export
![VEX](14-vex-reviewed-export.png)

### Skill review
![Skill review](17-skill-reviewed.png)

### Scoped sample metrics
![Overview metrics](18-overview-metrics.png)

## Not verified / remaining integration

- No real backend/auth enforcement, agent/model/provider execution, live Campaign streaming, runtime spawn tree, worker attribution or detailed oracle result integration.
- No actual invariant agent, regression suite, skill activation, persisted VEX/feedback/approvals, production deployment, GitHub publisher/canary or benchmark verification.
- Four-eyes/security_engineer support and playbook editing remain outside the built-backend handoff.
- Existing PR base conflicts are not resolved by this publication. No merge or deployment is performed.
- Earlier evidence under `docs/pr-evidence/live-campaign-workspace/` is historical and predates this redesign; it must not be interpreted as the current Office/Campaign navigation.

See [`README.md`](README.md) for reproduction and [`../../plans/red-team-v2-ui-workspace.md`](../../plans/red-team-v2-ui-workspace.md) for the implementation/QA ledger.
