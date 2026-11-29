# AntFlow Agents — Harness & 8 Core Digital Worker Roles

This directory holds the **cognitive & execution plane** for AntFlow's 8 Core Digital Workers, cleanly separated from persistent worker identity/IAM persistence (`../workers/`) and deterministic static/sandbox engines (`../engine/`).

## Directory Layout

```text
agents/
├── harness/                     # Shared agent execution loop, memory, context, tools, and skills
│   ├── agentHarness.ts          # Hybrid-FSM loop, scratchpad, observation compaction, progress budget
│   ├── architectureMemory.ts    # Commit-scoped (orgId, targetId, commitSha) architecture profile store
│   ├── contextPack.ts           # Role-scoped context pack builder (Red vs Blue information separation)
│   ├── counterexampleRegistry.ts# Sanitized counterexample memory (zero oracle/held-out leakage)
│   ├── engagementRuntime.ts     # Shared tool/prompt runtime binding for Red/Blue engagement rounds
│   ├── exploitSubject.ts        # Unified subject adapter (CVE advisory vs Recon/Runtime hypothesis)
│   ├── limits.ts                # Shared step & node wall-clock bounds
│   ├── tools.ts                 # IAM-gated security toolset
│   └── skills/                  # Markdown domain skill packs (owasp-deep, fintech-superapp-tt77, ...)
│
└── roles/                       # 1-to-1 execution logic for all 8 Core Digital Workers
    ├── threat-intel/            # threat-intel-analyst: OSV advisory digest & symbol extraction
    ├── recon/                   # recon-threat-modeler: Single & hierarchical CPG threat modeling
    ├── triage-analyst/          # triage-hunt-analyst: Redacted gateway anomaly cluster triage
    ├── red-team/                # red-team-verifier: Round-0 exploitPhase, PTT tree & re-attack agent
    ├── containment-officer/     # containment-officer: Legit-traffic replay & containment rationale
    ├── blue-team/               # patch-engineer: Root-cause patching, dep upgrade & change classifier
    ├── arbiter/                 # arbiter: FrozenImpactOracle, scenarioRunner.mjs, engagementLoop, TrustGate G1-G7 & variants/
    └── gatekeeper/              # security-gatekeeper: Post-TrustGate sibling & compliance diff review
```

## Security & Information-Separation Invariants

1. **Persistent Worker Identity:** Every tool call in `harness/tools.ts` checks `capabilityGrantRepository.listEffectiveByWorker()` against the persistent `DigitalWorker` record in `../workers/`.
2. **Held-Out Variant Isolation:** Only `roles/arbiter/trustGate.ts` may import `roles/arbiter/variants/heldOut.ts` (enforced by static import tests). Neither Red nor Blue ever sees `G3` held-out variants or `FrozenImpactOracle` JSON probes.
