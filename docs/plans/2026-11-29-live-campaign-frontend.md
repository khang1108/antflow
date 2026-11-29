# Live Campaign Frontend — Implementation Plan and Cross-Session Handoff

> **Updated:** 2026-11-29, after Step 1 passed final checks.
> **Current checkpoint:** Step 1 is implemented, verified and **approved for commit/push** by the user's explicit “commit và push đi nhé”. Publish this approved snapshot on the feature branch only; verify the actual commit/upstream refs before resuming. **Step 2 has not started.**
> **Purpose:** A new session must be able to resume from this file without the previous conversation. This is an implementation/handoff plan, not a finalized backend API contract.

## 1. Start here in the next session

1. Read repository `AGENTS.md`, then this entire file and [Step 1 evidence](../pr-evidence/live-campaign-step1/README.md).
2. Inspect `git status --short`, the active branch, recent commits and feature upstream. The user has authorized publication of Step 1; do not confuse preserved unrelated dirty/untracked files with missing feature commits.
3. Stay on `feat/live-campaign-workspace`. **Do not recreate the branch from develop, reset, clean, stash away or discard existing work.**
4. Verify Step 1 publication with git history and the feature remote ref. If it already exists, do not repeat the commit. If publication failed, report/fix that before starting another step. Existing screenshots remain available for reference or requested revisions.
5. The next planned implementation is **Step 2 only**, after successful Step 1 publication and when resuming implementation with the user. Capture Step 2 through Playwright MCP and stop for its own user approval; Step 1 approval does not approve later commits.
6. If backend contracts have appeared in the meantime, read and map them before integration. If not, continue frontend-first with explicit mock/presentation models; do not invent official API schemas or block all UI work waiting for backend.

### Suggested opening message

“Step 1 passed checks and you authorized its commit/push. I will verify its publication on `feat/live-campaign-workspace`, preserve unrelated work, then resume Step 2 only. Step 2 will receive its own Playwright MCP review before any commit/push.”

## 2. User decisions and source of truth

### Explicit user instructions

- Backend work is already underway. **Align FE business behavior to the approved BE spec**, not the other way around.
- The backend developer confirmed that FE should be built first; BE will add missing support and synchronize later.
- Work **one step at a time**.
- **Desktop only (latest user decision):** build and review at `1440×900`. Do not implement or test mobile/tablet layouts, touch adaptations or device-specific breakpoints unless explicitly requested again. This overrides generic responsive guidance from skills and historical notes below. Existing responsive behavior and prior screenshots remain historical evidence, not future acceptance requirements.
- After each step, run checks and use **Playwright MCP** to capture the actual UI for user review.
- **Only when the user says OK to that step:** commit + push, then proceed to the next step. No bulk implementation or blanket approval for subsequent steps.
- Use a new feature branch based on develop. That branch has already been created; do not create another one on resume.
- The handoff request itself did not authorize publication. The subsequent explicit **“commit và push đi nhé” authorizes Step 1 commit/push**; this publication turn does not implement Step 2 or approve later steps.

### Canonical references

