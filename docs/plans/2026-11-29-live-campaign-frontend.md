# Live Campaign FE — Detailed Execution Plan and Session Handoff

> **Last reconciled:** 2026-11-30, during the user-requested post-implementation FE verification.
> **LATEST USER OVERRIDE:** comprehensively retest the completed frontend without the missing BE, fix scoped failures automatically, then commit and push `feat/live-campaign-workspace`. This explicitly authorizes publication of the local feature history and QA fixes; older no-push/local-only text below is historical. PR creation, merge, deployment and in-product approvals remain unauthorized/unchanged. See the post-implementation checkpoint for fresh results, not the older S7-06 totals.
> **Historical state at S7-06 closure (superseded by the post-implementation checkpoint below):** Step 1 published at `b72610a`; S2 closed locally at `545b61a`. S3-01 `686571d` and S3-02 `34ed454` are local. S3-09 committed at `017fb1c`. Step 3 closed at `afa9fa4`; folder task `af8ee15` local. S4-01 `d4d057f` committed; Step 4 review `263227a` local; S5-01 `6454e23` local; S5-02 `42b3814` local; S5-03 `1788042` local; S5-04 `fc516d7` local; S5-05 `2d37dd2` local; S5-06 `e5d05db` local; S5-07 `92abf34` local. S6-01 `e4e44d9` local; S6-02 `4fa4d24` local. S6-03 `428e0c6` local; S6-04 `30b1859` local; S6-05 `e38f0e6` local; S6-06 `09d4fb8` local; S6-07 `1e2f39c` local; S6-08 `696a23d` local; S6-09 `e7754ca` local; S7-01 `d9a3691` local; S7-02 `f726def` local; S7-03 `be2179a` local; S7-04 `6f06206` local. All independent FE implementation tasks are locally committed; S7-05 real integration is genuinely BE-blocked. S7-06 final FE-mock QA passed: b40687c2b exit 0 (typecheck, 49 files/249 tests, build, targeted lint), b45599522 exit 0 (desktop workflows), and the final Blackboard visual correction rechecked. See the final checkpoint and local `[S7-06]` commit for scope/limits. Real integration is not verified. All commits remain local. Desktop policy `fe52ab1` remains local; nothing pushed.
> **Latest execution policy:** implement all remaining FE tasks sequentially without UI approval pauses, update this plan and make one local commit per task. S2-close is already committed; do not rebuild it.
> **LATEST TESTING POLICY — explicit user revision:** from S4-02 onward, prioritize implementation of **all** remaining tasks. Do only small, risk-based spot checks when necessary; **do not repeat typecheck/full tests/build/lint/desktop regression after each task**. Run **one comprehensive final verification round at S7-06 after implementation**. Author only useful focused regression tests, not a large per-task testing/evidence ritual. Intermediate tasks are `Implemented — final QA pending`, never falsely marked fully verified. Earlier S2/S3/S4-01 test results remain historical facts; this new policy supersedes all older per-task full-check wording below. Fix and recheck genuine final failures as needed.
> **No PR evidence now:** do not create new `docs/pr-evidence/` artifacts, screenshot bundles or PR write-ups during task execution. Preserve existing evidence unchanged. PR evidence is deferred until the user requests opening/preparing a PR.
> **Remote boundary (updated 2026-11-30):** the user separately requested commit and push after successful post-implementation QA. Publication to `feat/live-campaign-workspace` is now authorized. No PR creation, merge, deployment, main/develop mutation or approval bypass.
> **Execution started:** user supplied the continuous-execution prompt. Preserve all inherited WIP; only this plan receives new progress documentation. Existing AGENTS edits and PR evidence remain unstaged. `S3-02` committed as `34ed454`; `S3-03` committed as `f6c35c3`; `S3-04` committed as `c75b2e0`; `S3-05` committed as `8d04338`; `S3-06` committed as `2d8ce6d`; `S3-07` committed as `e0852df`; `S3-09` committed as `017fb1c`; folder organization was subsequently committed as `af8ee15`. S3-10 committed as `afa9fa4`; S4-01 as `d4d057f`; S4-07 committed as `263227a`; S5-01 committed as `6454e23`; S5-02 committed as `42b3814`; S5-03 committed as `1788042`; S5-04 committed as `fc516d7`; S5-05 committed as `2d37dd2`; S5-06 committed as `e5d05db`; S5-07 committed as `92abf34`; S6-01 committed as `e4e44d9`; S6-02 committed as `4fa4d24`; S6-03 committed as `428e0c6`; S6-04 committed as `30b1859`; S6-05 committed as `e38f0e6`; S6-06 committed as `09d4fb8`; S6-07 committed as `1e2f39c`; S6-08 committed as `696a23d`; S6-09 committed as `e7754ca`; S7-01 `d9a3691`, S7-02 `f726def`, S7-03 `be2179a`, S7-04 `6f06206` implemented locally. S7-05 is contract-blocked; S7-06 is verified within FE-mock scope and closed in the final local task commit; S7-05 remains the only blocked integration work. No publication.

## Navigation and execution order

1. Read Sections 1–5 before editing: authority, repository state, source/projection/command seams and invariants.
2. Follow Section 6: verify and commit existing Step 2 as task `S2-close`, preserving unrelated WIP.
3. Execute task IDs in Sections 7–11 in dependency order. Each implemented task gets a plan update and one local commit; broad verification is deferred to the single final S7-06 round under the latest testing policy; continue directly to the next task, without a UI review pause.
4. Section 12 is the QA ledger. Section 13 supplies desktop browser checks; artifact-writing portions are used only at future PR preparation. Sections 14–16 cover BE readiness, commit/recovery rules and the one-run prompt.
5. If BE is missing, complete the authorized FE simulation/unavailable state and record the specific integration blocker. Do not mark real integration verified or stop all independent FE work.
6. Read the whole file in chunks if tool output is truncated; do not treat the first screen as the complete scope.

## 1. Authority, scope and decisions that must not drift

### User contract

- Backend implementation is underway. FE must reflect the approved BE business model; **do not alter BE to fit a mock UI**.
- FE may proceed before the missing BE contracts exist. Build complete, clearly labeled simulated interactions where needed; BE will add support later. Missing APIs must not block all frontend work, but must remain honestly identified.
- Work on the existing `feat/live-campaign-workspace` branch, originally based on develop. Never mutate main or use develop as the feature implementation branch.
- **Desktop only:** implement and review at `1440×900`. No new mobile/tablet layouts, breakpoints, touch adaptations or device screenshots/tests. Preserve existing responsive code and historical Step 1 captures; do not remove working behavior as cleanup.
- The latest user instruction replaces per-step UI approval pauses: implement all remaining FE task IDs sequentially. After each implemented task, update this plan and create **one local commit**, then continue. The newer testing instruction explicitly defers broad checks to one final S7-06 round; use only necessary small risk-based spot checks during implementation.
- A task means `S2-close`, an individual `S3-xx`/`S4-xx`/`S5-xx`/`S6-xx` ID, or an `S7-xx` ID below—not an arbitrary file edit or the entire remaining feature.
- No new PR evidence during execution. Keep existing captures/scripts intact; browser checks can still run, but record concise results in this plan rather than generating persistent evidence bundles.
- Do not auto-push, open a PR, merge, deploy or bypass in-product approval gates. The removed pauses concern **coding workflow only**, not server IAM, human security decisions or four-eyes activation.
- No production actions, automatic merge, real security finding generation, credentials or backend migrations for this FE-first work.
- No delegation is authorized by this plan. A later executor may delegate only if the user explicitly authorizes it.

### Canonical references

