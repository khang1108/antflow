# Workflow — when the 8 workers run

Start here to follow the response-team algorithm end to end. This directory owns **when** things
happen; **who** the workers are and **how** they reason lives in [`../workforce/`](../workforce/README.md).

```text
workflow/
├── signals/            # the three ways an incident is born
│   ├── intel/          # Flow A — OSV/CVE advisories, lockfiles, contextual watchdog
│   ├── audit/          # Flow B — POST /security/audits, scheduled audits (red-team campaign)
│   └── runtime/        # Flow C — gateway telemetry, anomaly clusters (Triage), post-containment hunt
├── campaign/           # campaign driver (targetCampaign), advisory chain (design §6) + VEX, systems,
│                       # judge evidence, suppression rules, playbook versions, activation requests,
│                       # rules of engagement, invariants, feedback, campaign/catalog views
├── incident/           # Incident aggregate: service, repository, state machine, metrics, detail view
└── pipeline/           # the ordered steps every incident runs through
    ├── incidentPipeline.ts       # runner + publish step
    ├── 03-campaign.step.ts       # takes over the judge-confirmed candidate the incident was opened for
    ├── 04-contain.step.ts        # containment rule proposal (human approves)
    ├── 05-engagement.step.ts     # fix target, Red <-> Blue rounds, §9 checks (tests, judge, integrity), Gatekeeper
    └── 06-rollout.step.ts        # staging canary (level 2) or fall through to publish
```

## End-to-end flow

```mermaid
flowchart TD
    A["Flow A: signals/intel<br/>advisory / OSV watchdog / threat watchdog"] --> CH["campaign/advisoryChain<br/>1 installed? 2 called? 3 triggerable? 4 exploitable?"]
    CH -->|"stops early"| VEX(["VEX statement only, no incident"])
    A -->|"contextual hit (threat watchdog)"| FOC
    B["Flow B: signals/audit<br/>full campaign on a system (red-lead + hunters)"] --> CAMP
    C["Flow C: signals/runtime/anomaly.job<br/>Triage & Hunt Analyst"] -->|"probe-worthy cluster"| FOC["focused campaign<br/>(audit run, trigger runtime/watchdog,<br/>playbooks + observed routes)"]
    CH -->|"step 4"| CAMP
    FOC --> CAMP["red-team campaign<br/>hunters probe one exploration instance"]
    CAMP --> J{{"arbiter-judge session per candidate<br/>fresh system instance, cites recorded requests"}}
    J -->|"rejected / needs_more_evidence"| NOINC(["no incident; campaign inconclusive or clean"])
    J -->|"confirmed"| INC(["incident created + pipeline.enqueue()"])
    INC --> S1

    S1["03 campaign<br/>loads the confirmed candidate"] --> S4["04 contain<br/>rule = pending_approval"]
    S4 --> S5["05 engagement<br/>root-cause-analyst picks fix repo, Blue patches, Red re-attacks,<br/>checks: repo tests -> judge 'patch' session -> integrity; Gatekeeper review"]
    S5 -->|"round budget exhausted"| ESC(["escalated"])
    S5 --> S6["06 rollout<br/>level 2 staging canary?"]
    S6 --> PUB["publish<br/>Draft PR or ApprovalRequest"]

    S4 -.->|"onProposed"| CO["Containment Officer review<br/>(advisory only)"]
    S4 -.->|"human approves -> onActivated"| HUNT["signals/runtime/hunt.ts<br/>Triage & Hunt replay"]
```

No signal opens an incident by itself. Every incident (`cve`, `audit`, `runtime`) exists only because an
arbiter-judge session confirmed a campaign candidate (design §7, §14.7): the advisory chain in
`campaign/advisoryChain.ts` answers installed / called / triggerable first (one VEX statement per exit),
and Flow C plus the threat watchdog start a *focused* campaign (`audits.service` `startFocusedRun`, kind
`runtime`) on the observed routes. An active suppression rule rejects a matching candidate before the
judge; rules of engagement refuse out-of-scope probes from hunters and the judge alike. The pipeline
never triggers a signal source.
Outside this directory only `api/` and `container.ts` import `signals/` or `pipeline/`, with two
exceptions: `incident/` is the shared aggregate every layer reads, and worker roles import the signal
data they analyze (`signals/intel/osv`, `signals/runtime/{anomalyHeuristics,hunt}`).
Each step declares `appliesTo` statuses, so a re-run resumes from the right stage instead of replaying.

## The 8 workers: where they live and who triggers them

| Worker (`roleTitle`) | Slug = folder in `workforce/roles/` | Triggered by |
| :--- | :--- | :--- |
| Threat Intel Analyst | `threat-intel-analyst` | `campaign/advisoryChain.ts` (advisory digest, step 2; owns `advisory-analyst`, step 3) |
| Recon & Threat Modeler | `recon-threat-modeler` | owns `red-lead`, `threat-modeler`, `surface-mapper` in every campaign (`campaign/targetCampaign.ts`) |
| Triage & Hunt Analyst | `triage-hunt-analyst` | `signals/runtime/anomaly.job.ts` (Flow C: decides whether a cluster is worth a focused campaign), `signals/runtime/hunt.ts` (after containment is approved) |
| Red Team Operator | `red-team-verifier` | owns the campaign hunters (`authz-prober`, `state-race-hunter`, `path-verifier`, `exploit-author`, `open-hunter`), `identity-provisioner` and `skill-improver`; `patch-breaker` in `pipeline/05-engagement.step.ts` |
| Arbiter | `arbiter` | owns `arbiter-judge`: one session per candidate inside every campaign and one `patch` session per Blue candidate in `pipeline/05`; `shield/rollouts/rolloutController.ts` (canary replay of the frozen confirmed claim) |
| Containment Officer | `containment-officer` | `shield/containment` `onProposed` hook (wired in `container.ts`) |
| Blue Team Engineer | `patch-engineer` | `pipeline/05-engagement.step.ts` (`root-cause-analyst` picks the fix repo, `patch-author`, `regression-writer`) |
| Security Gatekeeper | `security-gatekeeper` | `pipeline/05-engagement.step.ts` (can only lower autonomy 2 -> 3) |

Each role folder holds `profile.ts` (identity, JD, capability templates) next to the agent code. The
ordered list is [`../workforce/registry.ts`](../workforce/registry.ts); provisioning and the
grant-escalation checks stay in [`../platform/workers/coreWorkers.ts`](../platform/workers/coreWorkers.ts).

## Invariants that cross this directory

- Only the arbiter-judge confirms, and only with cited requests it recorded itself on a fresh system
  instance (a PoC replay plus a control); every judge tool call goes through the runtime IAM gate.
- A campaign closes `closed_clean` only when every cell carries evidence in the cell's own context
  (method, principal, ownership), no cell is blocked and no candidate is unresolved.
- Learned artifacts (suppression rules, skill versions, playbook versions) activate only through an
  activation request decided by a second engineer (never the proposer).
- Containment is always `pending_approval` until a human approves; a canary rollback never lifts it.
- LLM reviews (Containment Officer, Security Gatekeeper) are advisory: they never change a rule and
  can only lower autonomy.
- No step merges a PR or deploys to production. `publish` opens a Draft PR or files an `ApprovalRequest`.
