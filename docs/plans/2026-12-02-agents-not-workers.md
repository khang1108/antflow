# Agents, not workers: retire the DigitalWorker model

Status: agreed, ready to implement · 2026-12-02
Branch: `feat/live-campaign-workspace` (on top of PR #38)
Replaces the locked "worker-first domain model" (`AGENTS.md` §4–§5, `CLAUDE.md` "Worker-first domain model").

## 1. Context

The product is still a 24/7 security response team. At runtime, though, the team is a set of **agents**
(markdown definitions under `backend/src/workforce/agents/`), and the `DigitalWorker` layer around them
adds ceremony without changing behaviour:

| Worker concept | What it does today | Evidence |
|---|---|---|
| JobDescriptionVersion | Nothing at runtime. Never read by the harness or the pipeline; it is only an activation precondition. | no reference outside `platform/workers/*` and `db/schema.ts` |
| Lifecycle `draft → qualifying → active` | Core workers are auto-provisioned active. Only `suspended` has an effect (it blocks campaigns). | `platform/workers/coreWorkers.ts:163` |
| CapabilityGrant / IAM gate | A second permission layer on top of each agent's `tools:` allowlist, reached through `owner_worker → grants`. Its real value is the per-role denies (e.g. Red/Arbiter cannot write a worktree or apply a patch). | `workforce/harness/tools.ts:158`, `workforce/roles/*/profile.ts` |
| `runtimeBindingRef` | Selects the model per role (Opus for red-lead/judge, Sonnet for hunters). | `workflow/campaign/targetCampaign.ts:895` |
| Assignment / WorkSession | Created per incident; WorkSession is the FK that approvals hang off. Agent runs and the incident already record who did what. | `workflow/incident/incidents.service.ts:297`, `integrations/github/githubPublisher.ts:358` |
| Response Team UI, Office desks | Display of the 8 workers. Users never create or delete workers. | `features/workforce`, `features/worker-profile`, `features/office` |

Blue team is already agents (`root-cause-analyst`, `patch-author`, `regression-writer`). Four LLM
calls are still hand-written in role code: Gatekeeper review, Containment review, anomaly Triage and
Threat Intel digest.

## 2. Decisions (agreed 2026-12-02)

| ID | Decision |
|---|---|
| D1 | No `DigitalWorker`. The response team is the set of agents, grouped by **team**. The 24/7 story stays: watchdog, anomaly job and audit scheduler start agents on their own. |
| D2 | Every LLM step is a markdown agent in the one catalog, including the four code-defined calls above. Pipeline code calls an agent by name. |
| D3 | Permissions = each agent's `tools:` allowlist + hard-coded denies in code. Human-gated actions (push, PR, patch apply) can never be called by any agent; they only run through a human-approved `ApprovalRequest`. The grants table is deleted. |
| D4 | Model and effort are set per team in Settings, with an optional per-agent override. |
| D5 | Assignment and WorkSession are deleted. Approvals and audit events point at the incident and the agent run. The 3D office has one room per team; agents with an open run sit at desks in their team room. |

## 3. Target model

```
Organization -> Target / System
  Incident -> Campaign -> AgentRun(s) (agent, team, parentRunId)
           -> ApprovalRequest (incidentId, requestedByRunId) -> WorkArtifact (incl. Draft PR)
           -> AuditEvent (actor = human principal | agent run)
```

### 3.1 Teams

`agentTeamSchema` becomes `red | blue | arbiter | intel`. The team is also the agent's folder
(`workforce/agents/<team>/`) and the unit of model config and kill switch.

| Team | Agents |
|---|---|
| red | red-lead, surface-mapper, threat-modeler, identity-provisioner, authz-prober, state-race-hunter, open-hunter, exploit-author, path-verifier, patch-breaker, skill-improver |
| blue | root-cause-analyst, patch-author, regression-writer, patch-strategy-improver, **containment-reviewer** (new) |
| arbiter | arbiter-judge (moved from `red/`), **gatekeeper-reviewer** (new) |
| intel | advisory-analyst (moved from `red/`), **threat-intel-digest** (new), **anomaly-triage** (new) |


### 3.2 Agent frontmatter

- `owner_worker` is removed. `team`, `effort`, `tools`, `skills`, `playbooks`, `max_steps`, `stage`
  and `output` stay.
- `stage` gains `review` and `signal` for the new agents. They run as single-purpose agents with an
  `output:` contract, which replaces today's `emit_digest` / `emit_verdict` tool calls.
- The deterministic guards around the four converted calls stay in code, unchanged. Examples: the
  Gatekeeper can only lower autonomy 2 → 3; the containment rule never changes; package and severity
  are never taken from the model.

### 3.3 Permissions (replaces IAM grants)

Enforced in code at two points:

1. **Load time (boot fails on violation):**
   - Every tool in `tools:` must exist in the tool registry.
   - **Team ceiling:** `red`, `arbiter` and `intel` agents may not list a tool whose scope is
     `workspace:worktree:write`, and `intel` may not list `sandbox:exec:run`. This keeps today's role
     denies as a rule a markdown edit cannot bypass.
2. **Call time (`harness/tools.ts`):**
   - A tool not in the running agent's allowlist is refused.
   - `HUMAN_GATED_SCOPES = { scm:branch:push, scm:pr:create, governance:patch:apply }` are refused
     for every agent, always.
   - Rules of engagement and path containment are unchanged.
   - Both allow and deny are audited with the agent run as actor.

`platform/workers/iamGate.ts`, `capabilityGrant.repository.ts`, `workers.capabilities.ts` and the
deny-precedence evaluation are deleted. The approval matrix in `AGENTS.md` §6 is rewritten in terms
of these scopes.

### 3.4 Model config and kill switch

New table `agent_settings (org_id, scope_kind 'team'|'agent', scope_id, model_id NULL, effort NULL, enabled, updated_by, updated_at)`.

- Resolution order: agent override, then team default, then org default model (today's fallback).
- `enabled = false` on a team or an agent:
  - the campaign runner refuses to spawn that agent and records why;
  - a pipeline step that needs it ends with `needs_human`.
  This replaces suspending a worker. It is org-admin only and audited.
- `resolveWorkerModel(orgId, runtimeBindingRef, effort)` becomes `resolveAgentModel(orgId, agentName, team, effort)`.

### 3.5 Approvals, audit, incidents

- `approval_requests`: drop `session_id` and `worker_id`; add `incident_id` (FK) and
  `requested_by_run_id` (nullable FK to `campaign_agent_runs`).
  - State machine, single use per `actionFingerprint` and four-eyes stay as they are.
  - `accountableHumanId` comes from the incident.
- `audit_events.worker_id` becomes `agent_run_id` (nullable).
- `incidents.assignment_id` and `incidents.session_id` are dropped. The incident has its own state
  machine, so the assignment state machine is not needed.
- `campaign_agent_runs.worker_id` becomes `team`.

### 3.6 Data migration (`0017_agents_not_workers.sql`)

Existing DBs are migrated in place, in one transaction:

- Approvals get `incident_id` through `work_sessions → incidents.session_id`. Rows that cannot be
  mapped are kept with `incident_id` NULL and status `expired`.
- Agent runs get `team` from the catalog name. Unknown names (retired agents) get `red`.
- Audit rows keep their payloads; `worker_id` is dropped.
- These tables are dropped: `digital_workers`, `job_description_versions`, `worker_capability_grants`,
  `assignments`, `work_sessions` and the unused `adversary_variants`.

## 4. Backend changes

| Area | Change |
|---|---|
| `workforce/agents/` | New folders `arbiter/` and `intel/`. Move `arbiter-judge` and `advisory-analyst`. Add the 4 new agents, whose prompts are moved out of role code unchanged in meaning. Remove `owner_worker` everywhere. |
| `workforce/roles/` | Folder renamed `workforce/steps/<step>/`. Keeps the deterministic code (judge loop, verdict boundary, patch verification, change classifier, dependency upgrade, impact model). `profile.ts` files and `registry.ts` are deleted. |
| `workforce/harness/` | `campaignRunner` resolves owner by team (`createOwnerResolver` → `createAgentResolver`). `tools.ts` uses §3.3. Engagement runtime drops the worker lookup. |
| `platform/workers/` | Deleted (service, repositories, state machine, core provisioning, `onOrganizationCreated` hook, routes under `api/v1/workers`). |
| `platform/agents/` (new) | `agentSettings.repository.ts`, `.service.ts`, `.schemas.ts`. Routes `GET/PUT /security/agent-settings`. `GET /security/agents` adds `team` and the effective model/enabled. |
| `workflow/incident/` | Drop the assignment and session creation; approvals created from the incident. |
| `integrations/github`, `shield/containment` | Create approvals with `incidentId` + `requestedByRunId`. |
| `workflow/signals/runtime`, `intel` | Anomaly triage and threat digest call their agents. Hunt replay no longer needs a worker gate; it is a human-triggered action audited as the human. |
| `integrations/llm/modelRegistry.ts` | `resolveAgentModel`. |
| Docs | `AGENTS.md` §4–§6 and §8, `CLAUDE.md`, `backend/README.md`, `workflow/README.md`, `workforce/README.md`, `docs/diagrams/*` that show workers. `docs/[SPEC] - General.md` (§7 Q4). |

## 5. Frontend changes

| Area | Change |
|---|---|
| Delete | `features/workforce`, `features/worker-profile`, `shared/api/workersApi`, the `response-team` and `profile` routes, worker state in `useWorkforceStore` (the store is renamed `useAppStore`; it keeps route and auth), `domain/` worker entities and state machines. |
| Playbooks & agents | The agent list is grouped by team. Each agent shows its effective model, effort and enabled state, plus last runs and cost (already in `costsByAgent`). |
| Settings → AI models | One row per team (model, effort, enabled) and an expandable per-agent override. Org admin only. |
| Office 3D | 4 team rooms. A desk is occupied by each open agent run (from `useActiveCampaigns` and incident activity), labelled with the agent name. With nothing running, the rooms are empty. |
| Incidents, Approvals, Overview, Repositories, Watchdog | Replace worker names and IDs with agent name + team. Approvals show "requested by `<agent>` run". |

## 6. Invariants and tests (unit tests only for these)

1. No agent can call a `HUMAN_GATED_SCOPES` tool, even if it lists it (load fails; and call-time refusal for a forged definition).
2. Team ceiling: a `red`, `arbiter` or `intel` definition with a worktree-write tool fails to load.
3. A tool outside the running agent's allowlist is refused and audited.
4. A disabled team or agent is never spawned; the step that needs it ends `needs_human`.
5. Model resolution order: agent override, then team, then org default.
6. An approval is still single-use per `actionFingerprint` and four-eyes, now keyed by incident.
7. Migration 0017 maps approvals to incidents and preserves agent runs (row count and costs).

The existing tests for the judge, verdict boundary, Gatekeeper lower-only and containment never-change
are kept and re-pointed to the new agents.

## 7. Resolved questions (2026-12-02)

| ID | Answer |
|---|---|
| Q1 | As proposed: `gatekeeper-reviewer` in `arbiter`; `containment-reviewer` in `blue`; `advisory-analyst`, `threat-intel-digest`, `anomaly-triage` in `intel`. |
| Q2 | Reuse the current campus: relabel existing rooms as the 4 team rooms; desks are created per open agent run. |
| Q3 | Built on top of PR #38 (`feat/live-campaign-workspace`). |
| Q4 | `docs/[SPEC] - General.md` is updated in this change (worker/JD/IAM sections rewritten to agents and teams; the 24/7 story stays). |

## 8. Order of work

1. Agents and teams: move files, add the 4 agents, remove `owner_worker`, team ceiling and load checks.
2. `agent_settings` with model and kill-switch resolution; the runner and steps use it.
3. Permissions (§3.3) replace the IAM gate.
4. Approvals and audit rekeyed; Assignment and WorkSession removed; migration 0017.
5. Delete `platform/workers` and core provisioning.
6. Frontend (§5).
7. Docs; then one real audit E2E on the PayMesh system to check that campaign, judge, Blue patch,
   Gatekeeper review and the Draft PR approval still work end to end.

## 9. As built: deviations from this spec (2026-12-02)

Implemented in `9443da1` (backend) and `d0568c7` (frontend). Where the build differs from the text above:

| Area | Spec said | As built | Why |
|---|---|---|---|
| Migrations | one migration, 0017 | 0017 `agent_settings`; 0018 rebuilds `incidents` (adds `event_sequence`), `runtime_events`, `approval_requests` (adds `requested_by`) and `work_artifacts` around `incident_id`, drops `audit_events.worker_id`, renames `campaign_agent_runs.worker_id` to `team`, drops the worker tables | table rebuilds were needed to drop worker foreign keys; the migration runner now applies each file with foreign keys off and runs `PRAGMA foreign_key_check` before commit, so a rebuild never cascades |
| Event ordering | (not specified) | runtime event sequence is claimed per incident with an atomic `UPDATE … event_sequence + 1 RETURNING` | the per-session sequence went away with `WorkSession` |
| Audit actor | agent name | `agent:<name>` for agents, `system:<job>` for control-plane jobs, the human principal otherwise | separates agent, system and human actors in one text column |
| Approval requester | "requested by `<agent>` run" | `approval_requests.requested_by` text: `system:publisher`, `system:containment` | approvals are raised by deterministic control-plane steps, not by agents (agents can never call a human-gated scope) |
| Disabled agent (§6.4) | the step ends `needs_human` | `AgentDisabledError`: campaign notes and skips the agent; pipeline moves the incident to `escalated`; reviews return no review; the intel digest uses a deterministic `fallback_disabled` mode | `escalated` is the incident state machine's existing "a human must act" state |
| JD rules | dropped with JDs | the JD rules that were used at runtime moved into "Boundaries" sections of `patch-author`, `regression-writer`, `root-cause-analyst`, `patch-breaker` | keeps agent behaviour unchanged |
| Telemetry | (not specified) | the telemetry DTO is per team (`teamTelemetry`, `recentOperations[].teams`) instead of per worker | |
| Office | desk labelled with the agent name | one desk per open campaign agent run, plus team buckets driven by incident activity; internal activity buckets keep their role keys but are labelled by agent/team | smaller change to the existing office activity model |
| Code layout | — | `workforce/roles/<area>/` folder names keep the historical worker slugs | rename churn with no behaviour change; documented in `workforce/README.md` |

Not done yet: §8 step 7's real audit E2E on the PayMesh system (needs LLM credentials and Docker; for the user to run). Diagrams under `docs/diagrams/` are not redrawn; `docs/diagrams/README.md` carries a supersede note.