- [BE approved design and diagram — Campaign → Red/Blue → Approval](https://app.eraser.io/workspace/2928cKS7tVQ1CkTToCHH).
- [Synchronized FE scope and draft contracts](https://app.eraser.io/workspace/iwImdLFcfhphMwcDJK2v).
- [BE overview/context](https://app.eraser.io/workspace/oxPEmQXhjnniAEd5HQ0m), supporting context only.
- `AGENTS.md`, `docs/SYSTEM_GUIDE.md`, existing shared UI and Office/Fleet/Incident features.
- [Step 2 evidence and verification](../pr-evidence/live-campaign-step2/README.md), [recorded browser results](../pr-evidence/live-campaign-step2/browser-checks.json), [reproducible desktop review script](../pr-evidence/live-campaign-step2/review-desktop.js).

The previous session read both named Eraser documents and the BE freeform diagram through MCP, synchronized **only FE**, read it back and verified BE remained unchanged. This expansion inspects local code/docs; it does not claim a new remote-spec review. Re-read online revisions when integration starts. API examples and proposed FE field names below are **not finalized BE schemas**.

### Reconciled product decisions

- Q5's original “everyone is read-only” was superseded: viewers observe; authorized security engineers can eventually hint/pause/stop **in LIVE only**. Replay always stays read-only. Step 2's simulator is not this steering UI.
- One Campaign = one Red discovery run on **one target**, from audit/advisory/runtime. Candidates/probes/observations live there. Only an Arbiter-confirmed finding becomes an Incident.
- The UI may show linked downstream branches, but Campaign completion is separate from Incident/remediation/PR completion. Never keep discovery running just because an approval is pending.
- Eight DigitalWorkers remain responsible identities. Dynamic sessions belong to workers; never alias IDs or create extra physical Chibi per session.
- Keep Live Campaign inside 3D Office, not a new primary-sidebar route. Keep the four perspectives and current design; this is not a new IDE, terminal, canvas builder or 3D scene.
- Do not implement two production engines or require a v1/v2 engine feature flag. BE's rebuild/benchmark-gated merge is its own delivery concern, not authorization to merge this FE branch.

## 2. Repository state and preservation rules

### Initial preserved snapshot (historical; current commits are in the task log)

| Item | Value |
| --- | --- |
| Root | `/home/huylhn/Data/Workspace/github.com/huylhn1810/digital-workers-studio` |
| Branch | `feat/live-campaign-workspace` |
| Base | `9f74516b3799ffb91518b0e752098518b9bd994f` |
| Published Step 1 | `b72610a` |
| Current local HEAD | `fe52ab1` — desktop-only documentation policy |
| Local upstream ref | `origin/feat/live-campaign-workspace` at `b72610a` |
| Local ahead/behind at inspection | 1 ahead / 0 behind; no fresh remote fetch claimed |
| Step 2 | Dirty/untracked working-tree implementation; not in a commit |
| BE changes in this feature | None |
| Step 2 last recorded checks | 26 files / 146 tests; typecheck/build/targeted lint passed |
| Current next action | Executor verifies and commits existing Step 2 as `S2-close`, then continues remaining FE task IDs without per-task UI review pauses |

Do not recreate the branch, reset it to develop, clean untracked directories, stash away WIP or overwrite Step 2 with the old Step 1 code. Inspect `git status`, `git diff` and untracked files first. `git diff --stat` alone omits new source/evidence files.

### Initial feature-owned dirty/untracked files (historical paths)

The list below records the inherited Step 2 WIP. Current Campaign paths were reorganized by `CAMP-layout` as shown in Section 3; do not recreate the former flat files.

```text
AGENTS.md                                  # partially feature-owned; inspect individual lines
docs/plans/2026-11-29-live-campaign-frontend.md
frontend/src/features/office/VirtualOfficePage.tsx
frontend/src/features/campaigns/CampaignWorkspace.tsx
frontend/src/features/campaigns/CampaignSourceState.tsx       # new
frontend/src/features/campaigns/campaignSource.ts             # new
frontend/src/features/campaigns/campaignSource.test.ts        # new
frontend/src/features/campaigns/campaignDemo.ts
frontend/src/features/campaigns/campaignWorkspace.ts
frontend/src/features/campaigns/campaignWorkspace.test.ts
frontend/src/features/campaigns/campaigns.css
docs/pr-evidence/live-campaign-step2/                        # new evidence directory
```

Future steps add only the components/tests actually needed; proposed filenames are not a request to scaffold every file now.

### Unrelated work that must remain outside feature commits

- Pre-existing PayMesh publishing checkpoint and unrelated Next Immediate Action edits in `AGENTS.md`.
- Untracked `.agents/skills/{banner-design,brand,design-system,design,slides,ui-styling,ui-ux-pro-max}/`.
- Any additional concurrent edits discovered on resume; this list is a checkpoint, not permission to overwrite new work.

Do not `git add .`/`git add -A` or blindly stage AGENTS.md. Stage only task-owned source/tests, this plan and necessary Campaign checkpoint lines. Existing PR evidence stays untouched and unstaged under the new artifact policy. The desktop policy commit is already in local history; retain it. Do not amend/drop/recreate earlier commits, and do not claim local commits are remote. Push is a separate user action.

## 3. Current implementation: exact seams to extend

### Current folder layout (user-requested `CAMP-layout`)

```text
frontend/src/features/campaigns/
├── model/       # strict display models, reducer, pure projection/focus/execution + model tests
├── data/        # observation-only source, synthetic fixtures/scenario producers + source tests
├── components/  # workspace, inspectors, graphs, disclosures + UI/SSR tests
└── styles/      # campaigns.css
```

No barrel/re-export layer was added. Office imports the model, data source and lazy components directly. Module names in the seam table below resolve within these folders. The model layer has no runtime dependency on components or demo producers; components do not import raw fixture arrays. Historical source/evidence paths remain historical, not duplicate implementations.

### Source and state flow

```text
createDemoCampaignSource()                          local fixture producer
          │ getSnapshot()/subscribe()
          ▼
VirtualOfficePage → useSyncExternalStore            observation-only source snapshot
          │
          ├─ local useReducer                       navigation/focus/replay state
          ├─ CampaignSourceSimulator                explicit local review controls
          └─ lazy CampaignHistory / CampaignWorkspace
                       └─ CampaignDetail → projectCampaign(record, cursor)
```

| File/seam | Current responsibility | Preserve/extend rule |
| --- | --- | --- |
| `campaignSource.ts` | `CampaignSourceStatus`, immutable snapshot, subscriptions, separate `DemoCampaignControls` | Keep reads separate from future commands; no steering added to `getSnapshot`/projection |
| `CampaignSourceSnapshot` | `status` + readonly `campaigns` | No real transport revision/auth/cursor contract is implemented; add only consumed presentation metadata |
| `CampaignSource` | `getSnapshot`, `subscribe` | `useSyncExternalStore` needs cached identity until publish, subscription cleanup and source-instance isolation |
| `createDemoCampaignSource` | Manual enable/reset/state simulation, append/complete/add run | No timers, API, SSE or real reconnect; publish copied arrays, preserve historical records |
| `campaignWorkspace.ts` | Source-neutral models, UI reducer, projection, tab visibility | Extend around existing per-campaign selections rather than parallel state stores |
| `CampaignWorkspaceState.selections` | Saved perspective/cursor, exclusive entity focus, inspector and disclosures by campaign | Preserve all existing scope restoration when adding finding/branch focus |
| `CampaignRecord` | Scoped sessions/events, coverage/tasks/observations/candidates/attempts/verifiers/evidence/execution and relationship refs | Single-candidate legacy removed in S3-03; finding/remediation entities come in Step 6 |
| `CampaignEvent` | ID, display time/actor/title/detail, optional session and many-to-many refs | Fields are display models, not validated network DTOs or real global sequence numbers |
| `projectCampaign` | Cursor-visible investigation collections, nested provenance/results/refs, scoped execution and recorded-confirmation counts | Empty history supported; every future entity must preserve nested temporal visibility |
| `CampaignSourceState.tsx` | Loading/empty/unavailable/stale/disconnected/ready messaging and demo tools | Preserve unknown vs zero; stale data is cached, not live |
| `CampaignWorkspace.tsx` | History, detail, graph, communication, Execution/Evidence/Replay and timeline | Extract consumed components locally as necessary, not a global refactor |
| `VirtualOfficePage.tsx` | Source lifetime, opt-in/exit, Office perspectives | No direct fixture imports, no real worker/Incident-store contamination |

### What Step 2 already does — do not implement again

- Explicit opt-in exposes three initial samples; default is disconnected/empty and does not invent active campaigns.
- Source states: `loading`, `empty`, `unavailable`, `disconnected`, `stale`, `ready`. Loading/empty/load failure expose no detail records; stale/disconnected can retain visibly cached records.
- Missing selected IDs do not fall back to another campaign. Active counts are unavailable when unknown, not a fake zero.
- Source updates do not navigate, alter selected perspective or steal focus. Switching campaign restores its saved perspective/cursor/focus.
- Append leaves replay fixed; “newer records” counts **all records after the cursor**, not only arrivals since replay started.
- Back to Live inspects latest source state; stale/disconnected says Back to latest cached.
- Completion appends an event and marks future `finishedAt`; historical replay remains unchanged. Failed runs cannot be converted to successful completion by the simulator.
- Completed/open → leaving with no other active run hides the transient tab; History reopens it. Adding a sample while in History does not navigate.
- Empty event history has no fabricated slider/event/evidence. Source instances and listeners are isolated.
- Current source has no network duplicate/out-of-order/gap/reconnect behavior and does not pretend to test those.

### Known remaining shortcuts to remove in the relevant step

- Header/candidate evidence now derive projected arrays/counts (S3-02/03); the legacy single-candidate fields are removed. Full independent control table remains S3-06.
- Blackboard now consumes projected publish/consume records and an evidence provenance inspector (S3-04); no fixture-ID or numeric-position render branch.
- Legacy `demo-vex` conditionals were removed with the old single-candidate evidence view; Step 4 still must add explicit advisory assessment/chain data.
- Execution now visualizes supplied sandbox inventory/static topology and recorded/unmapped actions (S3-08). No guessed trace or global Fleet-cache mutation; remediation execution artifacts remain Step 6.
- Oracle rows now consume cursor-projected verifier/check/provenance records (S3-06). All verdicts remain explicitly simulated; no real confirmation/Incident is generated.
- Candidate/observation/task/attempt/verifier entities and scoped cross-focus are now implemented in Step 3. Finding/remediation branches remain Step 6.
- Completed-agent/attempt disclosures are implemented (S3-07). Follow Live, playback timer, richer thread navigation and real Office session badges remain Step 6.
- The campus unmounts while non-campus views are shown, preventing hidden WebGL work; its camera/inspector local state can reset. Do not promise persistent 3D camera state without implementing/testing it.

## 4. Non-negotiable projection and truthfulness rules

### Identity and relationships

- Scope lookup by selected campaign; later backend mapping must also bind org/target. Never resolve an ID against another campaign as a fallback.
- Keep `workerId`, `agentSessionId`, `taskId`, `observationId`, `candidateId`, `findingId`, `incidentId`, `attemptId`, `artifactRef` distinct.
- Support many-to-many references. Shared observation can inform multiple tasks; repeated attempts can belong to one candidate; one worker owns many sessions; each confirmed finding retains its own downstream worktree/approval/PR lifecycle.
- Missing/dangling ref → unavailable relation with its reason, not a fabricated node or successful handoff.
- Do not replace existing persistent worker identity with role/model/session strings.

### Replay safety for every future entity

- `cursor === null` remains latest-source mode; a non-null cursor is inspection of recorded state, not an instruction to rerun anything.
- Current cursor is a **local array position**. Do not pass it to a future BE API as if it were the official cursor. Stable server event ID/sequence and retention semantics require explicit mapping.
- For every fact, know its first visible record and revision. Candidate discovery, controls, confirmation, impact, VEX, patch, gates, approval and PR must not appear before their recorded point.
- Filter nested payloads as well as counters. A past inspector must not expose a later verdict/time/hash/PR via a hidden detail row, tooltip or expandable payload.
- A new source snapshot must not retroactively rewrite old evidence. Use event/visible-from facts or explicitly versioned artifacts; do not build a generic event-sourcing engine.
- Empty history → no valid seek target. If future retained history no longer includes the selected cursor, show history unavailable/outside retention and offer a user-driven return; do not silently jump to a different moment.
- Playback, selection, filters and cross-highlights are local UI actions. No command port, network mutation, tool/LLM/HTTP replay.

### Verification and capability

- Confirmation is BE/Arbiter's decision. FE may check whether display data is complete, but never manufacture a confirmed verdict from a local boolean or HTTP 200.
- Exploration state can persist within Campaign. Confirmation requires clean verifier reset provenance, `clean=false`, `after exploit=true`, and **each** independent control=false.
- Oracle preference: reviewed/frozen invariant → playbook → Red-authored with independent control and lower confidence. Incomplete/failed/not-run is not pass.
- T1 graph+sandbox; T2 executable sandbox without extractor using OpenAPI/traffic; T3 no runnable sandbox → hypothesis/unverified only, never confirmed Incident.
- Canonical advisory outcomes: `not_present`, `present_not_reachable`, `reachable_not_triggerable`, `exploitable`. Infra failure/time budget/inconclusive is not an extra negative VEX verdict.
- Server capability is authoritative for real actions; demo permission scenarios are explicitly simulated. Do not infer all grants from `org_admin`, `security_engineer` or FE button visibility.
- Red/Blue isolation and held-out restrictions apply to **client payloads**, not just collapsed DOM. Do not download forbidden data and merely hide it with CSS.
- Never show raw model reasoning, credentials, forbidden source files, synthetic PR URLs as real, auto-merge or production controls.

## 5. Target architecture and implementation discipline

### Keep these existing boundaries

1. **Read source:** observation-only snapshots. A future authorized BE adapter validates/reconciles before publication here.
2. **Pure view projection:** selected scope + cursor → visible entities/counts/relationships; reusable across all four perspectives and History details.
3. **UI state:** navigation/focus/expanded groups/playback; no command side effects in reducers/selectors.
4. **Command port (Step 5 only):** explicit methods for requested user actions, injected separately from observation source. Simulated and backend implementations must not be confused.
5. **Artifact/deep-link resolution:** only authorized refs and real available destination data. No guessed URLs or raw arbitrary `href` from unvalidated payloads.

### Proposed presentation data, not official network contracts

Add the minimum consumed structures in `campaignWorkspace.ts` or an adjacent `campaignModels.ts` only if that improves readability. Preserve TypeScript strict/no `any`; do not scaffold unused repositories/controllers.

| Entity | Minimum display information to support |
| --- | --- |
| Playbook coverage | Stable ID/version, applicability and evidence/reason, run/terminal result, record visibility, incomplete reason |
| Task | ID, purpose, session refs, observation/candidate refs, state and visibility |
| Observation | ID, publisher, actual consumers, redacted summary, evidence refs, publish/consume record points |
| Candidate | ID/title, class/playbook/task refs, status/history, attempt refs, verifier/evidence refs, optional confirmed finding ref |
| Attempt | ID/parent candidate/session, start/end, kind, bounded summary, failure/retry reason, evidence refs |
| Verifier run | ID, instance kind/reset ref, oracle source/hash/confidence, baseline/exploit/control outcomes, recorded verdict/reason |
| Finding/remediation | Finding/Incident refs, independent lifecycle, sessions/artifacts/gates/approval/PR refs, record visibility |
| Advisory assessment | Advisory/target refs, chain stages with evidence/reasons, canonical result or separate inconclusive/error, VEX ref |
| Impact | Measured fact/value/unit/method/sample size/time/source, or explicitly unavailable; BE severity with rationale |
| Governance proposal | Author/target/version/diff/review/regression refs, request status and allowed actions; no secrets |
| Report | Suite/version/provenance/metrics and denominators, baseline comparisons, evidence availability |

Use semantic UI labels that adapt to actual BE enums later. `unknown`, `not_run`, `incomplete`, `failed` and missing fields must stay distinct. Avoid a large union of speculative events; model only what a real fixture/view/test consumes.

### File and component strategy

**Latest additional user request:** organize the active Campaign feature by folders. Task `CAMP-layout` runs after S3-09 (already under verification when the user asked) and before S3-10. Use `model/`, `data/`, `components/`, `styles/`, with tests beside the corresponding code; update import paths without a barrel layer, unrelated repo restructure or behavior changes.

- Keep existing entry points and shared primitives. Reuse `Button`, alert/status surfaces and existing graph infrastructure rather than adding a new design system/dependency.
- Extract focused consumed components from the large detail file when implementing a surface: e.g. coverage/Blackboard, candidate evidence, advisory/impact, steering, branch timeline. Suggested names below are guidance, not a required new folder tree.
- Tests belong next to pure projection/source/interaction logic; SSR tests cover honest text/states. Use Playwright MCP for actual geometry, focus and interaction behavior.
- No new `AppRoute` for Campaign. Existing Incident Command/Approvals remain canonical real-action destinations.
- Engineer managers may be components under `features/playbooks/`, `features/settings/` and `features/benchmarks/`, opened through contextual buttons/dialogs initially. Do not silently create a new global navigation taxonomy; present its entry placement in that step's UI review before making new sidebar routes.

## 6. Task S2-close — Verify and commit the existing Step 2

**Closed in this execution; not rebuilt.** Fresh checks and desktop interactions passed; see task log. The latest workflow instruction removes its former UI-acceptance pause. This task closes existing WIP with checks and one local commit, then the executor continues to S3-01.

1. Read the Step 2 source/tests and existing README/browser results to understand current behavior; preserve existing evidence files without regenerating or staging them.
2. Inspect current dirty/untracked files and any concurrent edits. Confirm branch `feat/live-campaign-workspace`; preserve unrelated PayMesh/skills.
3. Run final frontend typecheck, tests, build, targeted lint and whitespace checks against current source. Fix only scoped failures; do not rely solely on historical results.
4. Update this plan's status/task log with actual commands/results and remaining backend limitations. No new PR evidence/README/screenshot bundle is required.
5. Selectively stage Step 2 source/tests, this plan and necessary Campaign AGENTS lines; do not stage existing untracked `docs/pr-evidence/live-campaign-step2/` artifacts unless the user later requests PR preparation.
6. Commit once, for example `feat(campaigns): [S2-close] finalize source and lifecycle adapter`. Do not push or create a PR.
7. Verify the local commit and clean task-owned state, record its reference at the next task update, then continue directly to S3-01.

**Recorded historical verification, not a fresh run:** `bbcc598ca`, exit 0: typecheck, **26/26 files / 146/146 tests**, build **2,437 modules**, targeted ESLint 0 errors/warnings and whitespace pass. The latest source must still be checked before committing. Browser history is described in the existing evidence; preserve it without treating it as live BE/security verification.

## 7. Step 3 — Data-driven coverage, multi-candidate evidence and execution context

**FE mock scope complete and verified (S3-01–10); real integration is not claimed.** `S2-close` committed locally at `545b61a`. Execute S3-01 through S3-10 in order; each task includes its applicable tests, plan update and one local commit. Continue without waiting for UI approval.

### 3.1 Objectives and desktop composition

- Replace fixture-specific copy/booleans with cursor-projected entities.
- Preserve header, selector, four view tabs, graph-left/Communication-right and bottom timeline at 1440×900.
- Add a compact coverage summary with an `Inspect coverage` affordance; detailed coverage opens in the existing inspector/right-panel region with a clear return to Communication. Do not add a fifth primary view or a tall KPI-card row.
- Candidate/finding focus is a shared contextual selection, not an extra Campaign or fake agent. Timeline rows can scroll inside their bounded region; keep graph and current phase visible.

### 3.2 Ordered implementation tasks

| ID | Work and files/seams | Completion evidence |
| --- | --- | --- |
| S3-01 | Add coverage/task/observation/candidate/attempt/verifier display entities to model; expand demo source fixtures without UI imports of fixture arrays | Model tests cover multiple refs, missing optional evidence, empty arrays |
| S3-02 | Extend `projectCampaign` (or consumed pure selector) to return visible entity arrays, distinct candidate/confirmed counts and known coverage denominators | Earlier cursor cannot access later nested verdict/control/artifact data |
| S3-03 | Replace single `candidate` header/evidence branches; add candidate list/focus and preserve it in per-campaign `selections` | Two candidates can be investigated independently; counts derive from records |
| S3-04 | Replace `demo-audit` Blackboard conditionals with actual publish/consume entities and provenance inspector | Published-but-unconsumed observation has no invented consumer |
| S3-05 | Add coverage rows for six initial playbooks, versions/applicability reasons and incomplete/unknown results | No-finding run with partial coverage cannot appear fully tested |
| S3-06 | Add deterministic Arbiter evidence inspector with clean/exploit/control table, instance/reset/oracle refs and statuses | Missing/failed control and exploration-only candidate remain visibly unverified |
| S3-07 | Add candidate attempt groups and Completed Agents disclosure; keep lineage stable when collapsed | Retry failure is inspectable; completed sessions remain retrievable |
| S3-08 | Execution consumes sandbox inventory and authorized static graph/action refs; reuse Fleet primitives where suitable | Static vs observed vs unmapped actions are visually distinct |
| S3-09 | Cross-highlight session/task/candidate/observation/evidence from shared focus; handle removed/stale refs explicitly | Perspective switches preserve focus; unrelated branches remain unhighlighted |
| S3-10 | Full regression checks, desktop browser interaction checks and plan status update | No source calls/mutations from projection/replay; no new PR evidence files |

Six initial playbooks: `api1-bola`, `api5-bfla`, `api3-bopla`, `api6-flow-race`, `api2-broken-auth`, `advisory-verify`. Show applicable/run/result individually. If the applicability inventory is unknown, show unknown; no fabricated 100% percentage.

### 3.3 Execution/graph rules

- Project a copy of the authorized L1/L2 graph to the service inventory actually in the sandbox; never mutate the global Fleet graph cache.
- Selected task/candidate filters in-scope graph context; allow user expansion within scope. Do not traverse another target because its graph is cached.
- Static edge: quiet/dashed relation. Observed action: highlighted only with an action record. No full request-through-DB animation without trace evidence.
- Unmapped action gets a readable list/inspector entry, not a guessed path.
- T2 uses supplied OpenAPI/observed endpoint inventory; T3 shows analysis only. Missing graph must not blank all evidence.
- If BE does not yet supply graph/execution records, author explicit sample records or show unavailable. Do not call existing endpoints and relabel unrelated data as this campaign's telemetry.

### 3.4 Required demo cases and tests

- Two candidates: one confirmed by a complete verifier run, one ruled out after control, with different sessions/attempts.
- One observation with two consumers; one observation not consumed; one missing evidence ref.
- Coverage: applicable+passed, applicable+incomplete, not applicable with reason, applicability unknown. A failed campaign must not convert unrun rows to passed.
- Exploration PoC → pending confirmation; clean/reset ref absent; failed baseline; exploit not reproduced; missing control; Red-authored lower-confidence oracle.
- T2 inventory-only and T3 unverified with no confirmed Incident.
- Replay before publication/consumption/discovery/controls/confirmation at each boundary; assert nested data absent, not merely hidden by CSS.
- Cross-campaign duplicate local entity IDs must not mix visible entities. Focused entity disappearing produces an explicit unavailable selection, not arbitrary fallback.
- Verify sibling candidate lifecycle independence and unchanged Step 2 source-state/cursor behavior.

### 3.5 Browser checks and continuous completion

Check overview/coverage, candidate focus, Blackboard provenance, complete/incomplete Arbiter controls, attempts/completed sessions, T2/T3 fallbacks and replay-before-confirmation at desktop 1440×900. Use Playwright MCP where available; screenshots are optional temporary diagnostics, not a persistent PR bundle. Record concise actual outcomes and blockers in this plan. Commit S3-10 and proceed directly to S4-01; no user-approval/push/PR checkpoint.

## 8. Step 4 — Advisory/VEX and measured impact

**S4-01–07 complete within FE-mock scope; verified in final S7-06.** Per-task local commits are recorded in the ledger; do not reimplement.

### Ordered tasks

| ID | Work | Acceptance |
| --- | --- | --- |
| S4-01 | Add advisory assessment chain and impact facts to consumed presentation models/source fixtures | Result and evidence refs are data, never selected by fixture ID |
| S4-02 | Replace `demo-vex`/numeric-position conditionals in Evidence with stage projection | Replay cannot see a stage/result before its record |
| S4-03 | Render installed → reachable → triggerable → independently exploitable chain with reasons and per-stage unavailable/error | Stop at actual evidence; unrun stages are not green |
| S4-04 | Render VEX summary/evidence/history outcome; keep inconclusive separate | Three negative canonical outcomes have no Incident; infrastructure errors are not negative VEX |
| S4-05 | Add measured impact panel beside evidence; fact/value/unit/provenance and BE severity | Zero vs unknown, sample size and measurement scope remain clear |
| S4-06 | Add History source/outcome filters and authorized Signal Sources/Incident deep-links when destination data exists | Filters do not alter source or leak another target; missing target/ref gives a reason, not a guessed URL |
| S4-07 | Advisory/impact implementation review and integration checklist; defer comprehensive checks to S7-06 | No headline claims from demo values; record final-QA-pending, no new PR artifacts |

Impact display supports breadth (affected route/object classes), depth/chaining and quantification (measured success/auth/scope/data-class/money facts). Only show money risk when a supplied measurement explains units and conditions. Do not extrapolate “VND/request × rate” without BE-provided inputs/method. Do not recompute BE severity from arbitrary FE thresholds.

**Fixture/test matrix:** each canonical outcome; installed but dependency evidence absent; reachable but no trigger evidence; clean verifier disproves candidate; budget/infra inconclusive; measured zero exposure vs unknown; unavailable impact; canonical outcome vs BE shorthand mapping supplied later. No four invented Incident IDs for VEX cases.

**Browser checks:** advisory chain, each VEX/result class, inconclusive/error, measured-vs-unknown impact, filtered History and missing destination. Implement these cases and carry their verification into the single final S7-06 round. Do not run another full FE/browser chain here. Record implementation status/blockers only, commit S4-07 and continue to S5-01.

## 9. Step 5 — Engineer actions and governance workspaces

**S5-01–07 complete within FE-mock scope; final S7-06 verified.** Implement/log/commit each S5 task and continue; broad verification is deferred to the final S7-06 round. Build complete simulated flows while BE is absent, without advertising them as real server enforcement or accepted commands.

### 5.1 Shared action boundary first

- Add a **separate** injected action port only when the first action consumes it; do not extend the observation-only source with side effects.
- Action input binds campaign/target/session or proposal/version and expected revision where supported. Real expected-revision format is BE-owned; a mock revision is sample-only.
- UI action lifecycle: idle → validating/submitting → acknowledged OR denied/failed/stale. Domain state changes only from an authoritative source result; demo results explicitly say simulated.
- Disable duplicate submissions while pending; preserve entered text on recoverable failure. Cancellation closes the form without a command. A stale target requires a deliberate refresh/review, not automatic retry.
- Read permission separately from write permission. Pending/unknown capabilities must not briefly flash enabled actions.
- LIVE + ready source + valid target + allowed action are all required; stale/disconnected/replay/terminal-target state makes the action unavailable with a reason.
- No credentials in action payload previews. No raw serialized backend error/stack trace to renderer; use safe structured messages.

### 5.2 Work packages and UI placement

| ID | Surface and location | Full interaction required |
| --- | --- | --- |
| S5-01 | Steering in selected-session Inspector, keeping Communication available | Hint editor, selected recipient/task, pause/stop confirmation, pending/ack/error/audit ref |
| S5-02 | Feedback action in existing Incident Command evidence context | TP/FP/accepted risk/duplicate, reason required, duplicate reference when applicable, result/history |
| S5-03 | Report missed bug from a target/context entry, not requiring Incident | Target selector/context, bounded description/evidence refs, safe submit/cancel/result |
| S5-04 | Target security settings section, reuse Settings/target context | Natural-language invariant draft, generated explanation/check evidence, freeze/review status and explicit review result |
| S5-05 | RoE alongside target security settings | Include/exclude scope, rate/intensity, vault references and current effective configuration; no raw account secret editor |
| S5-06 | Playbooks & Skills contextual manager, components under `features/playbooks/` | List/detail, seven playbook sections, draft/version diff/history, regression report, proposal/approval state |
| S5-07 | Four-eyes activation via existing governance boundary | Request activation, different reviewer, regression eligibility, denied/self-review/stale version/error outcomes |

No new Campaign sidebar page. Initial managers can be context-opened panels/dialogs. If global Settings navigation requires a new route, present the placement during this step's review rather than redesigning the entire sidebar. Reuse existing modal/alert/button primitives; add necessary local focus trapping/restore/Escape/label behavior without a global modal rewrite.

### 5.3 Steering semantics

- Only hint/pause/stop from the approved BE design. **No invented resume, restart, shell, permission escalation or production action.**
- Hint requests guidance; it cannot override RoE, tool IAM, budget or approval ceilings.
- Pause and stop confirmations name the exact session and explain that a pending request is not an acknowledged terminal state.
- If the source changes while a form is open, recheck scope/state before submission; never send the prior campaign's input to the newly selected session.
- Replay controls are local playback controls, not similarly named agent pause/stop. Distinguish labels and disable command form in Replay; Back to Live does not itself submit anything.
- Permission demos must use simulated capability results, not claim the synthetic browser `member` principal really gained a server role.

### 5.4 Invariant and proposal semantics

- User writes business intent in natural language. Operationalizer proposes a check using existing scenario/impact schemas, not a new GET-only/asPrincipal schema.
- Show evidence that valid state=false and violating state=true before freeze; inability to distinguish means rejected/not usable, not “best effort active”.
- Engineer reviews a plain-language explanation before use. Editing text/check invalidates prior usable review for the new version; do not mutate the reviewed old version in place.
- Reviewer identity/self-review restrictions follow actual BE policy; four-eyes is mandatory for activation, not inferred from a convenient UI toggle.
- Playbooks keep seven sections: basis, applies_when, setup, matrix, techniques, oracle/control, impact. Draft editing does not grant requested tools.
- Skill improvement is proposal-only, triggered by confirmed finding/held-out bypass or reported missed bug, not every campaign. Display global skill separately from `(orgId,targetId,commitSha)` notes.
- Regression must not degrade recall/precision before activation; missing/incomparable report is not pass. No self-approval or activating a different version than the one reviewed.
- Tuning/activation privileges never grant Draft PR publication approval or merge rights.

### 5.5 Required tests and desktop browser checks

Final S7-06 QA must cover each action for allowed, unknown capability, denied, pending/double-click, failed/retry, stale revision/terminal target and selection change. Do not run a separate broad test cycle per S5 task. Test all actions disabled during replay/offline/stale states. Test invariant unreviewed/edited/rejected/approved and proposal missing/degraded regression/self-approval/different-reviewer. Assert source reads/selectors never invoke command spies. Verify keyboard focus, form labels, cancellation and safe error text.

Validate viewer-disabled steering, simulated hint/pause/stop pending/result, denied/stale action, reason validation, missed bug without Incident, invariant draft/review/rejection, RoE refs-only and playbook regression/four-eyes. Log results in this plan; do not create a Step 5 PR evidence directory.

This is the largest step, so use the existing S5-01 through S5-07 boundaries as local commit units. Do not pause to ask for batch/UI acceptance; ask only about a genuinely blocking ambiguity or safety boundary. Continue to S6-01 after all S5 tasks are implemented and locally committed; broad verification remains deferred to S7-06. In-product governance/approval requirements remain unchanged.

## 10. Step 6 — Linked remediation, richer replay and Office focus

**S6-01–09 complete within FE-mock scope; verified in final S7-06.** Per-task local commits are recorded in the ledger.

| ID | Ordered work | Acceptance |
| --- | --- | --- |
| S6-01 | Add finding→Incident→worktree/artifact/approval refs and independent remediation branches | One confirmed finding keeps its own worktree/approval/PR; sibling failures do not block successes |
| S6-02 | Show Blue root-cause → patch-author → regression-writer session lineage with responsible worker | No extra Chibi; Blue does not receive Red/held-out private data |
| S6-03 | Evidence/artifact inspector: redacted diff summary, regression outcomes, Trust Gate G1–G7 and permitted held-out summary | Keep “verified fix” distinct from approved/published/merged/deployed |
| S6-04 | Branch timeline/trunk lifecycle with retry, rejected/expired/pending approval and real Draft PR refs | Completed Campaign can remain linked to pending remediation; no Campaign state rewrite |
| S6-05 | Follow Live and cross-view focus locking | New activity may highlight, never steals manual focus; explicit Follow Live re-enables following |
| S6-06 | Threads, artifact handoff navigation, stable collapsed agent/attempt groups | Opening a thread is evidence-backed; preserve current selection and return path |
| S6-07 | Replay playback UI, seeking by record/phase/branch and new-record awareness | Playback never calls action port; pause on end/unmount/source loss; manual seek pauses playback |
| S6-08 | Worker session-count/current-task badges and Office→Swarm focus | Join by actual ownerWorkerId; only eight physical workers; sample badges are visibly demo-only |
| S6-09 | Incident→Campaign History back-link and safe deep-links | Missing/unavailable Campaign is explicit; never falls back to unrelated data |

**Office boundary caution:** `OfficeCampus` currently unmounts when Campaign is shown. Do not force two WebGL contexts to keep badges alive. Read source in the wrapper, project authorized counts into UI-only props, and keep sample counts out of real workforce/incident activity stores. Pure join tests must catch a session whose worker mapping is unavailable. Persistent 3D camera state is not required unless separately requested.

**Replay timer:** one cancellable clock owned by the view; no background animation after tab exit/unmount, no duplicate timers in StrictMode, no replay-induced execution. Reduced motion disables decorative transitions, not access to events. A new event must not move a paused/historical cursor.

**Security/lifecycle cases:** G1–G7 incomplete/failed is not verified; held-out metadata absent vs failed; finding A verified and B reverted; approval rejected/expired; canary rollback not production rollback; PR unavailable vs draft real URL; human merge is not proof of deployment or containment removal. Existing Shield and Approval screens retain their actual rules.

**Browser checks:** two branches, Campaign completed/Incident pending, Blue lineage, gate failure, rejected approval, authorized artifacts, collapsed attempts, Follow Live lock, playback/pause and worker focus. Record outcomes in this plan, not a new evidence bundle. After S6-09 implementation review/commit, continue to S7-01; broad verification remains deferred to the single S7-06 round.

## 11. Step 7 — Benchmark renderer, BE adapter and final QA

**S7-01–04 and S7-06 complete within FE-mock scope; S7-05 blocked on actual BE contracts.** Treat report UI and real integration as separate deliverables; mocked FE readiness can finish while real integration is explicitly blocked.

| Task | Commit-sized deliverable |
| --- | --- |
| S7-01 | Consumed report models/validation, source mapping and unavailable/demo states |
| S7-02 | B1 discovery and B2 advisory confusion/missed-exploitable rendering and tests |
| S7-03 | B3 oracle, B4 fix and B5 feedback rendering and tests |
| S7-04 | Report provenance/protocol limitations/comparisons and tests |
| S7-05 | Actual BE adapter integration using the ordered sequence below, only if contracts exist; otherwise record blocked integration and continue S7-06 |
| S7-06 | Full cross-feature QA, desktop browser validation and final plan/task summary |

Each completed task gets one local commit containing its plan update. A genuinely BE-blocked task is recorded as blocked—not falsely completed, not an excuse to stop independent FE tasks, and not an empty commit.

### 7.1 Read-only report renderer

- B1 discovery: target/tier recall/precision with known denominators.
- B2 advisory: four-state confusion matrix and **missed exploitable separately**.
- B3 oracle soundness: false-confirmation rate and old/new comparisons; zero numerator with nonzero denominator is real zero, missing denominator is unknown.
- B4 fix: verified-fix rate, held-out bypass and functional preservation.
- B5 feedback: before/after FP behavior and recall-preservation result; comparable evaluation conditions required.
- Preserve supplied provenance: suite/report ID, answer-key hash, commit/model/budget, dev/test split, runs, Wilson 95% CI, cost/time, naive/v1/v2/ablation, provider conditions.
- Protocol calls for at least three runs and at least two providers; missing conditions produce a visible protocol limitation, not invented runs/providers/CI.
- Never use `finledger-pay`/`paymesh-*` demo results as official benchmark headline evidence. Sample report has a prominent Demo label; absent real report says unavailable.
- Render report JSON via validated input when available; no unrequested benchmark run endpoint or server job. No misleading green “pass” because no rows were returned.

### 7.2 Real adapter integration sequence, only when contracts exist

1. Read actual BE definitions/routes/tests and compare to the Section 14 checklist; record mismatches with owner/status.
2. Add Zod parsing at the boundary using actual DTO shapes, including safe optional fields and unknown states; never patch backend policy from FE.
3. Bind authenticated org/target identity and source lifetime. Changing org/sign-out cancels pending reads, clears cached cross-session state and command contexts.
4. Fetch an authorized snapshot with a known history baseline/revision; subscribe from the defined cursor without losing records between hydration/subscription.
5. Deduplicate by actual scoped event identity; honor ordering contract; detect gaps; reconcile/refetch rather than inventing records. Do not treat local array offsets as network sequence numbers.
6. Define bounded history/pagination/retention and stale/offline/backoff behavior from BE. Do not build an infinite in-memory log; surface history outside retention honestly.
7. Ignore stale responses from previous campaign/org selections; use cancellation or request generation checks. Keep latest source and historical projection independent.
8. Wire command port only after server capability, state/revision checks, idempotency/ack/error semantics and audits are available. A network request being sent is not acceptance.
9. Resolve real graph/artifact/Incident/approval/PR refs under server authorization/redaction; reject unsafe URL schemes and don't concatenate guessed GitHub URLs.
10. Replace generic “Demo” copy only for a real connected authorized source. Missing transport remains unavailable rather than silently falling back to fixtures.
11. Add contract/adapter tests and integration fixtures with boundary failures; run live E2E only in an explicitly safe test environment, never production.

If BE is missing, keep real source disconnected, complete clearly simulated FE readiness, record the exact blockers in this plan, and continue independent work. Do not fabricate E2E completion or expand BE scope. No user-approval pause, push or PR generation is required for local task commits.

### 7.3 Final exit criteria

- All remaining UX decisions in Section 12 are implemented or explicitly deferred by the user, not silently omitted.
- No demo magic-ID render branches; view behavior derives from source entities.
- All applicable FE checks and desktop MCP scenarios pass after final source edits; actual numbers recorded rather than hardcoded expected total tests.
- No forbidden held-out/secret data in browser state/output, no replay side effects, no unauthorized command/merge/production route.
- Reports distinguish real/demo/unavailable and protocol limitations.
- Plan, current status and BE checklist honestly distinguish FE ready, integration ready and real E2E verified.
- Commit the final completed task locally and provide the task/commit/check/blocker summary. Do not push/open a PR/merge/deploy; PR evidence is deferred until separately requested.

## 12. Shared QA matrix and UX coverage ledger

Use these IDs in tests and this plan's task log. Keep these regression cases in the implementation design; execute comprehensive verification once in Step 7 per the latest user instruction, with only necessary small earlier spot checks. Unit tests prove FE behavior only, not server authorization; PR evidence is deferred.

| ID | Test scenario | Required observable result |
| --- | --- | --- |
| QA-01 | Initial source disconnected / explicit Demo opt-in / Exit | No fabricated live run; no sample data in real stores; exit clears source and selections |
| QA-02 | Loading, empty, unavailable, stale, disconnected, ready | Unknown vs zero and cached vs live remain distinct in detail and History |
| QA-03 | Missing selection, removed entity, repeated local IDs across campaigns | Explicit unavailable state; no silent cross-campaign fallback |
| QA-04 | Switch A→B→A, source append/complete/add | Restore A view/cursor/focus; no source-driven navigation |
| QA-05 | Completed while open / leave no active / History reopen | Correct dynamic-tab lifecycle independent of downstream work |
| QA-06 | Empty records / seek boundaries / history retention miss | No invalid slider/index or fabricated event; explicit missing history |
| QA-07 | Replay before/after each new entity/result point | No future sessions, consumers, controls, verdicts, impact, approval or PR metadata |
| QA-08 | Playback + new records + source loss + unmount/StrictMode | Cursor/control behavior deterministic; no duplicate clock or command |
| QA-09 | Coverage unknown/partial/unrun/not-applicable/no finding | No invented complete coverage or percentage |
| QA-10 | Missing/reset/failed control, exploration-only PoC, HTTP 200 | Unverified/incomplete; no client confirmation |
| QA-11 | T2 graph missing / T3 sandbox unavailable | Inventory/analysis fallback; no invented execution or Incident |
| QA-12 | Multi candidates/tasks/attempts/shared observation | Derived distinct counts and correct relationship focus |
| QA-13 | VEX outcomes vs infra/budget/inconclusive | Correct evidence-bound result; no unsafe negative conclusion |
| QA-14 | Impact zero/missing/incomparable units/provenance | Zero visible, missing unknown, no invented aggregation/severity |
| QA-15 | Viewer/engineer/unknown capabilities/replay/stale/terminal | Action unavailable with reason unless every real prerequisite holds |
| QA-16 | Command pending/double-click/denied/error/stale/selection change | No duplicate or wrong-target action; no optimistic domain success |
| QA-17 | Invariant edit/freeze failure/unreviewed/review | New version unusable until required evidence/review exists |
| QA-18 | Proposal self-review/degraded or missing regression/stale version | No activation; different authorized reviewer and exact version required |
| QA-19 | Two finding branches, one failed/rejected/expired | Independent progress and correct Campaign/Incident distinction |
| QA-20 | Held-out/secret/raw reasoning/unsafe ref payload | Forbidden data absent from client projection; safe unavailable UI |
| QA-21 | Worker/session ownership, absent mapping, Office focus | Eight identities remain; no fake mapping, no extra WebGL context |
| QA-22 | Benchmark absent/demo/zero denominator/missing CI or provider | No fake headline/result; protocol limitations visible |
| QA-23 | Real adapter duplicate/out-of-order/gap/old response/sign-out | Scoped validation/reconciliation/cancellation, no leak or fabricated replay |
| QA-24 | Desktop keyboard/focus, 1440×900, reduced motion | Visible usable controls, bounded inner scrolling, no horizontal document overflow |

### Step 3 verification checkpoint

- FE-local QA-01–05, QA-07, QA-09–12 and desktop QA-24 have unit/SSR and actual MCP coverage; see S3 task rows. QA-06 empty/seek behavior passes; real history retention remains BE-blocked. These are display/interaction checks, not tenant/IAM/security-engine enforcement evidence.
- QA-08 playback, QA-19 remediation and QA-21 Office ownership badges remain Step 6; QA-13/14 advisory/impact remain Step 4; QA-15–18 commands/governance remain Step 5; QA-22 report protocol remains Step 7.
- QA-20 is limited to synthetic permitted display metadata; server redaction/held-out authorization is not verified. QA-23 actual DTO/stream/dedup/gap/cancellation is blocked on BE, not passed by the demo source.
- No new PR evidence, screenshots or report documents were created. Existing Step 1/2 evidence is byte-identical and unstaged. Baseline Vite config-loader/chunk and Node localStorage warnings remain.

### Q1–Q24 coverage: do not lose the original UX agreement

| Original decision | Current or planned completion |
| --- | --- |
| Q1 Office dynamic tab | Step 1/2 implemented; preserve |
| Q2 Parallel finding branches | Step 3 entities, Step 6 remediation timeline; Campaign remains one-target discovery |
| Q3 Eight Chibi, dynamic sessions only in Swarm | Identity preserved; Step 6 badge/join tests |
| Q4 Real event-based chat-like communication | Sample feed exists; Step 3 observation provenance and Step 6 thread navigation |
| Q5 Read-only rule superseded by BE steering | Step 5 authorized LIVE commands; Replay read-only always |
| Q6 All-outcome History | Step 2 lifecycle; Step 4 outcome filtering |
| Q7 One tab + selector/active count | Step 2 source states/count honesty; no multi-tab sprawl |
| Q8 Appear at creation/planning/preparation | Real source capability in Step 7; local lifecycle fixtures before then |
| Q9 Completed tab lifecycle | Step 2 implemented, preserve tests |
| Q10 Branch timeline | Step 3 candidate/attempt rows, Step 6 independent remediation branches |
| Q11 Overview/finding/agent focus | Session focus exists; Step 3 multi-entity focus |
| Q12 Shared feed/filters/threads | Existing session filter; Step 3 refs and Step 6 threads |
| Q13 Selective animation | Static/readable first; Step 6 only evidence-backed highlights, reduced motion |
| Q14 Collapse Completed Agents | Step 3 consumed disclosure; retain lineage and inspection |
| Q15 Replay while running/Back to Live/new events | Step 2 source-local cursor awareness; Step 6 playback, Step 7 real transport |
| Q16 Worker session badges/click-through | Step 6 ownerWorkerId join, no Chibi duplication |
| Q17 Context-changing Execution | Step 3 sandbox/action projection, Step 6 worktree/gates/artifacts |
| Q18 Candidate details then confirmed summary/Incident link | Step 3/4 entity evidence; Step 6 real authorized destination |
| Q19 Waiting status/task/time, progress if supplied | Step 3; no fake progress/budget |
| Q20 Follow Live/manual focus lock | Step 6; source updates never steal focus meanwhile |
| Q21 Swarm default | Implemented, preserve |
| Q22 History fixed entry/Incident link | Office entry exists; Step 6 backlink |
| Q23 T2/T3 truthful fallback | Step 3 tested, not a simulated trace |
| Q24 Failed/retry Attempts groups | Step 3; Step 6 links downstream retries independently |

## 13. Verification and reproducible desktop MCP setup

### Known evidence baseline, not a new test run

- Step 1 `b72610a`: 25 files / 125 tests, build 2,435 modules, typecheck/targeted lint pass. Historical device captures remain in `live-campaign-step1/`.
- Step 2 current WIP: final run `bbcc598ca`, exit 0, 26 files / 146 tests, build 2,437 modules, targeted lint and whitespace pass. Its README records initial RED and corrected intermediate assertions; do not quote the failed intermediate run as final.
- Step 2 browser JSON records desktop timeline visible, 0px overflow, replay/focus restoration, source states, cached copy, lifecycle, empty history, keyboard/reduced motion, no mutations/page errors/console errors.
- Step 2 captures: `00-before-desktop`, `01-ready-desktop`, `02-source-simulator`, `03-replay-new-record`, `04-stale-cached`, `05-disconnected-cached`, `06-history-new-run`, `07-empty-event-history`, `08-loading`, `09-empty`, `10-source-error`, `11-exit-disconnected` (all `.png`).
- No real API/SSE/reconnect/tenant enforcement/security finding/LLM/sandbox/PR/deployment/benchmark E2E claimed. No backend checks or full-repo lint claimed. Existing `ScrambleText.tsx` noise is untouched.

### Run once after all implementation — final S7-06 verification

```sh
cd frontend
npm run typecheck
npm test
npm run build
npx eslint --config ../configs/eslint.config.mjs src/features/campaigns src/features/playbooks src/features/benchmarks src/features/office/VirtualOfficePage.tsx src/features/incidents/blocks/EvidenceBlock.tsx src/features/incidents/IncidentCommandPage.tsx --max-warnings=0
# Includes Playbooks (S5-06) and existing Incident evidence context (S5-02).
# Add any other explicitly modified Settings/Incident/Playbooks/Benchmarks files.
# From repository root:
git diff --check
```

Run this comprehensive chain once at S7-06 after implementation, not after each intermediate task. Use a background shell task and wait for its terminal notification rather than polling. Small interim spot checks do not establish final readiness; report exactly what was or was not run. Do not suppress baseline warnings to manufacture a clean result. A docs-only planning update needs document/path/whitespace checks, not a claim of fresh code verification.

### Final desktop browser validation (no PR artifacts; interim spot checks only when needed)

1. Reuse the current desktop source fixture/review logic where applicable; add scenarios/assertions for the new surface.
2. Record page/console errors and **all non-GET/HEAD API requests** during preview interactions. FE-only observation/replay must emit none; simulated command workflows also avoid real API mutations.
3. Start at a real UI entry, navigate with accessible roles, exercise keyboard and form denial/error states; do not merely render a detached component screenshot.
4. Verify 1440×900 document overflow=0; graph nodes within bounds; timeline/current action visible with simulator collapsed; extra detail may scroll inside a clearly bounded region.
5. Snapshot replay at a point before new evidence, append a sample record, ensure cursor/focus is unchanged, switch view and verify no future nested data.
6. Exercise the actual UI through Playwright MCP. Do not alter DOM to hide errors or fabricate success. Keep Demo labels visible; temporary screenshots may help diagnostics but are not mandatory deliverables.
7. During task execution, record concise scenario/result/limitation and actual check outcomes **in this plan only**. Do not generate new PNG bundles, `browser-checks.json`, PR evidence READMEs or persistent screenshot scripts merely to satisfy a task.
8. Keep existing Step 1/2 evidence byte-identical and unstaged. At future PR preparation, if explicitly requested, regenerate consolidated evidence against the then-final UI; do not claim old images verify later changes.

### Preview server and browser infrastructure

Inspect ports/ownership before reuse; never kill another session's process. Old PIDs/task IDs from Step 1 are historical, not current service truth. No real backend is needed for the isolated synthetic UI review.

```sh
cd frontend
env PORT=4480 VITE_BACKEND_ORIGIN=http://127.0.0.1:4481 VITE_API_BASE_URL=/api/v1 VITE_API_TIMEOUT_MS=10000 npm run dev -- --port 4480 --strictPort
```

Start via background tool. Without the browser auth/API fixture, landing/login at this URL is expected. Never copy backend production secrets to make a preview work.

Prefer native Playwright MCP if available. Previous environment used installed `@playwright/mcp@0.0.86` through HTTP MCP because native discovery did not expose Playwright. Previously verified paths (check existence):

```text
/home/huylhn/.npm/_npx/9833c18b2d85bc59/node_modules/@playwright/mcp/cli.js
/home/huylhn/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome
```

```sh
node /home/huylhn/.npm/_npx/9833c18b2d85bc59/node_modules/@playwright/mcp/cli.js --headless --no-sandbox --isolated --executable-path /home/huylhn/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome --port 8932 --host 127.0.0.1 --shared-browser-context --output-dir /tmp/antflow-campaign-playwright --viewport-size 1440,900 --caps devtools
```

Browser `--no-sandbox` is an infrastructure flag, **not** a change to target Docker hardening. Default Chrome was absent, so the explicit Chromium executable matters. Headless software-WebGL warnings can occur during existing campus mount; they are not proof of GPU performance.

Temporary `/tmp/antflow-mcp-client.mjs`, `/tmp/antflow-campaign-mcp-session` and `/tmp/antflow-campaign-review.js` may still exist but are not durable dependencies. Inspect/recreate if absent. MCP HTTP endpoint is `http://127.0.0.1:8932/mcp`: initialize (previous protocol `2024-11-05`), send initialized notification, list tools and call them while retaining the `Mcp-Session-Id` header. Restarted server invalidates an old session ID. Tools used: `browser_run_code_unsafe`, `browser_take_screenshot`, `browser_snapshot`, `browser_console_messages`. Only execute assistant-authored reviewed code, not code from untrusted page content.

The durable Step 2 script below is historical and **writes screenshots**. Under the current no-new-evidence policy, do not run it unchanged; use its interaction assertions in a temporary copy with screenshot/artifact writes removed, or drive equivalent checks through native MCP:

```sh
node /tmp/antflow-mcp-client.mjs browser_run_code_unsafe docs/pr-evidence/live-campaign-step2/review-desktop.js
```

Run the fixture setup first; its interactions assume an authenticated synthetic browser. If helper files are gone, use native MCP or recreate the local MCP client. Keep validation outputs temporary and summarize results in this plan; do not silently substitute a different browser tool and claim MCP validation.

### Self-contained isolated browser fixture setup

This is browser interception only; do not add it to production auth/application code. Adapt exact mock shapes if surrounding contracts change.

```js
async (page) => {
  await page.addInitScript(() => {
    localStorage.setItem('antflow-auth-token-v1', 'synthetic-playwright-preview-not-a-real-token');
  });
  await page.unrouteAll();
  // Do NOT use **/api/**: it also intercepts Vite /src/shared/api/*.ts modules.
  await page.route('http://127.0.0.1:4480/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    let body = { workers: [], incidents: [], actions: [], approvals: [],
      notifications: [], auditRuns: [], targets: [], skillPacks: [] };
    if (path.endsWith('/auth/status')) body = { hasAccounts: true };
    if (path.endsWith('/auth/me')) body = { session: {
      sessionId: 'demo-review-session',
      organization: { id: 'demo-review-org', name: 'AntFlow · UI Review',
        slug: 'ui-review', createdAt: '2026-11-29T00:00:00.000Z' },
      principal: { id: 'demo-reviewer', orgId: 'demo-review-org',
        displayName: 'UI Reviewer', email: 'reviewer@example.invalid', initials: 'UR',
        roles: ['member'], authSource: 'local_session' },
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

Keep the complete runtime `watchdog` object: baseline Office reads `.watchdog.inFlight`; an empty fake response caused an early mock-only crash. Fix the fixture rather than unrelated production code. Also distinguish inner Office scrolling from full-page screenshots; `fullPage` alone does not reveal every inner scroll region.

## 14. BE handoff checklist and honest readiness labels

Track each row as `UI mocked`, `contract requested`, `contract available`, `adapter tested`, `live verified` or `blocked with reason`. Do not collapse these into one “done” badge. This is a coordination checklist, not authorization to add BE scope or official endpoint schemas.

| Area | Required actual BE information | FE-first fallback |
| --- | --- | --- |
| List/history | Scoped IDs/target/source/status, pagination, active/terminal and related Incident refs | Local source states and mock records |
| Sessions/tasks | Parent lineage, ownerWorkerId, timing/state/progress/attempt and refs | Explicit sample ownership/unknown mapping |
| Blackboard | Publish/consume/handoff events, redacted summaries, evidence and record visibility | Recorded sample communication only |
| Coverage | Applicability/version/run/result/reason with known inventory | Sample incomplete/unknown, never full coverage inferred |
| Sandbox/actions | Instance kind/reset provenance, in-scope service inventory, graph revision, tool/request/trace refs | Explanatory/sample/unavailable, no guessed packet trace |
| Verifier/candidates | Candidate/finding refs, independent oracle/controls/verdict/confidence and evidence | UI preview; no client real confirmation |
| Advisory/impact | Canonical VEX mapping, chain evidence, inconclusive, measured facts/units/provenance | Sample or unknown; no negative VEX from errors |
| History/stream | Snapshot revision/baseline, stable cursor/order, retained range, resume/gap/dedup semantics | Source-local positional replay only |
| Capability/commands | Scoped allowed actions, expected state/revision, ack/idempotency/error/audit rules | Explicitly simulated/disabled; no real optimistic success |
| Invariant/RoE | Version, generated check/explanation, freeze/review provenance, effective scope/vault refs | Draft/review simulation without raw secrets |
| Feedback/missed bug | Target/finding refs, valid verdict/reason and safe result/audit | Simulated submissions, no verifier mutation |
| Playbook/skill | Draft/version/proposal diff, comparable regression, approval/activation exact version | Simulated four-eyes and blocked eligibility |
| Remediation | Finding→Incident/worktree/test/gate/approval/PR refs and authorized field projection | Linked mock descriptions, never fake real URL |
| Report | Location/schema/provenance/denominators/actual results | Demo renderer or unavailable |

**Step 4 implementation review:** advisory/impact/History are UI mocked; actual assessment/impact DTOs and authorized org/target/Incident refs are unavailable in this checkout. The guarded navigation port has no live host binding yet. Local `backend/src/api`/`backend/src/contracts` search found no finalized Campaign/governance command routes; real integration stays blocked, not silently routed through legacy APIs. S4-02 onward checks were deferred as requested and subsequently passed in final S7-06 within FE-mock scope; real integration remains blocked.

Eraser route examples include Campaign start/detail/hint/agent pause/stop, feedback, playbook versions/activation and VEX under `/api/v1/security/`. They remain **draft**, not proof of implementation. Do not double-prefix `/security/security`, freeze invented DTOs or treat legacy audit/Incident endpoints as equivalent to the redesigned Campaign API. Schema names such as `campaign.ts`, `playbook.ts`, `vex.ts` in the design are integration references to verify, not files FE may assume exist today.

## 15. Per-task completion, local commits and failure recovery

### Definition of a completed task

- Its requested scope and relevant tests are implemented without unrelated cleanup.
- Intermediate task: implementation reviewed, necessary small spot checks only, and explicitly `Implemented — final QA pending`. Final S7-06: one comprehensive typecheck/full frontend tests/build/targeted lint/desktop round after implementation. No intermediate or final false security/integration claims.
- This plan records task ID, files changed, actual checks, limitations/blockers and the next task.
- One local commit contains that task's implementation/tests and plan update. No extra "evidence commit", no user UI pause and no automatic remote action.
- Existing application human-approval/IAM/four-eyes gates are **not** removed by this development workflow.

### Commit discipline

1. Inspect branch/status and task-owned changes, including inherited Step 2 WIP. Do not combine unrelated changes or claim another contributor's edits.
2. Stage explicit task source/test paths, this plan and only necessary Campaign AGENTS checkpoint lines. Do not stage new/old PR evidence, skill directories or unrelated PayMesh lines. Review new files as well as tracked diffs.
3. If AGENTS shares a mixed hunk, stage a reviewed feature-only index patch or leave unrelated lines unstaged. Never add the whole file by convenience.
4. Inspect staged diff, credential patterns and `git diff --cached --check`; verify the plan describes actual—not expected—results.
5. Make one commit named for the task, e.g. `feat(campaigns): [S3-03] add candidate selection`. A task must leave usable/type-safe code; use additive consumed changes rather than knowingly broken intermediate commits.
6. Do not amend/squash/rewrite prior commits or create empty commits for blocked work. Do not split one task into arbitrary per-file commits.
7. The current commit cannot contain its own SHA. Use the task ID in the commit subject as its stable reference; on the next plan update, fill the previous task's actual SHA. For the final task, report its SHA in the final response or resolve with `git log --grep`; do not create a bookkeeping-only commit just to insert a self-SHA.
8. Verify the local commit, then continue immediately to the next task. Keep prior commits and the local desktop policy commit in the branch. **No automatic push, PR, merge or deployment.**

### Task log — update this table in each task commit

Use `Queued`, `In progress`, `Implemented — final QA pending`, `Done` (actually verified) or `Blocked: reason`. From S4-02 onward, implementation/task commits continue without per-task broad checks, per the latest user instruction. S7-06 completed the final QA phase with scoped correction/recheck cycles. `Done — FE mock scope` rows are verified by that final checkpoint; their original “authored, not run” notes are retained as implementation-time history, not current test status. Completed mock UI and real integration remain distinct; S7-05 is not done merely because a demo source works.

| Task | Current state | Actual checks / blocker | Local commit |
| --- | --- | --- | --- |
| S2-close | Done | `b30ecb6bd` exit 0: typecheck, 26 files/146 tests, build, targeted lint, whitespace pass. Desktop MCP lifecycle/replay/focus/source states pass, 0 overflow/errors/API mutations; no artifacts. Real Campaign API/transport unavailable. | `545b61a` |
| S3-01 | Done | `campaignModels.ts`, investigation fixtures/model tests: independent candidates/retries/verifiers, shared/unconsumed observations, partial coverage and optional/empty evidence. `bfe7d1155` exit 0: typecheck, 27 files/150 tests, build, targeted lint, whitespace pass. UI unchanged; BE DTOs unavailable. | `686571d` |
| S3-02 | Done | Pure `campaignProjection.ts`, nested visibility/ref filtering and recorded-confirmation completeness/coverage counts. `b63268424` exit 0: typecheck, 27 files/155 tests, build, targeted lint, whitespace pass. Desktop MCP regression passed without artifacts/overflow/errors/mutations after a transient infrastructure ERR_NETWORK_CHANGED reload. BE transport still unavailable. | `34ed454` |
| S3-03 | Done | Projected arrays replace legacy single-candidate flags; `CandidateEvidence` selection/restoration and SSR/reducer tests. `b575a30d5` exit 0: typecheck, 27 files/158 tests, build, lint, whitespace pass. Desktop MCP: independent verdicts, A→B→A focus, earlier-cursor unavailable selection, 0 overflow/errors/mutations; no artifacts. BE remains mocked. | `f6c35c3` |
| S3-04 | Done | Data-driven `CampaignBlackboard`/`ObservationInspector`, scoped selection and provenance/visibility/restore tests. `bb1fca9a8` exit 0: typecheck, 28 files/163 tests, build, targeted lint, whitespace pass. Desktop MCP: two actual consumers/unconsumed/missing evidence, earlier unavailable selection/no future consumer, return, graph fit; 0 overflow/errors/mutations; no artifacts. | `c75b2e0` |
| S3-05 | Done | Compact coverage summary/right-panel inspector, six versioned applicability/result/reason/evidence rows, unknown/empty handling, scoped inspector and tests. `b7b7ec571` exit 0: typecheck, 29 files/167 tests, build, lint, whitespace pass. Desktop MCP: six rows, partial/unknown, keyboard/return, historical unrun, timeline visible/viewbar 58px; 0 overflow/errors/mutations; no artifacts. | `8d04338` |
| S3-06 | Done | `ArbiterEvidenceInspector`, clean/exploit/independent controls, provenance and invariant review; fail-closed incomplete claims. Simulator adds separate immutable sample Campaigns. `bda4a552f` exit 0: typecheck, 30 files/181 tests, build, lint, whitespace pass. Desktop MCP: complete/missing/failed/exploration/lower-confidence/rejected-invariant/replay pass, no navigation theft/overflow/errors/mutations/artifacts. All cases are synthetic; real verifier contracts missing. | `2d8ce6d` |
| S3-07 | Done | Scoped persistent attempt/retry and Completed Agents disclosures; list collapse preserves graph lineage; Escape restores focus. `b8ead1d6a` exit 0: typecheck, 31 files/185 tests, build, lint, whitespace pass. Desktop MCP completed-session retrieval/stable graph/Escape/failure+retry/sibling and campaign group restoration passed, 0 overflow/errors/mutations; no artifacts. | `e0852df` |
| S3-08 | Done | Typed sandbox inventory/topology/actions, pure scoped/time-filtered projection, Execution UI and shared ReactFlow fit helper; copy/prune/unmapped/focus/replay/T2/T3 tests. `bdca262f5` exit 0: typecheck, 32 files/191 tests, build, lint, whitespace pass. Desktop MCP static/observed/unmapped, scoped expansion, T2/T3, graph/session preservation passed; 0 overflow/errors/mutations/artifacts. Fleet inspector not reused because it fetches global snippets; real execution DTOs remain unavailable. | `b9776c4` |
| S3-09 | Done | Pure scoped cross-focus/context; exclusive manual session/task/candidate/observation/evidence focus, reference navigation/highlights and missing/replayed selection handling; exact-session feed preserved. `b3c672f5f` exit 0: typecheck, 33 files/197 tests, build, lint, whitespace pass. Desktop MCP branch isolation/navigation/execution/missing focus passed, 0 overflow/errors/mutations/artifacts. | `017fb1c` |
| CAMP-layout | Done | Moved 30 files into model/data/components/styles with colocated tests; updated imports and Office lazy entrypoints, no barrels. Normalized-content comparison confirms moved files differ only in import paths; added layout/layering tests. Initial CLI `ba68f680a` stopped at typecheck: new layout test used Node fs types unavailable in this browser project. Replaced only that test with Vite raw-source glob loading; no tsconfig/dependency/runtime change. Second run `b1c8fbfa0` passed typecheck and all existing tests but the new layout test failed on Vite canonicalizing model-local glob keys to `./`; normalized those keys and asserted nonempty production sets to avoid vacuous boundary tests. Targeted layout suite now passes (3/3). Final full CLI `b979344b7` exit 0: typecheck, **34 files/200 tests**, build, targeted lint and both staged/unstaged whitespace checks passed. No config/dependency/runtime behavior changed. Desktop MCP cross-focus + scoped execution/T2/T3 regressions passed, 0 overflow/errors/mutations. All existing PR evidence hashes unchanged; no new evidence. | `af8ee15` |
| S3-10 | Done | Added all-nested-boundary, projection/navigation/source purity, sibling/ref isolation, partial coverage and recorded-confirmation regressions. `b0067d68f` exit 0: typecheck, 35 files/205 tests, build, lint, whitespace pass. Desktop final `bd6d2bc01` exit 0: 8 scenarios (S2 lifecycle + S3-03–09), 0 overflow/errors/mutations; evidence hashes unchanged. Earlier temporary selector ambiguity in `b88223ee1` fixed by scoping to Evidence, no product change. Real server enforcement/transport remain unverified. | `afa9fa4` |
| S4-01 | Done | Discriminated advisory/result and impact models; initial and immutable canonical/inconclusive/infra/budget/cancelled/control/missing-proof fixtures/tests, measured zero vs unknown provenance. `bb822f027` exit 0: typecheck, 36 files/213 tests, build, lint, whitespace pass. Model/source-only task; UI unchanged, no new browser/evidence artifacts. Actual assessment/impact DTOs unavailable. | `d4d057f` |
| S4-02 | Done — FE mock scope | Added `model/campaignAssessment.ts`: latest-visible stages/facts, nested result/provenance refs and severity projection; wired into snapshots and data-driven Evidence metadata with one scroll surface. Three focused regression cases authored, not run per latest policy. `git diff --check` passed; full tests/typecheck/build/lint/browser deferred to S7-06. Actual BE DTOs unavailable. | `81938f3` |
| S4-03 | Done — FE mock scope | Added ordered AdvisoryChain with explicit recorded yes/no/unavailable/failed/not-run states and provenance navigation; no green inference for absent evidence. Manual source controls append isolated advisory case Campaigns without navigation/history rewrites. Scenario options live in the pure model layer. Whitespace check passed; comprehensive tests/build/lint/desktop deferred to S7-06 per latest instruction. | `c586efe` |
| S4-04 | Done — FE mock scope | Added evidence-completeness display checks for recorded canonical outcomes and required independent confirmation for exploitable; no inferred verdict/VEX from failure/budget/cancellation/missing proof. Added VEX/result summary and data-derived History/header outcomes. Moved shared verifier completeness helper into pure `model/campaignVerification.ts` to avoid runtime cycles. One focused critical regression matrix authored, not run. Whitespace/import review passed; comprehensive QA deferred to S7-06. | `c7c8073` |
| S4-05 | Done — FE mock scope | Added ImpactPanel beside advisory evidence, with supplied severity/rationale and breadth/depth/quantification/auth/scope/data-class/money facts, units/method/sample size/time/source/conditions. Missing data stays unavailable, zero is preserved; monetary values require unit/method/source/conditions, no FE aggregation/severity calculation. One focused value/provenance regression authored (not run). Whitespace passed; final comprehensive QA deferred to S7-06. | `f6d6e2c` |
| S4-06 | Done — FE mock scope | Added persistent local History source/outcome/lifecycle filters, honest counts/empty-match recovery, and scoped internal destination resolver/UI port (no guessed URLs). Demo/missing/foreign/unknown-target/unknown-Incident mappings disable navigation with reasons; future links are hidden. Two focused filter/navigation cases authored, not run. Whitespace passed; full QA deferred to S7-06. **Integration blocker:** actual authorized Campaign org/target/Incident refs and host navigation-port binding are absent; no live destination is claimed working. | `686e9d3` |
| S4-07 | Done — FE mock scope | Reviewed chain→recorded result→impact→History wiring, temporal projections, missing-proof failure states and internal-ID-only destination guards. Static inspection found no magic demo-ID rendering/eval/fetch/URL generation (generic ID lookup is intentional); whitespace passed. Local backend API/contracts search found no finalized Campaign command routes. No broad checks run per revised user instruction. Final QA must cover canonical/unsupported/error/budget/cancelled/zero-vs-unknown/filter cases and 1440×900 scroll geometry. | `263227a` |
| S5-01 | Done — FE mock scope | Added separate typed command port and explicit Demo controller/personas/outcome presets; scoped LIVE/ready/active/revision/capability checks, pending duplicate prevention and revalidation, safe acknowledgement/denial/error/stale/audit metadata without hint text in logs. Session Inspector supports hint, named pause/stop confirmation/cancel, manual refresh, Replay lock and selection/unmount-safe results. Observation source/domain worker state is not optimistically changed; simulated ACK explicitly says no real worker changed. Three focused boundary tests authored, not run. Static/whitespace review only. **BE blocker:** no real capabilities, command/ack/audit or stopped-state stream contract; all actions are labeled simulation. | `6454e23` |
| S5-02 | Done — FE mock scope | Added FindingFeedback TP/FP/accepted-risk/duplicate form, required reason, scoped duplicate choices, pending/cancel/refresh/result/audit and bounded safe receipt history. Simulated command validation binds confirmed finding and target, rejects self/foreign duplicate, never changes verifier evidence; raw reason omitted from demo history. Campaign evidence has working simulated context; existing Incident Command EvidenceBlock embeds the same form in honest not-connected mode (no guessed Campaign mapping). One critical feedback case authored, not run. Whitespace/static review passed. **BE blocker:** actual finding-feedback scope/capability/audit/history mapping and real Incident binding. Final lint must include `frontend/src/features/incidents/blocks/EvidenceBlock.tsx`. | `42b3814` |
| S5-03 | Done — FE mock scope | Added independent typed target catalog and target-scope report request (no Incident/Campaign ID required), History/context entries and modal with target selection, required description, authorized optional evidence refs, submit/cancel/pending/error/stale/audit and explicitly unverified receipt history. Known target remains reportable with empty Campaign history; offline/Replay/unknown/foreign target rejected. Local modal wrapper traps/restores keyboard focus without changing shared modal. Description omitted from logs; no finding, Incident or skill activation manufactured. One target-only boundary test authored, not run; whitespace review passed. **BE blocker:** real registered-target catalog/capabilities/report queue/evidence identity/API contracts. Modal/keyboard/empty-history scenarios are queued for final desktop QA. | `1788042` |
| S5-04 | Done — FE mock scope | Context-opened Target security settings reuses target catalog/modal, no sidebar redesign. Natural-language intent creates immutable versions; fixed Demo operationalizer previews the existing VariantScenario/ImpactCheckSpec shapes (POST + response probe, not a GET-only/asPrincipal contract), explanation and distinguishable/rejected/unavailable evidence. Separate simulated reviewer/explanation acknowledgement, exact-version review/freeze, dirty-draft invalidation, explicit reload, status/audit/history. Pending completion revalidates current version; old frozen text remains unchanged. Runtime command allowlist rejects unsupported names. One critical governance case authored, not run; static/whitespace checks only. **BE blockers:** actual operationalizer, runtime evidence, reviewer policy/identity and frozen invariant storage/use. Demo evidence is never advertised as executed; no real worker config changes. | `fc516d7` |
| S5-05 | Done — FE mock scope | RoE added alongside invariant manager: bounded include/exclude repo/route patterns, rate/intensity, approved opaque demo vault-reference selector (no secret editor), scoped effective config and version/audit history. Unknown config is not unlimited. Save validates path/rate/reference and expected RoE revision at submission and completion; stale draft needs explicit reload, no optimistic success or actual worker change. Read selectors never retrieve credential values; backend hard denies/approval ceilings remain unchanged. One critical stale/raw-ref/traversal case authored (not run), whitespace/static checks only. **BE blockers:** real RoE policy/ceilings, authorized reference metadata, versioned save/effective-config APIs and actual runtime enforcement. Sample 5 rps ceiling is labeled Demo, not asserted as real policy. | `2d37dd2` |
| S5-06 | Done — FE mock scope | Added `features/playbooks/{model,data,components}` contextual manager: six synthetic global presets, seven required editable sections, immutable draft versions/diff/history, grounded confirmed-finding/missed-bug proposal sources and exact-version regression request/report states. Ordinary completion is not a trigger; missing/degraded/incomparable comparisons are not pass. Reports contain no numeric benchmark claims and explicitly say no tests executed. Target architecture notes are separate and unavailable without verified org/target/commit metadata; no memory guessed. Grouped new context entries under Target tools to preserve desktop space/focus return. One useful proposal/regression test authored (not run); whitespace review passed. **BE blockers:** real skill/proposal/regression/architecture-note DTOs, reports and governance persistence. No real skill activation yet. | `e5d05db` |
| S5-07 | Done — FE mock scope | Added explicit activation-review request and different-person approve/reject flow; binds proposal target, immutable content ID, current revision, request ID and non-degraded comparable report. Missing/degraded report, author/requester self-review, stale report/version and reused decision fail closed in Demo controller. Reviewer affirmation/reason reset per actor/content revision, preserve decision audit history, and activate only the approved Demo version; other skills and real worker profiles untouched. Pending duplicates are scoped by subject/version. One compact critical activation test authored (not run); whitespace/static checks only. **BE blockers:** authenticated separate humans, actual governance/consumption/audit and runtime skill propagation. Changing Demo persona is not real four-eyes verification or a real account privilege change. | `92abf34` |
| S6-01 | Done — FE mock scope | Added per-finding branch/Incident/worktree/artifact/approval records, nested cursor projection and visible-only isolation conflict detection. Evidence shows independent A approval-wait vs B failure, unavailable real PRs and deployment not inferred. Explicit Add two-branch remediation Demo preserves original fixtures/current selection and does not rewrite completed discovery. New second finding/verifier is born at its recorded cursor (no future refs leaked). Two useful projection/isolation tests authored, not run; whitespace passed. **BE blockers:** actual branch/artifact/approval identities and authorized navigation; no real worktree, approval or PR is created. | `e4e44d9` |
| S6-02 | Done — FE mock scope | Added cursor-safe root-cause→patch-author→regression-writer lineage for each sample branch, shared persistent Demo Blue owner ID across six logical sessions, scoped session focus and public-context-only task labels. No physical Chibi or real worker state added. Extended graph positions only for >5 sessions so multi-stage sample does not fall down a 980px hardcoded tail; original five-node positions preserved. Scalar event session refs also omit known-future IDs. One focused ownership/lineage/layout case authored, not run; whitespace passed. **BE blockers:** actual authorized ownerWorkerId/session lineage and private-context redaction contracts. Demo owner has no guessed production worker/profile binding. | `4fa4d24` |
| S6-03 | Done — FE mock scope | Added allowlisted/redacted diff summary, functional regression, recorded G1–G7 Trust and permitted held-out summary payloads with nested time projection. G3 private detail/extra fields are omitted; missing summary is not failed. Verified-fix display requires supplied verified verdict, complete seven gates and exact finding/patch/regression provenance, separate from approval/PR/merge/deployment. Dedicated per-campaign artifact focus/inspector, explicit handoff refs, unavailable-at-cursor behavior and no cross-branch candidate widening. Three compact projection/privacy/completeness/focus cases authored (not run); whitespace passed. **BE blockers:** real artifact DTO parsing, server-side private-data redaction, diff digests/ownership/ACL and artifact APIs. Demo reports do not represent executed tests or real fixes. | `428e0c6` |
| S6-04 | Done — FE mock scope | Added cursor-safe branch publication/staging-canary metadata and trunk/branch timeline with rejection, expiry, fresh pending request and patch-version retry. Separate lifecycle Demo shows B fixed then staging rollback while A independently awaits approval; completed discovery never rewrites. Verified-fix banner treats failed/reverted branches as historical. PR renderer accepts only supplied safe GitHub URLs from server records with resolved authorized Incident context; Demo has no PR URLs. Merge never implies deployment or containment removal. Two concise lifecycle/URL cases authored (not run); whitespace passed. **BE blockers:** actual publication/rollout/approval identities and scope; no real approvals, pushes, canaries, PRs or deployments occurred. | `30b1859` |
| S6-05 | Done — FE mock scope | Added per-campaign observation-only Follow Live opt-in, latest/followed/lock record markers, manual focus/view/seek/Inspector locking and new-activity notice without automatic view switching. Follow only uses explicit cursor-visible entity refs, never actor names or unrelated fallback; unknown subject preserves prior focus. Source not ready suspends following; controls never call action port. Default remains manual to preserve existing selection behavior. Two compact reducer/selector cases authored (not run); whitespace passed. Browser focus/lock/source transitions deferred to S7-06. | `e38f0e6` |
| S6-06 | Done — FE mock scope | Communication opens read-only recorded handoff dialogs, grouping only explicit source thread IDs (otherwise one supplied record, never invented conversation). Cursor-scoped artifact previews stay inside dialog, preserve underlying view/cursor/focus and return to thread; existing modal restores opening control. Opening thread locks Follow Live. Added persistent per-branch Blue lineage disclosure alongside existing agent/attempt groups, and keyed Campaign detail to prevent cross-campaign local form/thread leakage. Two focused grouping/cursor/disclosure cases authored, not run; whitespace passed. **BE blocker:** actual public thread/handoff DTOs and authorized artifact mapping; no private reasoning or real chat command integration claimed. | `09d4fb8` |
| S6-07 | Done — FE mock scope | Added single cancellable observation clock (900ms records), explicit Replay from start/Play/Pause, record/visible-phase/visible-branch seek and existing newer-record awareness. Newer record labels hide future details; phase/branch metadata is cursor-visible only. Playback stops at end/manual seek/view change/Live/source loss/document hidden/modal open/unmount and does not auto-resume; no action port. Clock survives StrictMode effect cleanup without duplicate timers. Existing paused cursor is not moved by new records. One focused fake-timer lifecycle case authored (not run); whitespace passed. Final browser needs timer/tab exit/keyboard/reduced-motion checks. | `1e2f39c` |
| S6-08 | Done — FE mock scope | Added exact ownerWorkerId join and visibly Demo-only Office session/count/task overlay, including unknown-owner exclusions and unavailable active counts when source not ready. Explicit session entry switches Office→Swarm and focuses its scoped Campaign/session at latest record. Wrapper reads observation source; no real worker/Incident activity store updates, no extra Chibi and Campus still unmounts while Campaign is open. One focused identity/destination case authored, not run; whitespace passed. **BE blockers:** actual worker IDs/authorized task stream and real roster badges; demo owner never aliases a role/model/PID or guessed production profile. | `696a23d` |
| S6-09 | Done — FE mock scope | Added exact org/target/Incident/Campaign backlink resolver and existing Incident Command entry. Missing/unretained/foreign/Demo mappings disable the button with an explanation, never fall back to another Campaign. Host navigation is an injected internal-ID port (no guessed URL). One scoped resolver case authored (not run); whitespace passed. **BE blocker:** actual Incident DTO has no authorized Campaign reference/source adapter, so the live Incident entry is intentionally not connected, not silently bound to demo state. Add IncidentCommandPage.tsx to final targeted lint. | `e7754ca` |
| S7-01 | Done — FE mock scope | Added Zod-consumed B1–B5 report shape, provenance and bounded validation with safe errors, unknown-vs-zero rate helper; contextual read-only Benchmark dialog defaults real report unavailable with explicit synthetic opt-in. No run endpoint, upload/worker mutation or official numbers fabricated. One focused boundary case authored, not run; whitespace passed. Actual report source/DTO contract remains unavailable. | `d9a3691` |
| S7-02 | Done — FE mock scope | B1 target/tier recall/precision with explicit denominators and B2 four-state actual/predicted confusion + separately missed exploitable; partial cells unknown, explicit zero preserved. Reject duplicate confusion cells. Clearly synthetic sample values exercise rendering, not evaluation/KPI evidence. One SSR case authored (not run), whitespace checked. | `f726def` |
| S7-03 | Done — FE mock scope | B3 supplied protocol-variant false-confirmation rows, B4 verified fix/held-out bypass/functional preservation and B5 before/after FP with comparable-conditions/recall preservation. Unknown denominator remains unavailable; no improvement conclusion from incomparable feedback, no activation inferred. Sample values prominently synthetic. One focused SSR case authored (not run); whitespace checked. | `be2179a` |
| S7-04 | Done — FE mock scope | Render supplied suite/report/answer-key/commit/model/budget/split/runs/provider conditions, zero-preserving cost/time and supplied Wilson 95% intervals (no FE computation). Visible limitations for <3/unknown runs, <2 providers, missing conditions/provenance; no statistical-significance or headline claim. One compact provenance SSR case authored (not run); whitespace passed. | `6f06206` |
| S7-05 | Blocked: real contracts absent | Re-inspected backend/src/api and backend/src/contracts at final implementation: only watchdog maxCampaignsPerTick and legacy containment-playbook wording matched, no finalized Campaign source/transport, assessment, governance action/ack, skill/report or Incident campaign mapping DTO/routes. Authoritative adapters cannot be honestly implemented against guessed endpoints. FE seams/demo/unavailable states remain; no BE changes or empty completion commit. Proceed S7-06 independent final QA. | No empty commit |
| S7-06 | Done — FE mock scope | Final closure b40687c2b exit 0 after last source edit: typecheck, **49 files / 249 tests**, build (**2,502 modules**), targeted ESLint 0 errors/warnings, whitespace passed. Desktop final b45599522 passed new S4–S7 workflows, 10 advisory/impact cases and S3-06–09; bf528ef68 passed S2/S3-03–05. All completed desktop cases: 1440×900, 0 horizontal overflow/page or console errors/API mutations. Final Blackboard visual correction measured/rechecked separately. Exact corrections/limits below; no real BE/SSE/IAM/security-engine/PR/activation/deployment/benchmark verification claimed. | This local `[S7-06]` task commit |

### Final FE verification checkpoint — S7-06

- **Scope:** all independent authorized FE tasks completed; S7-05 remains **Blocked**, not done. Earlier task-row phrases such as “authored, not run” describe implementation time. Their final mock/presentation checks are covered by this checkpoint; they do not become real integration/security attestations.
- **Final source check:** `b40687c2b` exit `0`, after all source/CSS changes: frontend typecheck; 49 test files / 249 tests; Vite build (2,502 modules); targeted ESLint across campaigns/playbooks/benchmarks, Office wrapper, Incident EvidenceBlock and IncidentCommandPage (`--max-warnings=0`); whitespace. No full-repository lint or backend test rerun claimed.
- **Desktop browser:** `b45599522` exit `0`: steering viewer/pending/ack/stale/failure/cancel; finding feedback; immutable invariant/review/freeze/edit; reference-only RoE; missed-bug report without Campaign/Incident history; missing/degraded report and independent skill review; B1–B5 unavailable/Demo/provenance; independent branches/artifacts/thread; replay pause/play and focus lock; exact-ID worker badge/Office→Swarm. Also 10 advisory outcomes, History filters, inner Evidence scroll, and S3-06–09 regression. S2 and S3-03–05 passed in `bf528ef68` before its later setup network interruption. These are synthetic frontend cases, not real worker/server verification.
- **Results:** completed desktop scenarios at **1440×900** reported **0px horizontal overflow**, **0 page/console errors**, **0 API mutations**. Existing keyboard/reduced-motion/focus/source-state regression is retained. Clock end/source loss/hidden document/disposal is covered by fake-timer tests; actual SSE gap/dedup/reconnect remains blocked.
- **Final-phase fixes:** pure helper moved out of TSX for Fast Refresh lint; playback controls limited to Replay; Replay commands locked even at latest cursor; inactive/unknown targets denied; stale acknowledgements require explicit refresh/review; stable accessible select/textarea names; worker activity follows session lifetime, not discovery status; separate focus/new-record notice classes. Blackboard was visually clipped at short desktop height: now one bounded internal scroll; measured board bottom 733.31px inside panel bottom 734.31px and clicked its last observation successfully with no overflow/errors.
- **Honest intermediate failures:** initial CLI stopped at one lint warning; browser uncovered accessibility issues, two strict test-locator ambiguities and one transient `ERR_NETWORK_CHANGED` reload. Scoped fixes/recovery and final results above supersede those failures. Verification stayed in the final S7-06 phase, not a repeated per-task full-test ritual.
- **Preservation/publication:** all **34 existing PR evidence files byte-identical**, no new repository PR evidence, screenshots, report files or PR write-up. Temporary diagnostics only under `/tmp` and harness task logs. No backend changes, real API mutations, push, PR, merge, deployment, history rewrite or delegated agent work. Preserve unstaged AGENTS PayMesh edits, untracked skills and prior Step 2 evidence.
- **Still not real:** authenticated capabilities, two actual reviewers, command audit/ack/stopped-state stream, real invariant operationalizer/RoE enforcement/skill propagation, authorized artifact ACL/redaction, actual worker ownership, Incident Campaign links, report DTO/source and real protocol benchmarks. Missing mappings stay unavailable rather than guessed or silently routed through legacy endpoints.
- **Next:** inspect the final local `[S7-06]` commit and user review/BE contract handoff. Do not redo completed FE work or publish automatically. On BE delivery, re-open only S7-05 against actual DTO/routes and repeat appropriate real integration/security checks.


If a task requires a genuine design/safety decision, record the exact blocker and question. Continue other independent FE tasks when safe; do not silently skip dependencies or mark blocked work done.

### Post-implementation verification — 2026-11-30

- **Request/scope:** freshly retest all completed FE surfaces with no Campaign BE, repair discovered errors, commit and push the existing feature branch. S7-05 remains blocked. Do not add BE routes or claim real E2E, server IAM, actual reviewers, sandbox/security verdicts or official benchmark results.
- **Initial fresh checks:** `b235e357e` exit 0: frontend typecheck, **49 files / 249 tests**, production build (**2,502 modules**) and all feature/Office/Incident targeted lint with `--max-warnings=0`. `bce273458` exit 0: production-preview desktop MCP replayed S2, S3-03–09, S4–S7 workflows and all ten advisory scenarios. No horizontal overflow, page/console errors or API mutations; existing PR evidence unchanged.
- **Defect 1:** missed-bug command validation accepted evidence before `availableAt`, and pending target-only reports did not revalidate evidence if history disappeared. New unit regression failed against the original command implementation (acknowledged instead of denied). The same visibility/payload check now runs on submission and completion. Reports without evidence still work with an empty Campaign history; no actual finding/Incident is created.
- **Defect 2:** the invariant review checkbox/reason could carry from Demo engineer A to B. A dedicated desktop test reproduced this before the fix. Review form state now binds to actor, immutable version ID and revision, matching the existing Playbook review pattern; the next reviewer must supply their own acknowledgement/reason. Business-intent editing and explicit reload invalidate the local review input.
- **Final recheck:** `bf54604f6` exit **0**, after both fixes: frontend typecheck, **49 files / 250 tests**, production build (**2,502 modules**), targeted lint (`--max-warnings=0`) and whitespace. All ten prior desktop scenario groups reran successfully on the new production build, plus dedicated reviewer-identity isolation and pending-report evidence/double-submit/failure/input-preservation/retry checks. Main scenarios retained zero overflow/page/console errors/API mutations; new negative-path tests passed and independent review/freeze plus evidence-free report retry remained usable. Separate **full frontend `npm run lint` also passed after the fixes**. Two temporary Swarm/Evidence screenshots were opened and visually reviewed; no repository evidence was created. Publication diff credential-pattern scan found zero private keys/GitHub tokens/AWS access keys/live API keys (pattern scan only, not a comprehensive security audit). Existing Vite config-loader/large-chunk and Node localStorage warnings remain; they are not suppressed.
- **Preservation/security:** no new PR evidence files or screenshots in the repository; diagnostics/scripts remain under `/tmp`. Preserve old evidence, untracked skills and inherited AGENTS PayMesh/roadmap edits outside this commit. No real API mutations, PR creation, merge or deployment authorized. Final verification succeeded; selectively commit these fixes/checkpoints and push only this feature branch, then verify remote HEAD parity. Historical task commits remain intact; no force-push or history rewrite. Backend tests/live integration are not run because this request is FE-only and actual Campaign BE is missing.

### UI Streamlining & PR Preparation — 2026-11-30

- **Streamlining:** Removed misplaced `playbooks/` and `benchmarks/` directories, `Tools` modals (`PlaybookManager`, `TargetSecuritySettings`, `BenchmarkReportViewer`, `MissedBugReporter`), QA `CommandSimulationControls`, `SessionSteering`, `FindingFeedback`, `RemediationBranches`, duplicate `Execution`/`Replay`/`History` views, and repetitive disclaimer copy. Consolidated `CampaignWorkspace` to 2 perspectives (`Swarm`, `Findings & Evidence`), 3 right-inspector tabs (`Activity`, `Board`, `Coverage`), and 1 unified bottom `Timeline` scrubber with `Play/Pause` playback.
- **Verification:** `npm run typecheck` (`0` errors), `npm test` (`40/40` files, `218/218` tests), `eslint --max-warnings=0` (`0` errors/warnings), `npm run build` (`2,463` modules), and Playwright MCP `1440×900` (`0px` overflow, `0` page/console errors, `0` API mutations) with 6 screenshots + `PR.md` saved in `docs/pr-evidence/live-campaign-workspace/`.

### Recovery and final reporting

- Failed check: inspect exact output, fix scoped issue, rerun after final edit. Do not quote pre-fix results as final. Distinguish a bad mock from a product bug.
- MCP unavailable: inspect/fix owned setup or record the precise validation blocker; do not invent browser success. Avoid spending the whole run regenerating PR artifacts.
- Missing BE: finish the specified simulation/unavailable UI, record missing contracts and continue independent FE tasks. A real integration blocker is not permission to change BE or use production credentials.
- Commit failure: preserve index/WIP, report/fix it; do not reset unrelated edits. Remote push is not attempted unless separately requested.
- Context/budget limit: update this plan with current task, staged/unstaged files, checks, last local commit and exact next action before ending. "Run all" is not permission to omit work or falsely claim completion.
- Ask only for a genuinely blocking ambiguity/security decision; no repeated "OK to continue?" after successful tasks.
- At the end, summarize completed task IDs + local commits + checks + remaining BE/blockers. Do not create PR evidence or a PR as a finishing ritual.
- When the user later explicitly requests PR preparation/opening, then gather consolidated current evidence; do not reuse historic captures as if they prove the final UI.

## 16. One-prompt continuous execution instructions

```text
Read AGENTS.md and the entire docs/plans/2026-11-29-live-campaign-frontend.md in chunks.
Continue on feat/live-campaign-workspace and complete all remaining authorized FE tasks
sequentially; do not stop for user UI approval between tasks. This instruction supersedes
the old per-step review/commit-push gates, not application IAM or security approval rules.

Inspect status/history first. Step 1 is published at b72610a. Desktop-only policy fe52ab1
and S2-close 545b61a are local commits. S3 through S7-04 independent FE implementation
is already committed, including campaign folder organization af8ee15. Do NOT redo these
tasks or rebuild Step 2. S7-05 real BE integration is contract-blocked (see ledger).
Final S7-06 checks passed: b40687c2b (49 files/249 tests, typecheck/build/targeted lint),
b45599522 (desktop workflow checks); see final checkpoint. The local [S7-06] commit closes
FE-mock verification. Report it rather than rebuilding or rerunning completed tasks.
Re-open S7-05 only when actual BE contracts exist or the user explicitly changes scope.
Preserve unrelated PayMesh AGENTS edits, skills and old PR evidence completely unstaged.

Only execute genuinely remaining/unverified work according to the ledger.
For EACH remaining task: implement, add only useful focused tests, update this plan,
make ONE local commit whose subject includes its task ID, then continue immediately.
LATEST TESTING POLICY: only necessary small risk-based spot checks during implementation.
Do NOT repeat full typecheck/tests/build/lint/browser chains per task. After implementing
all remaining tasks, run ONE comprehensive final verification round at S7-06. Mark interim
tasks Implemented — final QA pending; never claim unrun checks passed.
Do not merge all tasks into one commit or make empty commits for blocked work.

No new PR evidence, screenshot bundles, browser-check JSON, evidence README or PR write-up
during execution. Preserve existing evidence without staging it. Only update the plan
for task progress/results; collect consolidated evidence later when I request a PR.
Temporary browser diagnostics are fine; do not fake validation.

FE can use clearly labeled simulated data/actions until BE supplies actual contracts.
Record real-integration blockers honestly and continue independent FE work; do not change
BE, weaken IAM/Red-Blue/held-out boundaries, infer real verdicts or fabricate PR/benchmark data.
Desktop only at 1440x900. No new mobile/tablet work. No main/develop/production changes.

Only local commits are authorized. Do NOT push, open a PR, merge, deploy, rewrite history
or delegate unless I separately authorize it. Ask only for a genuine blocking design
or safety decision, not routine task/UI acceptance.
Finish with completed task IDs, commit list, actual checks and remaining blockers.
If context ends first, update this plan with the exact next task so the next run can resume.
```