- [Approved BE design and diagram — Campaign → Red/Blue → Approval](https://app.eraser.io/workspace/2928cKS7tVQ1CkTToCHH).
- [Synchronized FE spec — Frontend Scope & API Contracts](https://app.eraser.io/workspace/iwImdLFcfhphMwcDJK2v).
- [BE Overview & Context](https://app.eraser.io/workspace/oxPEmQXhjnniAEd5HQ0m) is a supporting reference, not a substitute for the two specs above.
- Repository engineering/security rules: `AGENTS.md`.
- Existing design/system context: `docs/SYSTEM_GUIDE.md`, the current Office implementation, shared UI and `frontend/src/styles/floating-islands.css`.

Both named Eraser documents and the BE freeform diagram were read through Eraser MCP. Only the FE document was changed. Its content was read back and checked; the BE document remained unchanged. Spec synchronization does **not** mean the BE APIs, role mappings, Zod schemas or telemetry already exist. If online documents change, compare their revisions with this handoff and preserve the user's latest decisions.

### Important reconciliation already made

- **Q5 changed:** the old “Live Campaign is read-only for everyone” rule was inconsistent with BE. Viewer observation remains read-only; authorized `security_engineer` users can eventually send hints and pause/stop agents in LIVE. **Replay is always read-only.** Steering is intentionally not implemented in Step 1.
- One Campaign is a Red discovery run on **one target**, from audit/advisory/runtime. Multiple candidates/findings can appear. Only Arbiter-confirmed findings become Incidents.
- The UI can follow linked Incident/remediation branches, but must not redefine the BE Campaign as an end-to-end lifecycle through PR publication. A completed Campaign can have remediation still pending.
- FE's previous v1/v2 engine feature-flag suggestion was removed. BE's rebuild strategy uses its own branch and a benchmark-gated merge; FE must not require two parallel production engines. No merge/push/deploy is authorized by that architectural description.

## 3. Exact repository state at handoff

| Item | State |
| --- | --- |
| Workspace | `/home/huylhn/Data/Workspace/github.com/huylhn1810/digital-workers-studio` |
| Feature branch | `feat/live-campaign-workspace` |
| Branch base | `9f74516b3799ffb91518b0e752098518b9bd994f` |
| Base commit | `9f74516` — Merge pull request #31, workflow campus |
| Last observed `origin/develop` before publication | `9f74516`; this is a local observation, not a claim that the remote cannot advance |
| Remote | `origin` → `git@github.com:khang1108/digital-workers-studio.git` |
| Feature publication | Authorized by user; resolve the approved Step 1 commit and push result from git history/upstream rather than embedding this commit's own SHA |
| Approval | Step 1 **approved for commit/push**; later steps still require separate UI review |
| Steps 2–7 | Not started |
| Backend changes for this feature | None |

### Feature-owned files to preserve/review

| Path | Purpose |
| --- | --- |
| `frontend/src/features/office/VirtualOfficePage.tsx` | Office perspective wrapper, opt-in preview, lazy Campaign/History views; original campus body now internal `OfficeCampus` |
| `frontend/src/features/campaigns/campaignWorkspace.ts` | Presentation models, reducer, cursor projection and dynamic-tab visibility |
| `frontend/src/features/campaigns/campaignDemo.ts` | Three synthetic campaign fixtures |
| `frontend/src/features/campaigns/CampaignWorkspace.tsx` | Swarm graph, communication, Execution/Evidence/Replay, History and shared timeline |
| `frontend/src/features/campaigns/campaigns.css` | Scoped Campaign visual styles |
| `frontend/src/features/campaigns/campaignWorkspace.test.ts` | Ten added unit/SSR tests |
| `docs/plans/2026-11-29-live-campaign-frontend.md` | This plan and handoff |
| `docs/pr-evidence/live-campaign-step1/` | Ten PNGs, evidence README and browser-check JSON |
| `AGENTS.md` | One feature-specific Section 8 checkpoint; **file also contains unrelated pre-existing edits** |

### Unrelated work — do not stage or discard

At handoff these untracked skill directories already existed and were not created as part of this feature:

```text
.agents/skills/banner-design/
.agents/skills/brand/
.agents/skills/design-system/
.agents/skills/design/
.agents/skills/slides/
.agents/skills/ui-styling/
.agents/skills/ui-ux-pro-max/
```

`AGENTS.md` also contains pre-existing changes for publishing the standalone PayMesh repositories and an updated unrelated “Next Immediate Action”. Preserve them. When committing after approval, **do not use `git add .`, `git add -A`, or blindly stage all of AGENTS.md**. Review/stage only the Live Campaign checkpoint hunk; if the combined hunk cannot be safely separated, leave unrelated lines unstaged and explain that explicitly. Do not start the unrelated Azure/Product/Walkthrough backlog just because the older global Next Immediate Action mentions it.

## 4. Locked product, UX and security behavior

### Office shell and navigation

- One dynamic **Live Campaign tab inside 3D Office**, not a new sidebar page.
- One selector for concurrent campaigns; never merge their events, graph state or artifacts.
- Campaign History remains reachable, including completed/no-finding/VEX/failed/cancelled runs.
- Do not auto-switch the user when a real campaign starts. Preserve a completed campaign while they are viewing it; hide its transient tab after they leave if no active campaign remains. History can reopen it.
- Keep the fixed eight worker identities/Chibi. Dynamic sessions belong to workers; never create one Chibi per session or alias worker/session IDs.
- Reuse Floating Capsule Islands, neutral Zinc, existing Plus Jakarta Sans/JetBrains Mono, shared buttons and graph primitives. No new 3D scene inside Live Campaign.

### Four shared-state perspectives

1. **Swarm Network** (default): dynamic session lineage/delegation, responsible worker, task/status, Blackboard observations, evidence-backed communication, completed agents and attempts.
2. **Execution**: context-dependent read-only sandbox/graph/tool/request views, then linked worktree/test/gate artifacts. Static edges are not request traces. Unmapped/unavailable telemetry stays visibly unknown.
3. **Evidence**: candidate details before confirmation; confirmed summary and Incident Command link afterward; independent controls, oracle provenance and measured facts rather than FE verdict calculation.
4. **Replay/History**: persisted/synthetic recorded state at a cursor; selecting another perspective preserves the cursor; Back to Live returns to latest state. Never rerun HTTP, tools, Docker, LLM or mutations.

Focus, Follow Live, communication filters, cross-highlights, attempt groups and timeline branches should share stable identifiers. Manual focus must not be stolen by Follow Live. Communication can resemble chat but cannot invent conversation, inferred observation consumption or private model reasoning.

### Confirmation, VEX and identity

- Exploration instance: state reusable within one Campaign, disposed when it ends. It is never confirmation evidence by itself.
- Confirmation instance: clean reset for each verifier run; Arbiter is deterministic, not another LLM agent.
- Confirmation evidence: `oracle(clean) = false`, `oracle(after exploit) = true`, and `oracle(after each independent control) = false`.
- Oracle priority: reviewed/frozen business invariant → playbook oracle → Red-authored check with at least one independent Arbiter control and lower confidence.
- HTTP 200 is not exploit confirmation. Missing controls, infra failure or exhausted budget are not safe verdicts.
- Advisory canonical outcomes: `not_present`, `present_not_reachable`, `reachable_not_triggerable`, `exploitable`. The first three produce VEX evidence, not an Incident. The last requires Arbiter confirmation. BE shorthand `not_reachable`/`not_triggerable` is not permission to create extra FE enums; map finalized contracts later.
- T1: executable sandbox plus graph. T2: executable sandbox without extractor, using OpenAPI/observed inventory. T3: cannot execute; analysis/hypotheses only, **no confirmed Incident**.

### Engineer/governance boundaries

- `security_engineer` is an approved BE role concept; actual server capabilities/RBAC still need integration. Do not infer all permissions from `org_admin` or a role label.
- LIVE steering: hint/pause/stop only when server allows; hint cannot expand scope/IAM. Do not invent resume. Show pending/ack/error/stale results, not optimistic success. Replay disables all steering, even if the underlying campaign continues.
- Invariant input is natural language; operationalization reuses existing scenario/impact schemas. Freeze only after discriminating valid/violating states, then engineer reviews the explanation before use. Editing requires re-operationalization/review, not a silent mutation of an active oracle.
- Feedback: TP/FP/accepted risk/duplicate with reason; missed-bug reporting can start from a target without an existing Incident. Feedback does not rewrite verifier evidence or bypass gates.
- Playbook/skill versions are proposals/drafts until regression and four-eyes ApprovalRequest/audit complete. No self-approval. Global skill memory and `(orgId, targetId, commitSha)` target notes remain distinct.
- Tuning/activation capability is not PR-approval or merge capability. Canvas links to existing approval surfaces; it does not approve PRs or merge code.
- Preserve tenant isolation, backend IAM, server redaction, Red/Blue separation and held-out isolation. Never send forbidden held-out payloads, secrets or raw private reasoning to the client to make a visualization work.
- No auto-merge, production mutation, real security claim or fabricated GitHub URL.

## 5. Step 1 — What is actually implemented

**Status: source complete and verified; user approved commit/push.** This document is part of the approved publication snapshot; git history and remote refs establish whether publication succeeded.

### Current interactions

- Default Office loads normally; there is no fake active campaign count/tab on startup.
- `Preview campaigns`, or `Campaign History → Explore demo workspace`, explicitly enables synthetic data.
- A single `Live Campaign Demo` tab appears. `Exit demo` clears its local selection/cursor and removes it.
- Selector chooses three samples:
  - `demo-audit`: Sample Account Service, running discovery, five sessions, seven events, one synthetic candidate/confirmation.
  - `demo-vex`: Sample Notification Service, completed advisory with `present_not_reachable`, no Incident.
  - `demo-unavailable`: Sample Document Service, failed sandbox, unverified rather than safe.
- Swarm uses `@xyflow/react` custom session nodes. Clicking a session filters Communication; Clear filter resets it. Graph edges represent delegation, not traced HTTP.
- Execution currently explains exploration vs confirmation. It is **not** yet a graph-scoped HTTP/tool telemetry surface.
- Evidence shows an illustrative clean/exploit/control result only at/after the sample confirmation cursor. Real hashes/Incident/PR refs remain unavailable/not created; held-out payload is not exposed.
- Replay selects an event/range/previous/next and reconstructs visible sessions, communication, candidate and confirmation. A past cursor cannot see future confirmation. Back to Live means latest **demo** snapshot, not a server connection.
- Arrow/Home/End keyboard navigation works for the four perspective tabs.
- Desktop presents graph, communication, Blackboard and timeline together. Earlier device-specific layout work is historical only; no further mobile/tablet implementation or verification is in scope.

### Code and state notes

- `CampaignWorkspaceState` is local `useReducer` state in `VirtualOfficePage`, not persisted and not part of the real workforce/incident stores.
- It stores Office perspective, demo-enabled flag, selected campaign/view, replay cursor and focused session.
- `cursor === null` means latest demo snapshot; sequence positions are **demo array indexes**, not official BE sequence numbers.
- `projectCampaign` derives counts/visibility from the cursor. Do not reuse this as an unvalidated backend DTO parser.
- `DEMO_CAMPAIGNS` has a known three-element tuple type; `DemoCampaign.events` is nonempty. This deliberately satisfies strict indexed access without non-null assertions everywhere. Real loading/empty streams require their own explicit states later.
- The original campus is unmounted while Campaign/History is shown, avoiding hidden WebGL render work; returning remounts it. Camera/inspector/room-local state can reset on remount. Persistent campus focus across views has not been implemented or user-approved.
- Campaign workspace and History lazy-load from the same module. No auth bypass, campaign endpoint, backend migration or server mutation was added.
- A `FitSessionGraph` effect observes ReactFlow dimensions and schedules `fitView` on the next animation frame after layout, with cancellation on cleanup. This fixed node clipping after canvas resize. Keep the desktop canvas-fit regression check when changing graph layout.

### Not implemented yet — do not confuse preview with final scope

- Real campaign list/snapshot/stream/history, reconnection, retention or server cursor semantics.
- A replaceable source adapter and loading/error/stale transport states.
- Start Campaign mutation, backend capability gating or LIVE steering.
- Actual coverage matrix, multiple candidate/finding branches, live budget/progress or incident-remediation links.
- Graph-scoped request/tool activity, L1/L2 sandbox projection, task/observation/artifact cross-highlights or real tracing.
- Follow Live automation, collapse Completed Agents/Attempts, thread navigation or a replay playback clock/new-event counter.
- Worker Chibi sub-session badges and click-through synchronization to a focused Swarm session.
- Operational invariant/RoE, missed-bug/feedback, playbook/skill activation UI or benchmark reports.
- Live backend security/authorization/E2E verification. The sample controls/verdict/VEX are **demo records only**.

## 6. Verification and evidence already available

### Final successful checks after source fixes

```sh
cd frontend
npm run typecheck
npm test
npm run build
npx eslint --config ../configs/eslint.config.mjs src/features/campaigns src/features/office/VirtualOfficePage.tsx --max-warnings=0
# From repository root:
git diff --check
```

Results: **25/25 test files, 125/125 tests**, typecheck pass, build pass (2,435 modules), targeted ESLint zero errors/warnings, whitespace check pass. Ten added tests cover navigation/demo isolation, completed-tab lifecycle, cursor clamping, perspective cursor preservation, no future-session/verdict leakage, derived counts, VEX/no Incident and honest SSR empty/demo rendering.

- Successful background run ID: `bf38db5a1`, exit 0.
- Its log, if still present: `.pi/tasks/01a22784-497e-75b3-bf05-066bce0c6409-1527740/bf38db5a1.output`.
- Earlier run `bf3c38617` failed on strict array indexing. The failure was fixed; it is **not** the final verification result.
- Remaining non-fatal warnings: Vite native-config-loader compatibility and large bundle chunk; Node experimental localStorage. No warning suppression or unrelated cleanup was added.
- Full-repo ESLint was not claimed: only modified feature/Office files were checked, preserving known unrelated `ScrambleText.tsx` baseline issues.
- Backend checks were not run for this frontend-only step. This documentation expansion does not rerun tests or imply a fresh browser run after handoff edits.

### Playwright MCP checks

Actual MCP: `@playwright/mcp@0.0.86`, Chromium build 1255. Local UI `:4480`; MCP `:8932`. Browser context is isolated. Auth/session and surrounding API endpoints are intercepted with synthetic fixtures. There is no real backend running on `:4481` for this review.

Final interaction checks passed:

- 1440×900: all nodes fit and timeline visible without main-page scrolling.
- 768×1024 and 390×844: `0px` horizontal document overflow, graph fits after resize.
- Replay first event: one session and no future confirmation; Back to Live restores five sessions.
- Session feed filtering, keyboard tabs, History, VEX/unverified cases and Exit demo.
- Recorded API mutation requests: `[]`; final interaction page errors: `[]`; console errors: `[]`.
- Existing campus can emit software-WebGL warnings in headless Chromium. These checks do not prove real-device GPU performance or backend authorization correctness.

### Screenshots

All under `docs/pr-evidence/live-campaign-step1/`:

| File | Contents |
| --- | --- |
| `01-swarm-desktop.png` | Main desktop workspace, graph/communication/Blackboard/timeline |
| `02-execution-desktop.png` | Sandbox lifecycle preview |
| `03-evidence-desktop.png` | Synthetic verification evidence |
| `04-replay-earlier-snapshot.png` | Earlier cursor, future verdict hidden |
| `05-history-desktop.png` | Three sample campaign histories |
| `06-vex-completed.png` | Completed advisory/VEX without Incident |
| `07-tablet-768.png` | Tablet layout |
| `08-mobile-390.png` | Mobile top/Swarm view |
| `09-mobile-timeline.png` | Mobile lower workspace/timeline |
| `10-history-not-connected.png` | Honest disconnected History before opt-in |
| `browser-checks.json` | Recorded final browser outcomes |
| `README.md` | Evidence scope, checks, warnings and limitations |

## 7. Run or recreate the UI review

### Frontend preview

From the repo root, start a dedicated dev server if `:4480` is free:

```sh
cd frontend
env PORT=4480 VITE_BACKEND_ORIGIN=http://127.0.0.1:4481 npm run dev -- --port 4480 --strictPort
```

Use a background server tool, not a foreground blocking session. Vite also needs the existing frontend environment configuration (`VITE_API_BASE_URL`, `VITE_API_TIMEOUT_MS`). If missing in a clean environment, explicitly supply safe development values such as `/api/v1` and `10000`. Do not copy production secrets. Without the isolated browser auth/API fixtures or a real authenticated backend, opening this URL may show login/landing rather than the workspace; that is expected.

### Current process observations (not guaranteed in a new session)

At this handoff, `127.0.0.1:4480` was listening under PID `1534915`, and `127.0.0.1:8932` under PID `1536371`. No listener was observed at `:4481`. Reinspect ownership/readiness before reuse; do not kill unrelated processes or assume these PIDs survive. The owned server background IDs were `bb98352c9` and `bf31d1675`, launched with surviveReload enabled; task registries can still reset across sessions.

### If Playwright MCP is not exposed as a native tool

The previous session's MCP discovery exposed Eraser/Atlassian/Colab, not Playwright. It used the **already installed Playwright MCP server via standard MCP HTTP**, not a fallback standalone screenshot runner. First prefer a native Playwright MCP connection if available in the new session.

Previously available local installation:

```text
MCP CLI: /home/huylhn/.npm/_npx/9833c18b2d85bc59/node_modules/@playwright/mcp/cli.js
Chromium: /home/huylhn/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome
```

Verify paths instead of assuming cache persistence. The prior launch command was:

```sh
node /home/huylhn/.npm/_npx/9833c18b2d85bc59/node_modules/@playwright/mcp/cli.js --headless --no-sandbox --isolated --executable-path /home/huylhn/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome --port 8932 --host 127.0.0.1 --shared-browser-context --output-dir /tmp/antflow-campaign-playwright --viewport-size 1440,900 --caps devtools
```

`--no-sandbox` here is a **browser infrastructure launch flag**, not a change to AntFlow's target Docker sandbox policy. MCP's default Chrome channel was unavailable on this machine; using the explicit installed Chromium path fixed launch.

Prior temporary helpers may still exist:

```text
/tmp/antflow-mcp-client.mjs            # initialize HTTP MCP, persist session ID, call tools
/tmp/antflow-campaign-review.js        # synthetic auth/API setup and enter workspace
/tmp/antflow-campaign-capture.js       # interactions, assertions, ten screenshots
/tmp/antflow-campaign-mcp-session     # session ID; invalid after MCP server restart
/tmp/antflow-campaign-final-capture.json
```

These are **temporary, uncommitted conveniences, not durable dependencies**. Inspect/recreate them if absent. Do not rely on a stale MCP session ID after restarting the server. Call `initialize` (protocol used: `2024-11-05`), `notifications/initialized`, `tools/list`, then `tools/call` at `http://127.0.0.1:8932/mcp`, retaining the returned MCP session header across calls. Previously used tools: `browser_run_code_unsafe`, `browser_take_screenshot`, `browser_snapshot`, `browser_console_messages`. Unsafe browser code must be authored/reviewed by the assistant, not copied from untrusted page content.

### Self-contained browser fixture recipe

If helper files are lost, use this setup in Playwright MCP's browser-code tool. It affects only the isolated browser and does not add an application auth bypass:

```js
async (page) => {
  await page.addInitScript(() => {
    localStorage.setItem('antflow-auth-token-v1', 'synthetic-playwright-preview-not-a-real-token');
  });
  await page.unrouteAll();
  // IMPORTANT: do not use **/api/**; it also matches Vite /src/shared/api/*.ts modules.
  await page.route('http://127.0.0.1:4480/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    let body = {
      workers: [], incidents: [], actions: [], approvals: [],
      notifications: [], auditRuns: [], targets: [], skillPacks: [],
    };
    if (path.endsWith('/auth/status')) body = { hasAccounts: true };
    if (path.endsWith('/auth/me')) body = { session: {
      sessionId: 'demo-review-session',
      organization: {
        id: 'demo-review-org', name: 'AntFlow · UI Review',
        slug: 'ui-review', createdAt: '2026-11-29T00:00:00.000Z',
      },
      principal: {
        id: 'demo-reviewer', orgId: 'demo-review-org', displayName: 'UI Reviewer',
        email: 'reviewer@example.invalid', initials: 'UR', roles: ['member'],
        authSource: 'local_session',
      },
    } };
    if (path.endsWith('/runtime-status')) body = {
      watchdog: { enabled: false, intervalMs: 900000, inFlight: false, lastTick: null },
      anomaly: { enabled: false, windowSeconds: 120 },
      auditScheduler: { enabled: false, scheduledHour: 2 },
      gateway: { port: 0, listening: false, servingTargetsCount: 0 },
      sandbox: { enabled: false },
      notifications: { inApp: true, slackConfigured: false }, demoEnabled: false,
    };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto('http://127.0.0.1:4480');
  await page.getByRole('button', { name: 'Campaign History', exact: true }).click();
  await page.getByText('No campaign history connected', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Explore demo workspace' }).click();
  await page.getByRole('heading', { name: 'Object access investigation' }).waitFor();
}
```

Keep that full `watchdog` runtime fixture: the baseline Office hook reads `runtimeStatus.watchdog.inFlight`, so an arbitrary empty object caused an early test-only render crash. Fix mocks, not unrelated production code, for this case. If surrounding API contracts change, update the fixture to match before attributing failures to Campaign UI.

For new captures, set viewport, select the relevant tab, wait for ReactFlow node bounds to fit the canvas after resize, then call the MCP screenshot tool or `page.screenshot` **through the MCP code tool**. Capture desktop at 1440×900 only. Mobile/tablet capture requirements have been removed by the user. Check both document overflow and the inner Office scrolling container; `fullPage` alone does not expose all content of an inner scroll region.

## 8. Remaining implementation steps

**Rule for every step:** implement only that step → typecheck/tests/build/targeted lint → Playwright MCP review images → update plan/checkpoint → wait for user OK → commit/push that step → begin the next. UI can use clearly simulated data while BE catches up. Real integration remains conditional on actual contracts, not invented routes.

### Step 2 — Replaceable Campaign data source and lifecycle

**Not started. Step 1 user approval received; verify its successful commit/push before resuming this step.**

Build:

- Separate demo fixture access from rendering behind the smallest useful source/adapter boundary. Keep presentation state distinct from transport data; avoid a speculative generic event framework.
- Add explicit loading, empty, unavailable/error, disconnected/stale and ready states for active/history/detail views. Do not promote a lazy-module loading fallback to a claim of complete data-loading UX.
- Model stable campaign/session/task/observation/candidate/finding/Incident refs without assuming a one-to-one mapping. Keep per-campaign selection/focus/replay isolated.
- Cover dynamic-tab lifecycle with multiple campaigns, completed-while-open, leaving completed/no-active, reopening History and campaign switching. Do not auto-navigate when a new sample run appears.
- Add mock-driven lifecycle transitions and structured source tests so later BE adapters can replace the source without rewriting every perspective.
- Define reconnect/order/dedup/gap/snapshot requirements. Implement only semantics available in the selected source; do not claim real SSE/reconnect against a server that does not exist.
- Allow Back to Live/new-record awareness without triggering execution. Keep live source state independent of a replayed projection.

Likely files: current `features/campaigns/` plus minimal source/view-model files if justified; Office shell integration; tests. Do not create a public sidebar route or mutate the real workforce/Incident stores with fixtures.

Verify: source-state rendering; campaign switch without contamination; completed-tab rules; empty event history; stale/error behavior; no mutation during replay; keyboard/focus behavior; screenshots of ready, empty and failure/stale states. Record any missing BE data in the contract checklist below.

### Step 3 — Coverage, candidates and independent verification

**Not started. Prerequisite: Step 2 approval/commit/push.**

Build:

- Playbook applicability/version/coverage (applicable, run/result, incomplete/unknown) for the six initial playbooks: `api1-bola`, `api5-bfla`, `api3-bopla`, `api6-flow-race`, `api2-broken-auth`, `advisory-verify`.
- Separate tasks, dynamic sessions, candidates and confirmed findings; multiple concurrent candidate/finding branches and retry/Attempts history.
- Inspector and evidence provenance for exploration vs clean confirmation, independent controls, oracle source/hash/confidence when supplied.
- Invariant states showing not frozen/not reviewed/rejected/usable without prematurely inventing BE enums. The operational form/review action belongs to Step 5.
- Expand actual in-scope execution/graph projection and evidence cross-highlights only to the level supported by source data. Never animate fictitious handler/DB traversals.

Verify: exploration alone cannot appear confirmed; missing/failed control is not a pass; candidate and session counts differ honestly; partial coverage is visible; T2/T3 fallbacks; unauthorized/held-out data is absent from client projections; multi-branch focus works. Keep sample verdicts labeled Demo.

### Step 4 — Advisory/VEX and measured impact

**Not started. Prerequisite: Step 3 approval/commit/push.**

Build:

- Four-stage advisory evidence chain and the four canonical outcomes, with evidence/rationale and permitted Signal Sources deep-links.
- No-Incident VEX results, inconclusive/failed/time-budget distinctions and History filtering.
- Impact facts for breadth/depth/quantification, auth requirements and scope; severity is a BE result, not an LLM/FE guess. Missing fields remain unknown; never invent money-at-risk numbers.

Verify: non-exploitable VEX is not generated from infra failure or missing evidence; `exploitable` requires verification; no automatic Incident creation on the client; filters/counts reflect selected campaign/target. Capture VEX, inconclusive and confirmed-impact views.

### Step 5 — Security engineer workspaces

**Not started. Prerequisite: Step 4 approval/commit/push.**

Build the following as capability-aware UI, using explicitly simulated actions until the BE implements the corresponding contracts:

1. LIVE steering side-panel: hint/pause/stop, selected session/task, pending/ack/denied/error/stale/terminal-target behavior, audit ref; no resume or scope expansion. Hide/disable mutations in Replay and require Back to Live first.
2. Incident feedback (TP/FP/accepted risk/duplicate + reason), plus missed-bug reporting by target without a pre-existing Incident. Feedback is separate from verifier verdicts.
3. Target settings: natural-language invariants, generated explanation and discriminating evidence, engineer review before use, re-review after changes; RoE scope/exclusions/rate/intensity and vault refs only.
4. Playbook/skill drafts, diff/history, proposals, regression outcomes, four-eyes activation and self-approval denial. Show proposal source and global-vs-per-target notes separately.

Keep existing approval UI for real PR decisions. If the amount of UI needs smaller review batches, propose the substep boundaries to the user instead of silently bypassing the review gate.

Verify: viewer vs engineer; replay prohibition; server denial never shown as success; hint cannot broaden grants; no self-approval; regression degradation blocks activation; no real secret handling in fixtures; tuning role never gains PR/merge rights. Capture each implemented surface before review.

### Step 6 — Linked Blue/remediation and Office focus

**Not started. Prerequisite: Step 5 approval/commit/push.**

Build:

- Linked Incident branches for `root-cause-analyst → patch-author → regression-writer`, patch/worktree/test artifacts and independent verification outcomes.
- Trust Gate G1–G7, authorized held-out metadata/results, ApprovalRequest and real Draft PR links if supplied. No synthetic URL presented as real.
- Discovery status separate from remediation status, including Campaign completed while Incident awaits approval/retry/rejection.
- Reconcile outstanding cross-view UX: task/finding/session/artifact focus, Completed Agents/Attempts collapse, thread filters, Follow Live focus locking and replay new-event indicators.
- Worker-scoped session badges/click-through in Office using actual owner-worker refs when available, preserving eight physical Chibi. Do not create mock sessions in the real activity store.

Verify: sibling findings progress independently; held-out payload isolation; no PR-approval action on canvas; no auto-merge; Campaign does not remain running solely for downstream work; focus/deep-links respect tenant/target permissions. Capture concurrent branches and approval-pending cases.

### Step 7 — Reports, finalized integration and end-to-end QA

**Not started. Prerequisite: Step 6 approval/commit/push.**

Build:

- Read-only report rendering: B1 discovery; B2 advisory confusion matrix with missed-exploitable separately; B3 false confirmation; B4 verified fix/held-out bypass/functional preservation; B5 before/after tuning with recall preservation.
- Provenance: answer-key/commit SHA, dev/test split, pinned model/budget, at least three runs and Wilson 95% CI, cost/time, naive/v1/v2/ablation and at least two provider conditions as supplied by real reports.
- No report → unavailable. Demo fixtures are not benchmark headline evidence. No unrequested benchmark-execution API.
- Replace provisional adapters with actual BE schemas/endpoints/events when provided; Zod validation at network boundaries, server filtering/redaction, stable refs and transport semantics shared across snapshots/history/artifacts.

Verify: multi-campaign/tenant isolation, simultaneous branches, reconnect/dedup/order gaps, replay without side effects, capability denials, T1/T2/T3, unavailable telemetry, redaction, desktop layout, reduced motion and measured performance. Run real integration only with explicit safe test setup; document which parts remain mocked. Rewrite claims from actual evidence, not demo screenshots.

## 9. Backend integration checklist — requirements, not promises

| Area | Needed for integration | FE-first behavior until provided |
| --- | --- | --- |
| Campaign list/history | Target/source, lifecycle, pagination, active vs terminal, related Incident refs | Mock source + explicit loading/empty/error/stale states |
| Snapshot/session | Stable IDs, ownerWorkerId, parent session, task/status/timing/attempt | Demo lineage, no invented worker/session alias |
| Blackboard/communication | Actual publish/consume/handoff, permitted summaries and artifact refs | Recorded demo messages only; no inferred consumption/reasoning |
| Execution | Sandbox kind/ID/scope/service inventory/revision, tool/request refs, reset provenance, optional trace | Explanatory/unavailable UI; no invented runtime packets |
| Candidates/evidence | Candidate/finding mapping, independent verdict/control results, oracle source/hash, impact | Demo candidates; client does not confirm real findings |
| Coverage | Applicable playbook/version, run/outcome and incomplete reason | Explicit sample coverage, never assume no-finding means complete |
| Event/history transport | Snapshot baseline, ordering/cursor, replay, retention, pagination, reconnect/dedup/gap semantics | Source-local projection; SSE is not yet a finalized guarantee |
| Start/steering | Capability, valid target/session states, payload, ack/error/stale, audit refs | Disabled/unavailable or explicitly simulated, never real optimistic success |
| Invariant/RoE | Version, generated check/explanation, freeze/review provenance, permissions/vault refs | Draft/review mock states; no raw credentials or new fixed probe schema |
| Feedback/missed bug | Permitted target/finding refs, reason/verdict, result/audit | Clearly simulated submission until integrated |
| Playbook/skill governance | Draft/version/proposal/regression data and ApprovalRequest/audit workflow | Simulated review with explicit four-eyes boundaries |
| VEX/impact | Canonical enum mapping and verified facts, inconclusive distinctions | Display samples/unknown values honestly |
| Blue/artifacts | Incident/finding/worktree/test/gate/approval/PR refs and authorized projections | Linked mock descriptions; no fabricated real PR URL |
| Benchmark | Report location/schema/provenance and actual results | Renderer fixtures labeled Demo or unavailable |

Existing draft route examples in Eraser include `/api/v1/security/campaigns`, campaign detail/hint/agent pause/stop, finding feedback, playbook versions/activation and VEX. They are **not a declaration that those routes exist**. Do not double-prefix `/security/security` or lock a new official schema without BE agreement. Existing legacy incident/audit routes are not automatically equivalent to the redesigned Campaign contract.

## 10. Before committing an approved step

1. Confirm explicit user UI acceptance for that step. Merely writing this handoff did not grant it.
2. Inspect branch, status, changed source and all untracked feature files; preserve unrelated edits.
3. Re-run applicable checks after any final source change; recapture affected screenshots after layout/behavior changes.
4. Update this plan, evidence README and the feature's AGENTS checkpoint with honest verified/deferred status.
5. Selectively stage the feature file allowlist from Section 3, plus only the feature-owned AGENTS change. Inspect `git diff --cached` and `git diff --cached --check`.
6. Commit and push **only the feature branch**, never main/develop. First push establishes the feature branch upstream (`git push -u origin feat/live-campaign-workspace`) after approval. Always inspect tracking and use the explicit feature branch; never push to an inherited develop tracking target.
7. Report commit SHA/push result and begin the next step only under the agreed per-step workflow. PR merge/deployment is not part of this authorization.

## 11. New-session prompt to copy

```text
Continue Live Campaign FE using docs/plans/2026-11-29-live-campaign-frontend.md.
Read AGENTS.md and the complete plan first; inspect git status and preserve all WIP.
Stay on feat/live-campaign-workspace (base 9f74516). Step 1 source and screenshots exist;
checks passed (25 files / 125 tests), and I explicitly authorized its commit/push.
Verify the Step 1 commit and feature upstream before proceeding; do not duplicate publication.
Preserve unrelated skills and pre-existing PayMesh AGENTS edits.
The next planned implementation is Step 2 only, with its own review gate.
After each step use Playwright MCP screenshots and stop for my approval again.
FE is authorized to proceed with clearly labeled mocks; BE will add support later.
Desktop only (1440×900); do not add mobile/tablet layouts or test/capture requirements.
Do not change backend/security boundaries, main/develop, production, or invent real evidence.
```
