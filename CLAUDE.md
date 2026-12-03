# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

**Read `AGENTS.md` first.** It is the authoritative, longer-form engineering/security guide for this repo (coding philosophy, locked architecture decisions, security invariants, and a living "Current Status Checkpoint" in its Section 8 that tracks what's actually been built). This file is a quick-reference companion to it, not a replacement.

## Project shape

Two independent npm projects in one repo — **there is no root `package.json` / workspace tooling**; always `cd` into `backend/` or `frontend/` first.

- `backend/` — Fastify 5 + Drizzle ORM (SQLite) + Zod v4 control-plane API, plus the in-progress "MoMo ShieldOps" security-engine module (see `AGENTS.md` Section 8 for what's actually implemented vs. planned).
- `frontend/` — React 19 + TypeScript + Vite 8 web app ("AntFlow"); all source lives in `frontend/src/`. Web only — there is no desktop/Electron build.
- `configs/` — ESLint and Vitest configs shared by `frontend/` (referenced via relative path, not a workspace package).
- `docs/[SPEC] - General.md` — canonical PRD/SRS (Vietnamese) for the MoMo ShieldOps feature being built on top of AntFlow.

## Commands

### Backend (`cd backend`)
```bash
npm run dev         # tsx watch src/server.ts
npm run typecheck    # tsc --noEmit
npm test             # vitest run
npm run build        # tsc -p tsconfig.json
npm start            # node dist/server.js
```
Run a single backend test file: `npx vitest run src/platform/auth/auth.test.ts`

### Frontend (`cd frontend`)
```bash
npm run dev           # Vite dev server, http://127.0.0.1:4173 (proxies /api to the backend)
npm run typecheck      # tsc --noEmit
npm run lint           # eslint --config ../configs/eslint.config.mjs .
npm test               # vitest run --config ../configs/vitest.config.ts
npm run check          # typecheck + lint + test
npm run build          # vite build -> dist/ (static web bundle)
npm run preview        # serve dist/ locally
```
Run a single frontend test file: `npx vitest run --config ../configs/vitest.config.ts src/shared/api/securityApi.test.ts`

Always run the relevant typecheck/test/build commands after an edit — don't report a change as verified without having actually run them (see `AGENTS.md` Section 7, "Verification Honesty").

## Architecture

### Agents, not workers (domain model)
The 24/7 response team is made of **markdown agents grouped by team** (`red | blue | arbiter | intel`), not persistent "workers". There is no `DigitalWorker`, job description, lifecycle, capability grant, `Assignment` or `WorkSession` any more (spec: `docs/plans/2026-12-02-agents-not-workers.md`). Every LLM step is an agent file under `backend/src/workforce/agents/<team>/*.md` whose frontmatter names its `team`, `tools` allowlist, `effort`, `stage` and step budget. The **incident** is the unit of work:

```
Organization -> SecurityIncident -> RuntimeEvent(s)   (sequence per incident)
                                 -> ApprovalRequest   (requested_by: system:* ; single-use per actionFingerprint)
                                 -> WorkArtifact (incl. PR)
             -> AuditEvent       (actor: human principal | agent:<name> | system:<job>)
             -> AgentSetting     (team default + per-agent override: model, effort ceiling, enabled)
Campaign -> CampaignAgentRun     (agent, team, model, cost)
```

Agent permissions are code, not data (`workforce/harness/agentPermissions.ts`): an agent may only call the tools its markdown lists (`assertToolsAllowlisted`), `HUMAN_GATED_SCOPES` (push, PR, patch apply, containment apply) are never callable by any agent, and each team has a hard ceiling (red/arbiter never write a worktree; intel never writes a worktree or runs a sandbox). Both are checked when definitions load (boot fails) and on every scoped call (`enforceAgentScope`, audited allow and deny as `agent:<name>`). Model resolution is agent override → team default → org default provider, effort is a ceiling; a disabled team/agent raises `AgentDisabledError` (campaign: noted and skipped; pipeline: incident → `escalated`; reviews: skipped; advisory digest: deterministic `fallback_disabled`).

Backend-enforced state machines: **Incident / Finding / EngagementRound** (`workflow/incident/incidents.stateMachine.ts`) and **ApprovalRequest:** `pending -> approved | rejected | expired`, then `approved -> consumed` (single-use per `actionFingerprint`).

### Backend layout (`backend/src/`)
Organized by flow. The dominant import direction is downward: `api / container -> workflow (signals, pipeline) -> workforce / shield -> platform / integrations -> engine -> contracts / core / db` (a convention, not lint-enforced). Known exceptions: `workflow/incident/` is the shared incident aggregate every layer reads; worker roles import the signal data they analyze (`signals/intel/osv`, `signals/runtime/{anomalyHeuristics,hunt}`); and a few cross-links exist (`shield/rollouts` -> Arbiter oracle, `workforce` roles -> `shield/gateway/requestExcerpt` and `ContainmentRepository`, `platform/targets` -> `GatewayControl`, `platform` <-> `integrations`). See `backend/README.md` §3.2. **Read `workflow/README.md` first** — it maps every step and which of the 8 workers runs where.
- `container.ts` wires every repository/service/guard into one `AppContainer` (DI root) and assembles the pipeline steps; `app.ts` builds the Fastify instance from it. Start here to see how a new module should be registered.
- `workflow/` — *when* things run. `signals/` holds the three incident sources (all feed the same pipeline; `incident.source` is `cve` | `audit` | `runtime`): **Flow A** `signals/intel/` (`osvWatchdog.job.ts` + `osvClient.ts`, `ANTFLOW_WATCHDOG=1`; lockfiles for npm/PyPI/Composer/Maven in `lockfile.ts`; contextual `threatWatchdog.service.ts`; an import never opens an incident — affected targets go through the advisory chain below), **Flow B** `signals/audit/` (`POST /security/audits` on a whole system, red-team campaign → one incident per judge-confirmed candidate; manifest `auditSchedule` drives `auditScheduler.job.ts`; `startFocusedRun` reuses audit runs for focused campaigns, trigger `runtime` | `watchdog`, campaign kind `runtime`), **Flow C** `signals/runtime/` (`anomalyHeuristics.ts`, `anomaly.job.ts`, `ANTFLOW_ANOMALY=1`; a `likely_attack` cluster starts a focused campaign on the observed routes, never an incident directly; telemetry; `hunt.ts` replays an approved containment rule over stored, redacted `traffic_events.request_excerpt`). `incident/` is the incident aggregate (service, repository, state machine, `incidentMetrics.ts` M1/M2/M3/M6). `campaign/` holds the red-team campaign driver (`targetCampaign.ts`) and the **advisory chain** (`advisoryChain.ts`, design §6: installed? → called? → triggerable? (fix-commit diff + `advisory-analyst`) → exploitable? (campaign + arbiter-judge)), which writes one VEX statement per (target, advisory) exit (`vex.service.ts`, `GET /security/vex`, OpenVEX export; unreviewed negatives export as `under_investigation`) and opens a `cve` incident only on judge confirmation. Also in `campaign/`: `systemScope.ts` (multi-service systems), `suppression.ts` (FP → suppression rule, matched before judging), `playbookVersions.service.ts` (org playbook versions over the shipped files, `effectivePlaybooks`), `campaignSteering.service.ts` (pause/resume/stop, hints, per-agent stop), `campaignView.service.ts` / `catalog.service.ts` (campaign detail, agent costs, agent/playbook catalog). `pipeline/` holds `incidentPipeline.ts` and the ordered `03-campaign` … `06-rollout` steps plus publish (`01-intake`/`02-reachability` were removed; the pipeline starts at the campaign step, and a `cve` incident without a `campaignCandidate` fails).
- `workforce/` — *who* the agents are and *how* they reason. `agents/<team>/*.md` are the agent definitions (the source of truth for prompts, tools and team); `roles/<area>/` holds the TypeScript that drives a family of agents (judge, patch verification, reviews, intel digest, triage). `harness/` rule: flat files are only the shared core (`agentHarness.ts` loop, `agentRuntime.ts`, `agentPermissions.ts`, scope-checked `tools.ts`) plus what both flows share (`principals.ts`, `exploitSubject.ts`); everything owned by one feature lives in its folder: `definitions/` (markdown agent/playbook/skill loader), `campaign/` (red-lead runner with one shared step budget for the whole agent tree, `cellCoverage.ts` (cell evidence bound to method/principal/ownership context), `steering.ts`, `systemInstance.ts` (whole system on one `--internal` network; holds one `ANTFLOW_MAX_CONCURRENT_SANDBOXES` slot until closed), campaign tools/blackboard, `campaignAgentRuns.repository.ts`, sandbox lifecycle), `engagement/` (Red↔Blue loop, `incidentBlackboard.ts`, `contextPack.ts`). Target architecture memory is `platform/targets/architectureMemory.ts`. LLM reviews are advisory only: `roles/containment-officer/containmentReview.ts` (false-positive rate, never changes the rule) and `roles/security-gatekeeper/gatekeeperReview.ts` (can only lower autonomy 2 → 3). Patches are verified per design §9 by `roles/arbiter/patchVerification.ts` (fix-repo tests → an arbiter-judge `patch` session on a fresh system with the patched member → diff integrity); `harness/engagement/fixTargetSelection.ts` lets `root-cause-analyst` pick the fix target (a member of the finding's system, §14.8). Confirmation is the `arbiter-judge` agent (`roles/arbiter/judge.ts`): a fresh system instance per candidate, every tool call scope-checked at runtime, and `verdictBoundary.ts` downgrades any `confirmed`/`fixed` verdict that does not cite a recorded PoC replay and a control. The old Trust Gate G1–G7, held-out variants, variant-adversary and the deterministic differential oracle are gone.
- `shield/` — runtime protection (P3). `gateway/`: Shield Gateway, a separate Fastify instance on `:4330` inside the backend process, route `/t/:orgId/:targetId/*`, only reachable through `GatewayControl`; `trafficSplit.ts` holds the sticky salted principal split and HMAC probe tokens. `containment/` (deterministic `block_signature` rules; **always** `pending_approval` until a human approves, ≤ 7-day expiry, lift = org_admin or resolved incident). `rollouts/` (pre-merge **staging** canary: `rolloutGuard.ts`, pure `rolloutEvaluator.ts`, `rolloutController.ts`; rollback never lifts containment). `deployment/` (`local_docker` stable/candidate replica on `127.0.0.1`). No code path deploys to production or merges; see `docs/diagrams/p3-shield.md`.
- `platform/` — AntFlow governance: `auth/` (incl. `members.service.ts`; engineer roles = `org_admin` | `security_engineer`), `agents/` (`agentSettings.*`: per-team / per-agent model, effort ceiling and enabled switch, org_admin only, `GET/PUT /security/agent-settings`), `governance/activationRequests.ts` (four-eyes activation of suppression rules, skill and playbook versions: a human proposer never decides their own request), `policies/`, `targets/` (incl. `rulesOfEngagement.*`, enforced on every campaign and judge probe), `notifications/` (Slack is `channels/slackChannel.ts`, `ANTFLOW_SLACK_WEBHOOK_URL`), `fleet/`. Agent authorization lives only in `workforce/harness/agentPermissions.ts`; never add a tool to an agent's markdown without a `TOOL_ACTION_SCOPES` entry, and never weaken `HUMAN_GATED_SCOPES` or a team ceiling.
- `engine/` — domain-free technical capabilities: `code-graph/` (0-LLM-token security graph; `openapiSurface.ts` gives tier-T2 targets (`language: other` + `sandboxBuild.baseImage`) a surface from an OpenAPI document), `sandbox/` (hardened Docker), `guardrails/` (path containment, secret redaction, untrusted-data boundary).
- **No in-repo targets, fixtures, benchmarks or demo routes.** A target exists only by onboarding a repo link in the UI (plus its `antflow.target.json`/YAML config); clones live under `ANTFLOW_TARGETS_ROOT` (default `~/.local/share/antflow/targets`, worktrees in the sibling `worktrees/`), outside the source tree, so nothing about a target can leak into agent context from the repo itself.
- `contracts/` — shared domain types and Zod schemas (`incident.ts`, `types.ts` incl. target manifest). `integrations/` — `github/` (App, Draft PR publisher, PR status poller) and `llm/` (provider vault, model registry, cost recorder).
- `api/v1/` — route handlers (`security/` split per area); `api/router.ts` / `api/v1/router.ts` mount them under the versioned prefix.
- `core/` — cross-cutting concerns: `config/env.ts` (env parsing), `errors/` (typed `AppError`s + Fastify error handler), `http/authGuard.ts` (Bearer-token guard), `http/boundedFetch.ts` (all outbound HTTP: HTTPS, exact-host allowlist, timeout, byte cap, `redirect:'error'`), `queue/` (job queue + `AsyncSemaphore`), `auditRepository.ts`, `prettyLogStream.ts`, `security/` (`ScryptPasswordHasher`, `CryptoTokenGenerator`, `SystemClock` — injected as ports, never called statically).
- `db/schema.ts` — Drizzle SQLite schema for all domain tables. `db/migrations/` holds hand-written SQL applied in name order, starting from the squashed `0001_schema.sql` (2026-12-02, replaces `0001_baseline` … `0018`; never edit an applied migration). A database created by the earlier chain is refused at startup; recreate it. The migration runner applies each file with foreign keys off and runs `PRAGMA foreign_key_check` before COMMIT (table rebuilds never cascade). `0002_campaign_tool_calls.sql` adds the per-run tool-call trace (redacted, masked excerpts); `0003_target_environment_proposal.sql` adds the environment-builder proposal on `security_targets`; `0004_cve_signal_links.sql` links a threat hunt run to the audit run it started and records the starting signal (`campaigns.origin_ref`). Next migration number is `0005`.

### Frontend layout (`frontend/src/`)
Aliases: `@/*` → `src/*`, `@domain/*` → `src/domain/*`, `@contracts/*` → `src/contracts/*`.
- `main.tsx` — entry point (loaded by `frontend/index.html`).
- `app/` — app shell, routing, sidebar navigation.
- `features/<name>/` — feature-sliced views, one per core workflow: `overview`, `incidents`, `watchdog` (Signal Sources, incl. `NewSecurityAuditModal`), `policies`, `approvals` (incl. `LearnedArtifactApprovals`: activation requests + suppression rules), `campaigns` (Campaigns route: agent tree, coverage, judge sessions, steering; Playbooks & agents route), `repositories` (systems, rules of engagement, invariants), `office` (3D virtual office, Three.js: four team rooms, one desk per open agent run), `settings` (incl. per-team / per-agent AI models), `admin`, `auth`. Playbooks & agents groups agents by team with their effective model and enabled state.
- `domain/` — framework-free TypeScript entities and state machines mirroring the backend domain model; `contracts/` — Zod schemas for REST payloads shared across the app.
- `store/` — Zustand global state (`useAppStore.ts`, `useIncidentsStore.ts`) plus a deterministic demo seed.
- `shared/api/` — `httpClient` and one typed client per backend area (`securityApi`, `incidentsApi`, `campaignsApi`, `systemsApi`, `shieldApi` for containment/rollouts/metrics/monitoring, …); `shared/auth/authClient.ts` owns sign-in/OAuth and the Bearer token; `shared/ui/`, `shared/lib/`, `shared/shortcuts/`, `shared/config/` hold cross-feature primitives.

### Security model (enforced in backend code, not in prompts or React)
- All authorization (`orgId` scoping, actor principal, `accountableHumanId`) is checked in backend services/repositories.
- Agents can never push to git or open PRs directly — those actions (`scm:branch:push`, `scm:pr:create`, `governance:patch:apply`) require a human approval gate (`ApprovalRequest` state machine above) and idempotency keys.
- Secrets (API keys, GitHub PATs, cookies) must never reach browser state, `localStorage`, LLM tool responses, logs, or audit payloads.
- Full threat model, the sandbox hardening flags, SSRF/Zip-Slip guards, and the approval matrix live in `AGENTS.md` Section 6 — consult it before touching anything security-adjacent (sandbox execution, git worktree patching, OAuth, or approval flows).

## Conventions worth knowing before editing
- TypeScript `strict` everywhere; no `any` (`@typescript-eslint/no-explicit-any` is an ESLint error, not a warning). Validate every REST/LLM/tool boundary with Zod.
- `frontend/src/features/auth/ScrambleText.tsx` carries known pre-existing ESLint errors — leave them alone unless your task specifically touches that file.
- Match existing module structure (`*.schemas.ts` / `*.service.ts` / `*.repository.ts` / `*.test.ts`) when adding a new backend module, and place it in the layer it belongs to (`workflow/`, `workforce/`, `shield/`, `platform/`, `engine/`) rather than adding a new top-level folder.
- Code, comments, and identifiers are English; `docs/[SPEC] - General.md` is the one Vietnamese-language exception. Per `AGENTS.md`, communicate with the user in Vietnamese unless they ask otherwise.
