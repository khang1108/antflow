# Handoff — Agents, not workers (2026-12-02)

> **Status: complete.** Backend `9443da1`, frontend `d0568c7`, docs/PRD in the following commit. Deviations are recorded in the spec §9. Remaining: the user's real PayMesh E2E (spec §8 step 7). The rest of this file is the mid-work snapshot and is kept for reference only.

Spec: [`2026-12-02-agents-not-workers.md`](2026-12-02-agents-not-workers.md) (approved by the user, D1–D5 + Q1–Q4).
Branch: `feat/live-campaign-workspace` (PR #38). **Nothing of this change is committed yet** — all work is in the working tree.
Commit rules: no `Co-Authored-By` trailer; never stage `thirdparty/`, `.vscode/`, `docs/reviews/`, `.playwright-mcp/`, `antflow-source-docs-config-*.zip`.
Do not touch the E2E stack running on ports 4410/4473 (background tasks bnpqdt5ws, bsujfz0it, blu835e33).

## 1. Status by spec §8 step

| Step | State |
|---|---|
| 1 Agents/teams (markdown, `team`, new agents) | done |
| 2 `agent_settings` (table, repo, service, routes) | done; routes wired in `api/v1/router.ts` |
| 3 Permissions (allowlist + hard denies) | done (`workforce/harness/agentPermissions.ts`) |
| 4 Rekey approvals/audit/events to incident, drop Assignment/WorkSession | done (migrations 0017/0018, schema, repos, services) |
| 5 Delete `platform/workers` | done (`git rm`: `platform/workers/*`, `api/v1/workers.routes.ts`, `workforce/registry.ts`, `workforce/profile.ts`, `workforce/roles/*/profile.ts`; org-created provisioning hook removed from `auth.service.ts`) |
| — Backend tests | **in progress** (see §3) |
| — Spec §6 invariant tests | not started |
| 6 Frontend | not started |
| 7 Docs / PRD | not started |

`npx tsc --noEmit` in `backend/`: **all production code compiles**. The only remaining errors are in the test files listed in §3. `npm test` and `npm run build` have **not** been run since the change.

## 2. What changed (backend)

- **Agents.** `workforce/agents/<team>/*.md`, teams `red|blue|arbiter|intel` (`contracts/playbook.ts`: `AGENT_TEAMS`, `agentTeamSchema`; `owner_worker` removed; `tools` defaults to `[]`; stage adds `review`, `signal`).
  Moved: `red/arbiter-judge.md → arbiter/`, `red/advisory-analyst.md → intel/`.
  New: `arbiter/gatekeeper-reviewer.md`, `blue/containment-reviewer.md`, `intel/threat-intel-digest.md`, `intel/anomaly-triage.md` (bodies are the former SYSTEM_PROMPTs + JD rules).
  JD rules that were used at runtime were moved into "Boundaries" sections of `blue/patch-author.md`, `blue/regression-writer.md`, `blue/root-cause-analyst.md`, `red/patch-breaker.md`.
  `definitions/agents.ts`: `shippedAgents()` (cached), `requireAgent(name, stage?)`, load-time `assertWithinTeamCeiling`.
- **Permissions** — `workforce/harness/agentPermissions.ts`: `HUMAN_GATED_SCOPES` (push, PR, patch apply, containment apply) never callable; team ceilings (red/arbiter: no worktree write; intel: no worktree write, no sandbox); `TOOL_ACTION_SCOPES`; `assertToolsAllowlisted` at run time; `enforceAgentScope` at call time audits allow + deny as `agent:<name>`. `tools.ts` takes `agent: AgentActor` instead of `workerId` + grant repo.
- **Model/enable settings** — `platform/agents/agentSettings.{repository,schemas,service}.ts`. Resolution: agent override → team → org default provider; effort setting is a ceiling. Disabled ⇒ `AgentDisabledError` (a `ConflictError`). Behaviour on disabled: campaign runner notes and continues; pipeline escalates the incident (`incidentPipeline.ts`); reviews return null; advisory digest uses `intelMode: 'fallback_disabled'`.
  `integrations/llm`: `resolveModel(orgId, selection, effort, ceiling)` replaces `resolveWorkerModel`; `ModelSelection`, `ResolvedModel`, `ModelResolver` in `modelRegistry.ts`.
  Routes: `GET /security/agents` (each agent + effective `setting`), `GET/PUT /security/agent-settings` (org_admin only, audited `agent.settings.updated`).
  Container option `resolveWorkerModel` → `resolveAgentModel?: AgentModelResolver`; container exposes `services.agentSettings`, `repositories.agentSettings`.
- **Data model** (incident-centred):
  - `0017_agent_settings.sql` creates `agent_settings` and copies worker model picks/suspensions (role → team or agent mapping inside the file).
  - `0018_agents_not_workers.sql` rebuilds `security_incidents` (no assignment/session, adds `event_sequence`), `runtime_events` (incident_id NOT NULL), `approval_requests` (incident_id nullable + `requested_by`; unmapped pending → expired), `work_artifacts` (incident_id nullable); drops `audit_events.worker_id`; renames `campaign_agent_runs.worker_id → team`; drops worker/JD/grant/assignment/session/adversary tables.
  - `db/client.ts` migration runner: `PRAGMA foreign_keys=OFF` → `BEGIN IMMEDIATE` → migration → `PRAGMA foreign_key_check` (throws) → COMMIT → FK back on. Needed because dropping parent tables with FKs on would cascade-delete incidents.
  - `incidents.repository.ts`: `appendRuntimeEvent({incidentId})` claims the sequence with one `UPDATE … event_sequence+1 RETURNING`; `listRuntimeEvents(orgId, incidentId, cursor)`; `listWorkArtifactsByIncident`; `createSession/updateSessionStatus` removed. `incidents.service.ts` `open()` no longer needs a worker; `workerId` removed from `openIncidentInputSchema`.
  - Approvals: `githubPublisher.ts` writes `requestedBy: 'system:publisher'`, `containment.service.ts` `'system:containment'`.
  - Contracts: `incidentSummarySchema` drops assignment/session; `approvalGateArtifactSchema.sessionId → incidentId`; `runtimeEventEnvelopeSchema` keyed by `incidentId`; `advisoryReviewArtifactSchema` uses `agent` (default `gatekeeper-reviewer`).
- **Telemetry** (`workflow/signals/runtime/telemetry.{service,schemas}.ts`): `workforceTelemetry` replaced by **`teamTelemetry`** (one row per team: `team, label, openRuns, activeIncidentId/Title, tokens, usd, sandbox`); `recentOperations[].workerSlugs` → **`teams`**. Legacy cost-record roles map to teams via `LEGACY_ROLE_TEAM`; audit feed actor label strips the `agent:`/`system:` prefix. **Breaking for the frontend** (overview page).

## 3. Remaining backend test errors (next thing to do)

Run `cd backend && npx tsc --noEmit -p tsconfig.json 2>&1 | grep '^src'`. Left at handoff:

| File | What to do |
|---|---|
| `workflow/pipeline/05_engagementHarness.test.ts` (L549, 692, 806) | fake `resolveAgentModel` still treats its 2nd arg as a string (`ref.includes(...)`); use `agent.name` |
| `workforce/harness/tools.test.ts` | drop the capabilityGrant import/fake; `workerId` → `agent: { name, team }`; audit fake without `workerId`; approval-gate fixtures `sessionId` → `incidentId`; deny-precedence tests become scope tests (team ceiling / HUMAN_GATED) |
| `workforce/roles/containment-officer/containmentReview.test.ts` | deps are now `{ auditRepository, resolveAgentModel, costRecorder? }`; port is `authorize(ctx, action)` / `explain(ctx, action, data)` — pass the action object, not ids |
| `workforce/roles/security-gatekeeper/gatekeeperReview.test.ts` | deps `{ auditRepository, clock, resolveAgentModel, collectOrgSecrets?, costRecorder?, fleet…, onError? }` (no `worktreesRoot`, workers, grants); artifact field `agent` instead of `workerId`; the "grant revoked" test becomes "agent disabled → null" |
| `integrations/llm/llmProvider.test.ts` | `resolveWorkerModel(orgId, ref, effort)` → `resolveModel(orgId, selection, effort, ceiling)`; drop the `workerProfiles` import |
| `workflow/signals/runtime/telemetry.test.ts` (34) | rewrite assertions to `teamTelemetry` / `recentOperations.teams`; remove `repositories.workers` seeding; seed events/approvals by `incidentId` |

Then run `npm test`, `npm run build`. Small leftovers noticed: `createdOrganization` in `auth.service.ts` (~L289) is now unused; comments in `modelRegistry.ts` (~L90–94) still say "worker".

## 4. Invariant tests to add (spec §6)

1. HUMAN_GATED tools refused at load (`assertWithinTeamCeiling`) and at call (`enforceAgentScope`).
2. Team ceiling violation fails definition load.
3. Tool not in the allowlist refused (`assertToolsAllowlisted`) and a refused scoped call is audited `denied`.
4. Disabled agent/team: never spawned (campaign runner) and the pipeline step escalates.
5. Model resolution order: agent override > team > org default; effort ceiling.
6. Approval single-use per fingerprint, keyed by incident.
7. Migrations 0017/0018 on a pre-change DB: approvals → incidents, agent runs/costs preserved, team mapping, model carry-over, no incident lost (FK-off runner).

## 5. Frontend (spec §5) — not started

- Delete `features/workforce`, `features/worker-profile`, `shared/api/workersApi`, the `response-team` and worker profile routes, worker state in `store/useWorkforceStore.ts` (rename → `useAppStore`), and worker entities in `domain/`.
- Playbooks & agents page: group by team, show effective model / enabled (from `GET /security/agents` `setting`). Catalog field rename `requestedTools → tools`; `ownerWorker` removed.
- Settings → AI models: per-team model/effort/enabled + per-agent override (`PUT /security/agent-settings`, body is a `scopeKind: 'team'|'agent'` union, see `platform/agents/agentSettings.schemas.ts`).
- Office (3D): 4 team rooms reusing the current campus rooms, desks per open agent run.
- Overview: `teamTelemetry`, `recentOperations.teams` (`WorkforceCostPanel.tsx`, `RecentOperationsTable.tsx`, `OverviewPage.tsx`, `overviewTelemetry.test.ts`, `shared/api/telemetryApi.ts`).
- `CampaignAgentRunDto.workerId → team`; advisory review `agent` field; replace worker names in incidents, approvals, overview, repositories, watchdog.
- Verify with `cd frontend && npm run check && npm run build`.

## 6. Docs (spec §8 step 7) — not started

- `AGENTS.md` §4–§6 and §8 checkpoint, `CLAUDE.md` (worker-first section → agents/teams; next migration number is **0019**), `backend/README.md`, `backend/src/workflow/README.md`, `backend/src/workforce/README.md` (still lists `submit_approval_gate` etc.), `docs/diagrams/*`.
- `docs/[SPEC] - General.md` (Vietnamese PRD, Q4).
- Record these deviations in the spec file (all agreed with the user only implicitly, so report them):
  - The audit actor is `agent:<name>` (not an agent_run_id).
  - `approval_requests.requested_by` is text (`system:*`, `legacy:*`).
  - Two migrations (0017 settings + carry-over, 0018 rebuild) instead of one.
  - `runtime_events`/`work_artifacts` were rekeyed too.
  - The FK-off migration runner.
  - JD rules moved into agent markdown ("Boundaries").
  - A disabled agent escalates the incident.
  - `fallback_disabled` intel mode.
  - Telemetry DTO is now per team.

## 7. Finish line

1. Backend: tsc clean → `npm test` → `npm run build` → commit ("refactor: agents, not workers — backend").
2. Frontend: `npm run check` + build → commit.
3. Docs + PRD → commit. Push `origin feat/live-campaign-workspace` (REST API / git credential, never print the token).
4. The user runs a real PayMesh E2E (needs LLM credentials + Docker).
