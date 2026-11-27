# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

**Read `AGENTS.md` first.** It is the authoritative, longer-form engineering/security guide for this repo (coding philosophy, locked architecture decisions, security invariants, and a living "Current Status Checkpoint" in its Section 8 that tracks what's actually been built). This file is a quick-reference companion to it, not a replacement.

## Project shape

Two independent npm projects in one repo — **there is no root `package.json` / workspace tooling**; always `cd` into `backend/` or `frontend/` first.

- `backend/` — Fastify 5 + Drizzle ORM (SQLite) + Zod v4 control-plane API, plus the in-progress "MoMo ShieldOps" security-engine module (see `AGENTS.md` Section 8 for what's actually implemented vs. planned).
- `frontend/` — React 19 + TypeScript + Vite 8 web app ("AntFlow"); all source lives in `frontend/src/`. Web only — there is no desktop/Electron build.
- `configs/` — ESLint and Vitest configs shared by `frontend/` (referenced via relative path, not a workspace package).
- `docs/architecture.md` — ADRs (worker-first control plane, no editor fork) and the proposed domain entity model.
- `docs/momo_shieldops_spec.md` — canonical PRD/SRS (Vietnamese) for the MoMo ShieldOps feature being built on top of AntFlow.

## Commands

### Backend (`cd backend`)
```bash
npm run dev         # tsx watch src/server.ts
npm run typecheck    # tsc --noEmit
npm test             # vitest run
npm run build        # tsc -p tsconfig.json
npm start            # node dist/server.js
npm run traffic -- --org <orgId> [--gateway http://127.0.0.1:4330] [--rps 20] [--users 500]   # demo traffic through the Shield Gateway (not a test)
```
Run a single backend test file: `npx vitest run src/modules/auth/auth.test.ts`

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

### Worker-first domain model
The primary aggregate is `DigitalWorker`, not "agent" or "chat session." A worker is a persistent organizational entity — its identity (`workerId`) must never be aliased to a runtime session ID, model name, OAuth identity, or process ID. Every new org is auto-provisioned a fixed response team of 8 core workers (`provisionResponseTeam` in `backend/src/modules/security-engine/workforce/coreWorkers.ts`, hooked via `onOrganizationCreated`); `POST /workers` and `DELETE /workers/:id` no longer exist, and core workers are identified by `roleTitle`. The canonical relationship chain (both in the AntFlow base product and the MoMo ShieldOps layer being added on top):

```
Organization -> DigitalWorker -> JobDescriptionVersion -> CapabilityGrant(s)
                   -> Assignment -> WorkSession -> RuntimeEvent(s)
                                       -> ApprovalRequest -> WorkArtifact (incl. PR)
                                       -> AuditEvent
```

Four backend-enforced state machines gate this flow (full transition tables in `AGENTS.md` Section 5 / `backend/src/modules/workers/workers.stateMachine.ts`):
- **Worker:** `draft -> qualifying -> active -> suspended -> retired` (activation requires an owner, an active JD, and non-empty, non-denied capability grants).
- **Assignment:** `backlog -> running -> blocked | done | cancelled`.
- **WorkSession:** `queued -> running -> awaiting_approval -> running | completed | failed | cancelled`.
- **ApprovalRequest:** `pending -> approved | rejected | expired`, then `approved -> consumed` (single-use per `actionFingerprint`).

### Backend layout (`backend/src/`)
- `container.ts` wires every repository/service/guard into one `AppContainer` (dependency injection root); `app.ts` builds the Fastify instance from it. Start here to see how a new module should be registered.
- `api/v1/*.routes.ts` — route handlers; `api/router.ts` / `api/v1/router.ts` mount them under the versioned prefix.
- `core/` — cross-cutting concerns: `config/env.ts` (env parsing), `errors/` (typed `AppError`s + Fastify error handler), `http/authGuard.ts` (Bearer-token guard), `security/` (`ScryptPasswordHasher`, `CryptoTokenGenerator`, `SystemClock` — injected as ports, never called statically).
- `db/schema.ts` — Drizzle SQLite schema for all domain tables (organizations, human principals, auth sessions, OAuth identities, digital workers, JD versions, capability grants, assignments, work sessions, runtime events, approval requests, work artifacts, audit events, canvas graphs). `db/migrations/` holds hand-written SQL applied in name order: a single squashed `0001_baseline.sql` (never edit it once deployed); `db/legacyUpgrade.ts` bridges databases created by the former 0001–0015 migrations (minimum 0012) to the baseline on startup.
- `modules/<name>/` — one directory per domain module (currently `auth/`, `workers/`), each owning its own `*.schemas.ts` (Zod), `*.service.ts` (business logic), `*.repository.ts` (if not shared), and colocated `*.test.ts`. `workers/workers.capabilities.ts` enumerates every grantable capability string (e.g. `sandbox:exec:run`, `governance:patch:apply`); `workers/workers.stateMachine.ts` holds the lifecycle transition table.
- `gateway/` — Shield Gateway (P3): a separate Fastify instance on `:4330` inside the backend process, route `/t/:orgId/:targetId/*`. Only reachable through `GatewayControl` (routes, armed containment rules, candidate weight, per-variant metrics). `trafficSplit.ts` holds the sticky salted principal split and HMAC probe tokens.
- P3 modules: `containment/` (deterministic `block_signature` rules; **always** `pending_approval` until a human approves, ≤ 7-day expiry, lift = org_admin or resolved incident), `rollouts/` (pre-merge **staging** canary: `rolloutGuard.ts`, pure `rolloutEvaluator.ts`, `rolloutController.ts`; rollback never lifts containment), `deployment/` (`local_docker` stable/candidate replica on `127.0.0.1`), `monitoring/trafficMonitor.ts`, `incidents/incidentMetrics.ts` (M1/M2/M3/M6). `ANTFLOW_DEMO=1` enables `POST /security/demo/canary-scenarios/slow-fix/run`. No code path deploys to production or merges; see ADR 004 in `docs/architecture.md` and `docs/diagrams/p3-shield.md`.
- P4 signal sources (all feed the same incident pipeline; `incident.source` is `cve` | `audit` | `runtime`, and `engine/adversarial/exploitSubject.ts` carries either an advisory or a hypothesis): **Flow A** `intel/osvWatchdog.job.ts` + `intel/osvClient.ts` (`ANTFLOW_WATCHDOG=1`), lockfiles for npm/PyPI/Composer/Maven in `intel/lockfile.ts` (Composer/Maven stop at `unsupported_runtime`); **Flow B** `audits/` (`POST /security/audits`, Recon → one incident per grounded hypothesis; manifest `auditSchedule` drives `auditScheduler.job.ts`); **Flow C** `monitoring/{anomalyHeuristics,anomaly.job,triage}.ts` (`ANTFLOW_ANOMALY=1`). After a human approves containment, `monitoring/hunt.ts` replays the rule over stored, redacted `traffic_events.request_excerpt`. LLM reviews are advisory only: `containment/containmentReview.ts` (false-positive rate, never changes the rule) and `engine/adversarial/gatekeeperReview.ts` (can only lower autonomy 2 → 3). Outbound HTTP goes through `core/http/boundedFetch.ts` (HTTPS, exact-host allowlist, timeout, byte cap, `redirect:'error'`); Slack is `notifications/channels/slackChannel.ts` (`ANTFLOW_SLACK_WEBHOOK_URL`). Next migration number is `0002`.
- `repositories/` — SQLite/Drizzle repositories scoped by `orgId`. **`capabilityGrantRepository.ts` has a critical split**: `listActiveByWorker()` filters out `effect: 'deny'` rows and must only be used for display/listing; `listEffectiveByWorker(orgId, workerId, nowIso)` is the one runtime authorization code must call, since it preserves deny precedence (`hard_deny > explicit deny > require_approval > approval_ceiling > allow > default deny`). Using the wrong one is a security bug, not a style issue.

### Frontend layout (`frontend/src/`)
Aliases: `@/*` → `src/*`, `@domain/*` → `src/domain/*`, `@contracts/*` → `src/contracts/*`.
- `main.tsx` — entry point (loaded by `frontend/index.html`).
- `app/` — app shell, routing, sidebar navigation.
- `features/<name>/` — feature-sliced views, one per core workflow: `overview`, `incidents`, `watchdog` (Signal Sources, incl. `NewSecurityAuditModal`), `policies`, `approvals`, `workforce` + `worker-profile` (rendered as the `response-team` route: governance of the fixed team), `office` (3D virtual office, Three.js, 8 agents at fixed desks), `settings`, `admin`, `auth`. Users never create or delete workers in the UI.
- `domain/` — framework-free TypeScript entities and state machines mirroring the backend domain model; `contracts/` — Zod schemas for REST payloads shared across the app.
- `store/` — Zustand global state (`useWorkforceStore.ts`, `useIncidentsStore.ts`) plus a deterministic demo seed.
- `shared/api/` — `httpClient` and one typed client per backend area (`securityApi`, `incidentsApi`, `workersApi`, `shieldApi` for containment/rollouts/metrics/monitoring, …); `shared/auth/authClient.ts` owns sign-in/OAuth and the Bearer token; `shared/ui/`, `shared/lib/`, `shared/shortcuts/`, `shared/config/` hold cross-feature primitives.

### Security model (enforced in backend code, not in prompts or React)
- All authorization (`orgId` scoping, actor principal, `accountableHumanId`) is checked in backend services/repositories.
- Workers can never push to git or open PRs directly — those actions (`scm:branch:push`, `scm:pr:create`, `governance:patch:apply`) require a human approval gate (`ApprovalRequest` state machine above) and idempotency keys.
- Secrets (API keys, GitHub PATs, cookies) must never reach browser state, `localStorage`, LLM tool responses, logs, or audit payloads.
- Full threat model, the sandbox hardening flags, SSRF/Zip-Slip guards, and the approval matrix live in `AGENTS.md` Section 6 — consult it before touching anything security-adjacent (sandbox execution, git worktree patching, OAuth, or approval flows).

## Conventions worth knowing before editing
- TypeScript `strict` everywhere; no `any` (`@typescript-eslint/no-explicit-any` is an ESLint error, not a warning). Validate every REST/LLM/tool boundary with Zod.
- `frontend/src/features/auth/ScrambleText.tsx` carries known pre-existing ESLint errors — leave them alone unless your task specifically touches that file.
- Match existing module structure (`*.schemas.ts` / `*.service.ts` / `*.repository.ts` / `*.test.ts`) when adding a new backend module rather than introducing a new layering convention.
- Code, comments, and identifiers are English; `docs/momo_shieldops_spec.md` is the one Vietnamese-language exception. Per `AGENTS.md`, communicate with the user in Vietnamese unless they ask otherwise.
