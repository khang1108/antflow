# Architecture Decision Record 001 — Worker-first control plane

**Decision:** the primary aggregate is `DigitalWorker`, not `Agent` or `Conversation`.

## Conceptual Architecture Model

```text
+-------------------------------------------------------------------------+
|                       Enterprise Digital Workforce                      |
|         Workforce planning · Governance · Capacity · Performance        |
+-------------------------------------------------------------------------+
                                     |
                                     v
+-------------------------------------------------------------------------+
|                             Digital Worker                              |
|                  Role-based autonomous work entity                      |
|                                                                         |
|   Enterprise Identity               Job Role & Authority                |
|   Goals & KPIs                      Persistent Memory                   |
|   Planning & Learning               Policy & Audit                      |
|                                                                         |
|   -------------------------------------------------------------------   |
|                    Agent Orchestration & Execution                      |
|   +--------------------+  +--------------------+  +-------------------+ |
|   |     AI Agent A     |  |     AI Agent B     |  |    AI Agent C     | |
|   +--------------------+  +--------------------+  +-------------------+ |
+-------------------------------------------------------------------------+
                                     |
                                     v
+-------------------------------------------------------------------------+
|                Enterprise Systems & Business Processes                  |
|                 ERP · CRM · HRM · ITSM · Data · APIs                    |
+-------------------------------------------------------------------------+
```

- **Enterprise Digital Workforce:** Top-level organizational layer governing workforce planning, governance, capacity, and performance across all workers.
- **Digital Worker:** The persistent, role-based autonomous work entity owning Enterprise Identity, Job Role & Authority, Goals & KPIs, Persistent Memory, Planning & Learning, and Policy & Audit.
- **Agent Orchestration & Execution:** Replaceable runtime/agent layer (`AI Agent A`, `AI Agent B`, `AI Agent C`, such as Codex or future adapters) coordinated beneath the worker boundary.
- **Enterprise Systems & Business Processes:** Target enterprise integrations and operational systems (`ERP`, `CRM`, `HRM`, `ITSM`, `Data`, `APIs`) accessed strictly through policy-bound capabilities and approvals.

## Entity model (proposed)

```ts
type WorkerLifecycle = 'draft'|'qualifying'|'active'|'suspended'|'retired';
type SessionStatus = 'queued'|'running'|'awaiting_approval'|'completed'|'failed'|'cancelled';

type DigitalWorker = {
  id: string; orgId: string; name: string; roleId: string;
  jobDescriptionVersion: number;
  accountableHumanId: string;
  lifecycle: WorkerLifecycle;
  runtimeBindingId?: string; // adapter config reference, not identity
  createdAt: string; updatedAt: string;
};

type JobDescription = {
  workerId: string; version: number; title: string;
  mission: string; responsibilities: string[];
  outcomes: string[]; capabilityRequirements: string[];
  policyRefs: string[]; escalationRules: string[];
  kpiContractIds: string[];
};

type Assignment = {
  id: string; workerId: string; requestedByHumanId: string;
  businessGoal: string; acceptanceCriteria: string[];
  dueAt?: string; priority: 'low'|'normal'|'high'|'critical';
  state: 'backlog'|'running'|'blocked'|'done'|'cancelled';
};

type WorkSession = {
  id: string; workerId: string; assignmentId?: string;
  runtimeAdapter: string; runtimeSessionId?: string;
  environmentId?: string; status: SessionStatus;
  eventCursor?: string; startedAt: string; endedAt?: string;
};

type ApprovalRequest = {
  id: string; sessionId: string; workerId: string;
  requestedActionHash: string; toolName: string;
  resourceScope: string[]; policyDecisionRef: string;
  expiresAt: string; requestedAt: string;
  state: 'pending'|'approved'|'rejected'|'expired'|'consumed';
  decidedByHumanId?: string; decidedAt?: string;
};

type WorkArtifact = {
  id: string; assignmentId?: string; sessionId: string;
  kind: 'document'|'report'|'pr'|'dataset'|'incident'|'other';
  uri: string; checksum: string; createdAt: string;
};

type Evaluation = {
  id: string; assignmentId: string; workerId: string;
  criterionId: string; score?: number; outcome: 'pass'|'fail'|'not_applicable';
  evidenceRefs: string[]; reviewerId?: string;
};
```

## Core domain relationships

```text
Organization ──< Worker ──< JobDescriptionVersion
                   │         └──> KPIs / Authorities / Human Manager
                   ├──< Assignment ──< Session ──< Runtime Events
                   │                       ├──< Approval Requests
                   │                       ├──< Artifacts (including PRs)
                   │                       └──< Audit Events
                   └──< Evaluations
```

