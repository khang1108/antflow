# Workflow — when the 8 workers run

Start here to follow the response-team algorithm end to end. This directory owns **when** things
happen; **who** the workers are and **how** they reason lives in [`../workforce/`](../workforce/README.md).

```text
workflow/
├── signals/            # the three ways an incident is born
│   ├── intel/          # Flow A — OSV/CVE advisories, lockfiles, contextual watchdog
│   ├── audit/          # Flow B — POST /security/audits, scheduled audits (Recon)
│   └── runtime/        # Flow C — gateway telemetry, anomaly clusters (Triage), post-containment hunt
├── incident/           # Incident aggregate: service, repository, state machine, metrics, detail view
└── pipeline/           # the ordered steps every incident runs through
    ├── incidentPipeline.ts       # runner + publish step
    ├── 01-intake.step.ts         # Threat Intel Analyst
    ├── 02-reachability.step.ts   # deterministic code graph (0 LLM tokens)
    ├── 03-exploit.step.ts        # Red Team Operator + Arbiter (freeze oracle)
    ├── 04-contain.step.ts        # containment rule proposal (human approves)
    ├── 05-engagement.step.ts     # Red <-> Blue rounds, Arbiter, Trust Gate, Gatekeeper
    └── 06-rollout.step.ts        # staging canary (level 2) or fall through to publish
```

## End-to-end flow

```mermaid
flowchart TD
    A["Flow A: signals/intel<br/>advisory / watchdog"] --> INC
    B["Flow B: signals/audit<br/>Recon & Threat Modeler"] -->|"one incident per grounded hypothesis"| INC
    C["Flow C: signals/runtime/anomaly.job<br/>Triage & Hunt Analyst"] -->|"verdict -> hypothesis"| INC
    INC(["incident created + pipeline.enqueue()"]) --> S1

    S1["01 intake<br/>Threat Intel Analyst"] --> S2["02 reachability<br/>code graph"]
    S2 -->|"not installed / not reachable"| T1(["terminal"])
    S2 --> S3["03 exploit<br/>Red Team Operator, Arbiter freezes oracle"]
    S3 -->|"no exploit"| T2(["not_exploitable"])
    S3 --> S4["04 contain<br/>rule = pending_approval"]
    S4 --> S5["05 engagement<br/>Blue patches, Red re-attacks, Arbiter judges,<br/>Trust Gate G1-G7, Security Gatekeeper review"]
    S5 -->|"3 rounds exhausted"| ESC(["escalated"])
    S5 --> S6["06 rollout<br/>level 2 staging canary?"]
    S6 --> PUB["publish<br/>Draft PR or ApprovalRequest"]

    S4 -.->|"onProposed"| CO["Containment Officer review<br/>(advisory only)"]
    S4 -.->|"human approves -> onActivated"| HUNT["signals/runtime/hunt.ts<br/>Triage & Hunt replay"]
```

Signals only create incidents and enqueue them. The pipeline reuses intel parsers (`osv`, `lockfile`,
`symbolVerifier`, `advisories.repository` in steps 01–02) but never triggers a signal source.
Outside this directory only `api/`, `bench/` and `container.ts` import `signals/` or `pipeline/`, with two
exceptions: `incident/` is the shared aggregate every layer reads, and worker roles import the signal
data they analyze (`signals/intel/osv`, `signals/runtime/{anomalyHeuristics,hunt}`).
Each step declares `appliesTo` statuses, so a re-run resumes from the right stage instead of replaying.

## The 8 workers: where they live and who triggers them

| Worker (`roleTitle`) | Slug = folder in `workforce/roles/` | Triggered by |
| :--- | :--- | :--- |
| Threat Intel Analyst | `threat-intel-analyst` | `pipeline/01-intake.step.ts` |
| Recon & Threat Modeler | `recon-threat-modeler` | `signals/audit/audits.service.ts` (Flow B) |
| Triage & Hunt Analyst | `triage-hunt-analyst` | `signals/runtime/anomaly.job.ts` (Flow C), `signals/runtime/hunt.ts` (after containment is approved) |
| Red Team Operator | `red-team-verifier` | `pipeline/03-exploit.step.ts`, `pipeline/05-engagement.step.ts` |
| Arbiter | `arbiter` | `pipeline/03`, `04`, `05`; `shield/rollouts/rolloutController.ts` (exploit replay on the candidate) |
| Containment Officer | `containment-officer` | `shield/containment` `onProposed` hook (wired in `container.ts`) |
| Blue Team Engineer | `patch-engineer` | `pipeline/05-engagement.step.ts` |
| Security Gatekeeper | `security-gatekeeper` | `pipeline/05-engagement.step.ts` (can only lower autonomy 2 -> 3) |

Each role folder holds `profile.ts` (identity, JD, capability templates) next to the agent code. The
ordered list is [`../workforce/registry.ts`](../workforce/registry.ts); provisioning and the
grant-escalation checks stay in [`../platform/workers/coreWorkers.ts`](../platform/workers/coreWorkers.ts).

## Invariants that cross this directory

- Containment is always `pending_approval` until a human approves; a canary rollback never lifts it.
- LLM reviews (Containment Officer, Security Gatekeeper) are advisory: they never change a rule and
  can only lower autonomy.
- No step merges a PR or deploys to production. `publish` opens a Draft PR or files an `ApprovalRequest`.
