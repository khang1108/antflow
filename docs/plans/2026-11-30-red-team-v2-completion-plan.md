# Red Team v2 — Completion Plan (multi-service systems, LLM judge, remaining spec gaps)

Date: 2026-11-30 · Branch: `feature/red-team-v2` · Spec: [`../red-team-engine-design.md`](../red-team-engine-design.md)
(§14 approved 2026-11-30).

Working rules for this plan (agreed project conventions):

- Implement the spec as written; any deviation is raised with the user first, never taken silently.
- Unit tests only for **security and state invariants**; everything else is covered by typecheck +
  build. Existing tests stay green (tests of deleted modules are deleted with them).
- No smoke/E2E scripts and no in-repo targets. The user verifies end to end with real credentials;
  each phase ends with a manual-check list.
- Each phase: backend `typecheck` + `test` + `build`; frontend `typecheck` + `lint` (touched files) +
  `test` + `build` when touched; AGENTS.md §8 checkpoint updated.

---

## Phase 0 — Quota and observability first (needed before any further E2E)

| # | Task | Files |
| :- | :--- | :--- |
| 0.1 | Record every campaign/judge/engagement agent run in `cost_records` (role = agent name, worker id, model, input/output tokens, USD). Per-worker cost on Response Team attributes agent runs to the owner worker. | `targetCampaign.ts` (`onAgentTrace`), `integrations/llm/costRecorder.ts`, `telemetry.service.ts` |
| 0.2 | Campaign step budget configurable: `ANTFLOW_CAMPAIGN_STEP_BUDGET` (default 160) instead of the hard-coded 400. | `core/config/env.ts`, `campaign.repository.ts`, `container.ts` |
| 0.3 | One audit per **system** at a time (409); global cap `ANTFLOW_MAX_CONCURRENT_CAMPAIGNS` (default 1) queues further campaigns instead of running them in parallel. | `audits.service.ts`, `core/queue` |

Invariant tests: budget is never exceeded; a second campaign on the same system is refused.

## Phase 1 — Systems (spec §14.3, §14.10)

| # | Task | Files |
| :- | :--- | :--- |
| 1.1 | `contracts/system.ts`: `SystemMember`, `SystemSnapshot`, override schema. | new |
| 1.2 | `systemDerivation.ts`: connected components over `crossServiceLinks` (undirected), stable id `sys-<hash(sorted targetIds)>`, admin overrides (split/merge, never adds a non-onboarded target), max 8 members (explicit error). | `platform/systems/` |
| 1.3 | Migration `0011_systems.sql`: `system_overrides`; targets `encrypted_system_env_text`, `system_env_keys_json`; campaigns `system_id`, `members_json`; findings `system_id`, `entry_service_id`, `entry_exposure`, `fix_target_id`; `judge_sessions`. Drizzle schema updated. | `db/` |
| 1.4 | Target config accepts `systemEnvText` (vaulted, redacted like `.env`). | `targetOnboarding.service.ts`, `targets-intel.routes.ts` |
| 1.5 | `GET /security/systems`, `GET /security/systems/:id`, `PUT /security/systems/overrides` (org_admin). | `api/v1/security/systems.routes.ts` |

Invariant tests: derivation is deterministic and stable; override cannot add an unknown target;
>8 members refused; overlay secrets never returned by the API.

## Phase 2 — Internal-network sandbox (spec §14.4, §14.5, §14.11)

| # | Task | Files |
| :- | :--- | :--- |
| 2.1 | `systemNetwork.ts`: create `docker network create --internal antflow-sys-<random>` (harness-generated name, validated pattern), remove on teardown, sweep orphans on boot. | `engine/sandbox/` |
| 2.2 | `buildDockerRunArgs` accepts `internalNetwork` + `aliases` (validated; mutually exclusive with `joinNetworkOf`; never host/bridge networks). | `dockerSandbox.ts` |
| 2.3 | Alias derivation: URL-valued env vars of every member (`.env` + overlay) → fleet link producer/consumer → alias host → consumer; `ANTFLOW_ALIAS_<HOST>` overlay pin; unresolved hosts reported. | `systemNetwork.ts` |
| 2.4 | `systemInstance.ts`: boot every member (own image, own env file = `.env` + overlay, own port, aliases), readiness on every member's health path (fail with redacted log tail), probe runner joins the internal network, teardown idempotent. Exploration instance = one per campaign; judge instance = one fresh per candidate. | `workforce/harness/campaign/` |
| 2.5 | Single-target = system of one through the same path (internal network with one member). | same |

Invariant tests: argv always contains `--internal`-created network only, never `host`/`bridge`;
network names from tool input are rejected; each member receives only its own env file; redactor
covers the union of all members' secrets.