## Adapter port

```ts
interface RuntimeAdapter {
  startSession(input: {
    workerId: string;
    assignmentId: string;
    environmentId: string;
    instructions: string;
    grantedCapabilities: string[];
  }): Promise<{ runtimeSessionId: string }>;
  streamEvents(runtimeSessionId: string, cursor?: string): AsyncIterable<RuntimeEvent>;
  sendMessage(runtimeSessionId: string, content: string): Promise<void>;
  cancel(runtimeSessionId: string): Promise<void>;
  respondToApproval(runtimeSessionId: string, requestId: string, decision: 'approve'|'reject'): Promise<void>;
}
```

Runtime provider differences should remain confined to adapters. Provider events should be normalized into control-plane events such as `SESSION_STARTED`, `TOOL_REQUESTED`, `APPROVAL_REQUIRED`, `ARTIFACT_CREATED`, `TASK_COMPLETED` and `SESSION_FAILED`.

## Platform splits

- **Desktop shell:** user-facing interface, notifications, local permission mediation; no business authorization decisions.
- **Backend control plane:** multi-user auth, role permissions, policy engine, worker records, audit.
- **Execution plane:** sandboxed processes/worktrees/containers, secret issuance, tool dispatch. May run on local or remote machines.
- **Provider adapters:** translate Codex/Claude/custom agent streams and approval controls into stable normalized events.

## Security expectations

- Do not use a shared human login/password for a worker; use individually scoped workload identity and delegated capabilities.
- Human-accountable owner is mandatory. Avoid anthropomorphizing legal accountability.
- Treat prompt injection and data exfiltration as threats. Tool calls need independently enforced permissions, not prompt-only rules.
- Require explicit human decisions on payment, production, external communication and other privileged actions.
- Audit events must be append-only, tamper-evident and correlated with the exact job description/policy version.
- Data retention, PII handling and cross-tenant separation must be implemented in the control plane.

## ADR 002 — No Code - OSS fork in v0

A standalone desktop app lets us remove editor/debugger/workbench complexity and express a workforce-first information architecture. Keep VS Code/Codex/Claude as external work surfaces and runtime connectors. Reconsider Code - OSS only if rich editor/extension-host reuse becomes a core requirement.

## ADR 003 — Fixed response team

**Context.** The product was a generic digital-worker platform where users created workers, teams, canvases and assignments. MoMo ShieldOps is a 24/7 security response team with a known set of roles; ad-hoc agents widen the attack surface and make IAM hard to reason about.

**Decision.** Every new organization is auto-provisioned a fixed team of 8 core workers (`provisionResponseTeam`, idempotent, called on org creation and seeding each role independently so one failing role does not block the rest). The team self-heals: `GET /workers` runs `ensureResponseTeam` first, re-seeding any missing or retired core role for orgs that predate the hook or hit a transient error. A suspended core worker stays suspended and is never reseeded, and core `roleTitle`s are locked against `PATCH` (a core worker cannot be retitled and no worker can be renamed to a core title). Worker creation and deletion routes and custom worker templates are removed. The backend worker foundation (JD versions, capability grants, `accountableHumanId`, `listEffectiveByWorker()`, worker state machine) is unchanged. The UI offers governance only: change model, accountable human, suspend/reactivate, add `deny`/`require_approval` grants, revoke `allow` grants. `deploy:rollout:start` and `deploy:rollout:rollback` are hard-denied.

**Consequences.**
- Users never create agents; the roster is the same for every org.
- IAM can only be tightened from the UI; loosening is not exposed.
- Core workers are identified by `roleTitle`, which is unique across the core profiles, not by a user-chosen name.
- The canvas, sessions, assignments and deliverables screens no longer exist; the 3D Office renders the fixed roster at fixed desks.

## ADR 004 — Staging canary as PR evidence, human-approved containment

**Context.** P3 first planned a "level 2" path where a verified stateless fix would be canaried on live traffic, kept as a provisional fix, and reverted automatically if no human confirmed it, and where a signed policy could arm a gateway block rule without a human. For a payments company an AI that changes what production serves, or blocks customer traffic on its own, is a liability and a hard claim to defend. Diagrams: `docs/diagrams/p3-shield.md`.

