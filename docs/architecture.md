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

## Sources for integration design (verified November 2026)

- Code - OSS license: https://github.com/microsoft/vscode
- Codex app-server/harness: https://developers.openai.com/blog/codex-as-a-platform
- Claude Agent SDK overview: https://platform.claude.com/docs/en/cli-sdks-libraries/overview
- Electron hardening: https://www.electronjs.org/docs/latest/tutorial/security
- GitHub pull-request API: https://docs.github.com/en/rest/pulls