## Phase 3 — Campaign on systems (spec §14.6)

| # | Task | Files |
| :- | :--- | :--- |
| 3.1 | Campaign keyed by `systemId` + frozen `members` snapshot; audits accept `systemId` (a `targetId` resolves to its system); scheduler dedupes per system. | `campaign.repository.ts`, `targetCampaign.ts`, `audits.service.ts`, `auditScheduler.job.ts` |
| 3.2 | Agents get the fleet view: member graphs + links + attack paths + trust gaps. `read_file_slice` / `search_code` take `service`. | `tools.ts`, `campaignTools.ts` |
| 3.3 | `sandbox_http_probe` requires `service` (member targetId) and routes to its alias/port. | `campaignTools.ts`, `sandboxLifecycle.ts` |
| 3.4 | `PrincipalRecipe.service`; recipes computed from that member's env only. | `contracts/principalRecipe.ts`, `harness/principals.ts` |
| 3.5 | Coverage per member + system; `cross-service-trust` playbook (`applies_when`: attack path or trust gap). Scope report per member incl. links exercised / never exercised. | `playbooks/`, `cellCoverage.ts`, `campaignRunner.ts` |
| 3.6 | Advisory step 4 runs on the affected target's system. | `advisoryChain.ts` |

## Phase 4 — LLM judge replaces the deterministic Arbiter (spec §14.7)

| # | Task | Files |
| :- | :--- | :--- |
| 4.1 | `evidenceRecorder.ts`: every judge request/response stored with an id, service, timestamp (redacted). | new |
| 4.2 | `arbiter-judge.md` (owner Arbiter, `effort: medium`): sees claim + criteria + invariants + code/graph; never Red transcript/notes/probe results; tools: `query_code_graph`, `read_file_slice`, `sandbox_http_probe` (judge instance), `submit_verdict`. Prompt includes §7.1 examples. | `agents/red/` |
| 4.3 | `judge.ts`: boot a fresh judge instance per candidate, run the judge, enforce the boundary (`confirmed` needs ≥1 cited PoC replay + ≥1 cited control from this session, else `needs_more_evidence`), persist `judge_sessions`, write severity facts + entry exposure. | new |
| 4.4 | Campaign `confirmCandidate` → judge. Candidate statuses map 1:1 to verdicts. | `targetCampaign.ts`, `campaignRunner.ts` |
| 4.5 | Delete `differentialOracle.ts`, `controlDerivation.ts`, `adaptiveControls`, `invariants.ts` (+ operationalizer agent, service, routes `operationalize`/`review`), playbook `controls` as executable config (kept as text), `variant-adversary` + held-out store + `trustGate.ts`. Business invariants: declare/list/delete only, passed verbatim to judge and hunters. | `roles/arbiter/`, `workflow/campaign/businessInvariants.*`, `api/v1/security/campaigns.routes.ts`, migrations untouched |
| 4.6 | UI hint on the Arbiter worker: prefer a different model family than Red Team Operator. | `features/worker-profile` |

Invariant tests: the judge's tool set and prompt never contain Red transcript/notes; a `confirmed`
verdict without both citation kinds is downgraded; citations to request ids from another session
are rejected.

## Phase 5 — Finding → fix on the whole system (spec §14.8)

| # | Task | Files |
| :- | :--- | :--- |
| 5.1 | Findings carry `systemId`, `entryServiceId`, `entryExposure`, `fixTargetId`; incident opened per confirmed candidate with these. | `contracts/incident.ts`, incident repo, `03-campaign.step.ts` |
| 5.2 | `root-cause-analyst` proposes `fixTargetId` (member of the system); worktree created in that repo. | `blueTeam.ts`, `05-engagement.step.ts` |
| 5.3 | Verification: fix repo test suite (deterministic) + judge `fixed` session on a fresh system with the patched member + unchanged staging canary. Engagement loop rounds keep `patch-breaker` as Red's re-attack. `patch-strategy-improver` trigger = judge found a bypass. | `engagementLoop.ts`, `06-rollout.step.ts`, `skillImprovement.service.ts` |
| 5.4 | Draft PR to the `fixTargetId` repo, body lists system, entry path and every member commit SHA. | `githubPublisher.ts`, `incidentPipeline.ts` |

Invariant tests: publish refuses a finding without a judge `fixed` verdict citing recorded requests;
`fixTargetId` must be a member of the finding's system.

## Phase 6 — Remaining spec gaps (§5, §8, §10, §11.2, §13)