**Decision.**
- **The Shield Gateway** is a separate Fastify instance (`:4330`) in the backend process. It reaches the rest of the system only through `GatewayControl` (routes, armed rules, candidate weight, per-variant metrics). It routes `/t/:orgId/:targetId/*` to a staging replica run by `DeploymentPort.local_docker`: `stable` comes from the target root, and `candidate` from the finding worktree at the commit the Trust Gate verified. Containers bind to `127.0.0.1`, have read-only code, drop all capabilities, and get no secret env.
- **The staging canary is verification, not deployment.** It runs only when the Trust Report is `verified` with `autonomyLevel 2`, the worktree `diffSha256` still matches, and an active Autonomy Policy has `level2Enabled` (`assertRolloutAllowed`). The candidate serves only synthetic traffic, split by a sticky salted principal hash.
- **The evaluator** runs every second. It checks hard signals first: health, invariant probes, and replay of the exploit against the candidate. It then waits for `minRequestsPerStep`; if `maxStepSeconds` passes first, it rolls back for insufficient traffic. Finally it compares 5xx, p95 (ratio **and** absolute delta) and business success against stable over the same 10s window. `passed` resumes the pipeline, and the Draft PR body carries the per-step results. `rolled_back` escalates the incident with no Draft PR.
- **Rollback** sets the candidate weight to 0 in memory first, then persists and stops the candidate. It never lifts containment.
- **Containment** (`block_signature` rule derived deterministically from the exploit and public variants, no LLM) is always proposed as `pending_approval`, with an approval of scope `gateway_containment` (TTL 24h). It is armed only when a human approves and expires after at most 7 days. PR merge never lifts it. A human `org_admin` must explicitly approve removal after a manual deployment attestation, or choose emergency removal with a reason. The attestation is not automatic verification. Admins may extend an unexpired unchanged rule up to 7 days from the renewal time, with a reason and expected current expiry; expired rules need a new proposal/approval. The existing expiry job enqueues a reminder in the last 2 hours and a separate expired warning, deduplicated per action and expiry. In-app notifications remain organization-scoped (not individually assigned delivery).
- **Production** deployment remains external to AntFlow. A human merge only changes repository state; it is not evidence that the fix is running. AntFlow has no merge, deploy or promote action. The legacy incident `resolved` status still denotes merge completion; Shield and deployment status are tracked separately.

**Consequences.**
- Every autonomous step is reversible and confined to staging. The two actions that affect real users, blocking traffic and shipping code, stay with a human.
- The canary needs enough synthetic principals to put traffic on both sides of the split (the demo generator spreads legit traffic over `--users` bearer identities). Otherwise it fails closed with "insufficient traffic".
- The `local_docker` adapter cannot block container egress while publishing a port (threat-model limitation). The fixtures make no outbound calls.
- `x-antflow-demo-actor` exists only for the M2/M3 display metrics and never feeds a block or rollback decision. The demo route `POST /demo/canary-scenarios/:name/run` is available only with `ANTFLOW_DEMO=1` and still goes through the real Trust Gate and canary.

## ADR 005 — Three signal sources, one pipeline; LLM reviews are advisory only

**Context.** P3 handled only incidents opened by a manually imported advisory. The spec asks for a team that also finds problems on its own: new CVEs for locked packages (Flow A), weaknesses in the code itself (Flow B), and attacks visible in live traffic (Flow C). It also names three more workers (Gatekeeper, Containment Officer, Triage & Hunt Analyst) that had profiles but no work. Diagrams: `docs/diagrams/p4-signal-convergence.svg`, `docs/diagrams/p4-worker-swimlane.svg`, `docs/diagrams/p4-completion.md` *(P4 plan archived in git history at `5ea4b54`)*.

**Decision.**
- **One pipeline.** Every source opens an incident with `source` `cve`, `audit` or `runtime` and enters the same steps. From exploit onward the subject is an `ExploitSubject`: an advisory (package and version) or an `AuditHypothesis` (vuln class from a total CWE map, files contained to the target root, entrypoints). No exploit, containment, Trust Gate or publish rule is relaxed for any source.
- **Flow A** (`ANTFLOW_WATCHDOG=1`, plus manual `POST /security/watchdog/poll` for `org_admin`) polls OSV `querybatch` for every locked package and imports a hit through the same path as a manual import. An incident is opened only on an exact lockfile version match, at most once per (target, advisory id or alias), with `maxNewIncidents` enforced per organization (`orgState(orgId)`) so one noisy tenant never starves another. Composer/Maven matches are real but cannot be graphed, so they stop at `unsupported_runtime` instead of claiming `not_reachable`.
- **Flow B** runs Recon & Threat Modeler in a throwaway worktree, on demand (`POST /security/audits`, org_admin) or on `target.auditSchedule ?? manifest.auditSchedule` (`GET/POST /security/targets/:id/audit-schedule`, audited as `security:target:audit_schedule`). Only hypotheses grounded in real files become incidents.
- **Flow C** (`ANTFLOW_ANOMALY=1`) clusters gateway traffic deterministically (`GET /security/monitoring/anomalies`). The LLM triage only labels a cluster; files come from the code graph, never from the model. Known-signature traffic attaches to the incident that owns the rule, and a cluster key has at most one open runtime incident.
- **Secret-blind subsystem status** (`GET /security/runtime-status`) exposes only booleans, intervals and `lastTick` counters for Watchdog, Anomaly Detector, Audit Scheduler and Slack — never webhook URLs, tokens or keys.
- **Request excerpts** are cut and redacted (PII + secrets) in the asynchronous batch flush, never on the proxy hot path. Hunt replays a newly approved rule over them with the gateway's own matcher.
- **LLM reviews are advisory.** The Containment Officer attaches a false-positive rate (deterministic replay) and a rationale to a proposed rule, and can never change the rule or its status; a human still approves. The Security Gatekeeper reviews a verified diff and can only lower autonomy (2 → 3), never change the Trust Gate verdict. A failed review changes nothing.
- **Egress** (OSV, Slack) goes only through `boundedFetch`: HTTPS on 443, exact-host allowlist, no URL credentials, timeout, byte cap, `redirect: 'error'`, errors that never include the URL.

**Consequences.**
- All three sources share one set of guarantees. A new source only has to produce an `ExploitSubject`.
- The LLM can make the system more cautious, never less. That bounds the damage of a prompt-injected advisory, repo or request.
- Watchdog and anomaly jobs are opt-in, so a dev backend makes no outbound calls by default. The scheduled audit hour is server-local, not per-org.
- PHP/Java remain exposure-only until there is a code graph for them.

## ADR 006 — One-way SOC War Room & Multi-Department Fleet Coordination

**Context.** Operators watching an autonomous 8-worker security team across multiple microservices need to follow *why* workers escalated, proposed a rule, or rejected a patch without opening raw JSON event logs — yet letting workers read a shared chat channel would break Red/Blue information isolation (`AC-05`, held-out variant blindness) and create a cross-incident prompt-injection surface. Diagrams: `docs/diagrams/soc-war-room-chat.svg`, `docs/diagrams/p4-completion.md`.

**Decision.**
- **One-way SSE projection (`SOC War Room Group Chat`).** `WarRoomChatPanel` (`warRoomChat.ts`) is a pure read-only projection of `SecretRedactor`-scrubbed `runtime_events` (`INCIDENT_OPENED`, `RUNTIME_DETECTION`, `EXPLOIT_CONFIRMED`, `HUNT_COMPLETED`, `REMEDIATION_PLAN_READY`, `ROUND_BYPASSED`, `ROUND_HELD`, `TRUST_GATE_RESULT`, `APPROVAL_REQUIRED`, etc.), docked as a compact Telegram-style floating window on the right of the 3D Virtual Office (`right-3 bottom-3`, auto-translating beside `OfficeInspectorPanel`). No composer input exists, and backend context builders (`buildRedContext`, `buildBlueContext`) never read War Room messages.
- **Multi-department campus & peer negotiation (`FleetCoordinationService`, PR #8 `b3c9d07`).** Each org-registered repository maps to its own 8-worker department alongside `Fleet Command` (`targetsRepo.listByOrg(orgId)` strict tenant isolation), rendered together on `CampusViewport3D` (`All Departments` overview and smooth `Camera Fly-to` into individual department rooms, falling back to `OfficeViewport3D` only when zero targets are registered). Cross-service CVE dispatches (`POST /security/fleet/incidents/dispatch`) and peer negotiation messages (`POST /security/fleet/incidents/:id/negotiate`) enforce department participation checks and pass every response through `SecretRedactor`.

**Consequences.**
- Humans get full narrative visibility across concurrent incidents and microservices while Red/Blue prompt isolation remains mathematically unchanged.
- Department roster and inspector views stay scoped to the active department (`visibleDepartmentWorkers`), preventing stale cross-department state.

## ADR 007 — Two-Tier Deterministic Graph Projection & Unified Single-Scene 3D Campus

**Context.** Scaling AntFlow's workspace UI from a single repository to a multi-microservice fleet introduced two visual and performance failure modes:
1. *Code-graph hairballs & IDE creep:* `SecurityCodeGraph` extracts hundreds of AST nodes and edges per service. Rendering raw AST graphs directly in ReactFlow creates unreadable crossing edges ("hairballs"), tempts embedding full code editors (violating the IDE-free non-goal), and risks infinite `/code-snippet` re-fetch loops if inspector selection objects are recreated inline on render.
2. *Multi-room WebGL teardown & Retina GPU fill-rate:* Rendering N×8-worker departments by remounting separate canvases on room switches or rebuilding Three.js room/chibi hierarchies whenever `dept.status` changes destroys walking animations, spikes GPU fill-rate under Retina DPR × full-resolution `UnrealBloomPass`, and desynchronizes HUD nameplates (`workerId` collisions across rooms) from the side roster/inspector.

Diagrams: `docs/diagrams/kg-ui-drilldown.svg`, `docs/diagrams/kg-ui-lenses-dataflow.svg`, `docs/diagrams/architecture.svg`, `docs/diagrams/v63-end-to-end-workflow.svg`.

**Decision.**
- **Two-tier deterministic graph projection (`PR #9`, `eb6e097`).** Split `FleetGraphPage.tsx` into **L1 (`Macro Fleet Topology`)** — combining cross-service `HTTP`/`Kafka`/`MQ`/`gRPC` channels, CVE `dispatchPlan`, and PR #8's multi-department dispatch & per-`incident.id` isolated peer negotiation drafts (`coordinationDrafts.ts`) — and **L2 (`Intra-Service Security Graph`, `GET /security/targets/:id/code-graph`)**. Backend `projectSecurityCodeGraph` (`engine/code-graph/graphProjection.ts`) filters the AST deterministically (`0` LLM tokens) through **4 Security Lenses** (`attack_surface`, `cve_reachability` with conservative fallback on dynamic member calls, `shared_state`, `hubs_blast_radius`), capping output to `<= 150` nodes and `<= 300` edges with zero dangling edges and overlaying active/pending Shield Gateway status plus `incidentId` blast-radius files. Frontend `computeLayeredGraphLayout` (`layeredLayout.ts`) places nodes into 5 semantic columns (`Entrypoints -> Auth Guards -> Call Handlers -> Sinks & Stores -> Peer Channels`) via 1-pass Sugiyama barycenter sorting. Selecting any node/edge opens `GraphInspectorRail` with a memoized primitive-keyed (`useMemo` over `[reqKey, reqTargetId, reqRelativePath, reqLine]` in `snippetRequest.ts`) read-only `GET /security/targets/:id/code-snippet` (`extractContainedCodeSnippet`: `<= 25` lines contained via `resolveContainedPath` and scrubbed by `SecretRedactor`, zero Monaco/editor). `ImpactBlock.tsx` deep-links incidents directly into the matching lens (`deriveIncidentGraphIntent`).
- **Unified single-scene 3D Cybernetic Campus (`PR #10`, `e5e10d7`).** Render `Fleet Command` (`z = -15`) and all `dept:<targetId>` 8-worker islands (`z = 13`) simultaneously inside one persistent `<CampusViewport3D>` (`OrthographicCamera` + damped `MapControls` smooth `Camera Fly-to`, zero canvas remount). Key room geometry and per-island `OfficeAgentManager` instances strictly on structural `roomTopologyKey` (`id:kind`) while updating floor optical conduits and status frames independently via `conduitStateKey`, so `idle <-> active <-> negotiating` transitions never tear down rooms or reset walking chibis. Route dual-layer PCB conduits (`Command Bus` amber + `Service Mesh` HTTP/Kafka GLSL comet-shader pulses in `campusConduits.ts`) strictly between exterior Edge Gateway Pylons. Scope HUD nameplate highlights and side panels via `effectiveSelectedScopedId` (`dept:...::...`), Smart LOD (`zoom < 1.35`), `visibleDepartmentWorkers`, and shared `elevateWorkerForDepartment` status honesty. Bound GPU fill-rate via `WebGLRenderer({ antialias: false })` + `samples: 4` `HalfFloatType` MSAA render target + CSS-`1x` `UnrealBloomPass` + `ResizeObserver` DPR sync, driving all character/pulse motion inside `requestAnimationFrame` with zero per-frame React state updates.

**Consequences.**
- Operators drill seamlessly from fleet-wide microservice attack paths down to bounded, human-readable intra-service lenses and 25-line redacted code slices (`<= 1` fetch per selection) without ever turning AntFlow into an IDE.
- All departments animate concurrently on one 60fps WebGL stage with consistent status across 3D chibis, HUD nameplates, roster, inspector, and the right-dock 1-way `SOC War Room`.

## Sources for integration design (verified November 2026)

- Code - OSS license: https://github.com/microsoft/vscode
- Codex app-server/harness: https://developers.openai.com/blog/codex-as-a-platform
- Claude Agent SDK overview: https://platform.claude.com/docs/en/cli-sdks-libraries/overview
- Electron hardening: https://www.electronjs.org/docs/latest/tutorial/security
- GitHub pull-request API: https://docs.github.com/en/rest/pulls