| # | Gap | Task |
| :- | :--- | :--- |
| 6.1 | Playbooks §5.1 | `api5-bfla`, `api3-bopla`, `api2-broken-auth` playbook files (OWASP/WSTG basis, applies_when, matrix, techniques, oracle/control as judge criteria). |
| 6.2 | Agents §3.3 | `input-parser-hunter`, `logic-hunter`, `impact-analyst` agent files; spawnable by `red-lead`. |
| 6.3 | Impact §8 | `impactModel.ts`: severity computed from measured facts (auth required, success rate, money delta, exposed field classes via PII detectors, affected routes/services, entry exposure); `impact-analyst` writes facts, code computes severity. |
| 6.4 | Agent `output:` §4 | Frontmatter `output` = registered Zod schema name; final output validated. |
| 6.5 | Rules of engagement §10 row 2 | Per target: in/out-of-scope routes, rate limit, intensity, fallback test accounts (vaulted). Enforced in `sandbox_http_probe` and the judge's probe; out-of-scope request refused with a reason. |
| 6.6 | Live steering §10 row 4 | `POST /campaigns/:id/hints` (authenticated human guidance entry), `POST /campaigns/:id/pause|resume|stop`, per-agent stop; runner checks state between steps. Hints never relax guardrails. |
| 6.7 | Governance §10.1 | Role `security_engineer`; activation of playbook versions, skill versions and suppression rules needs a second person via `ApprovalRequest` (proposer ≠ approver), `AuditEvent` on every change. |
| 6.8 | Feedback §10 row 1 | False-positive verdict → proposed suppression rule (needs 4-eyes activation) + red counterexample added to the target's notes; feedback text redacted before any prompt. |
| 6.9 | Playbook versions §10 row 5 | DB-stored playbook versions (shipped file = v1), edit/propose/activate with 4-eyes; campaigns use the active version. **Regression before activation has no runner** because the in-repo benchmark was removed (§11 status note); the UI shows "regression: not available" and activation still needs the second approver. |
| 6.10 | Flow C §13 | Runtime anomaly verdict and the contextual watchdog start a focused campaign on the target's system (playbook chosen by anomaly kind) instead of opening an incident first; incident only on judge confirmation. |
| 6.11 | T2 tier §11.2 | `language: other` with a runnable container no longer forces `unsupported_runtime`; graph-less campaign: surface from OpenAPI if present, else live crawling; every source reading cross-checked by a live request. |
| 6.12 | Org-wide campaigns | `GET /security/campaigns` (filter target/system/kind/status), agent catalog `GET /security/agents`, playbook catalog `GET /security/playbooks`, structured agent runs/principals/hypotheses in `GET /campaigns/:id`, campaign ↔ audit run link. |

## Phase 7 — Frontend

| # | Task |
| :- | :--- |
| 7.1 | `features/campaigns/`: sidebar entry, list (system, kind, status, budget, cost), detail: members, agent tree under red-lead (owner worker, model, effort, steps, tokens, stop reason), blackboard, candidates with judge verdict + cited evidence, scope per member, steering (hint, pause/resume/stop). Polls while running. |
| 7.2 | Repositories: system badge per repo, "System .env overlay" field in the config modal, systems panel with override (split/merge). |
| 7.3 | Signal Sources: start audit per system. |
| 7.4 | Incidents: entry service, exposure, fix repo, judge verdicts, feedback (TP/FP/accepted risk/duplicate). |
| 7.5 | Target settings: rules of engagement editor, invariants (declare/delete only), fallback test accounts. |
| 7.6 | Playbooks page: versions, propose/edit, activation requests; skill versions and suppression rules in Approvals. |
| 7.7 | Response Team: per-agent cost under the owner worker; Arbiter model-family hint. |
| 7.8 | Remove stale UI: invariant "operationalize/review", Trust Gate G1–G7 panels, held-out variant views. |

## Phase 8 — Docs and handoff

- `AGENTS.md` §8, `CLAUDE.md`, `backend/README.md`, `workflow/README.md`, `docs/red-team-v2-ui-handoff.md`
  updated to the built state; diagrams that show the deterministic Arbiter marked superseded.

---

## Manual checks for the user (real credentials)

1. Restart the E2E stack; on Repositories the three PayMesh repos show one system "PayMesh".
2. Set the system `.env` overlay `PAYMESH_OFFLINE_MESH=0` on each repo.
3. Start one audit on the PayMesh system; the campaign view shows 3 members booted, aliases resolved
   (`paymesh-ledger.internal`, `paymesh-partner-hub.internal`), agents running at `low`/`medium`.
4. Watch cost per agent on the campaign and on Response Team.
5. For any candidate: judge verdict, its cited requests, and that it never quotes Red's notes.
6. For a confirmed finding: incident shows entry service + exposure + fix repo; Blue patches that
   repo; the judge's `fixed` session and repo tests are visible before the Draft PR.
7. Send a hint and pause/resume a running campaign.
8. Mark a finding false positive → a suppression rule awaits a second approver.
