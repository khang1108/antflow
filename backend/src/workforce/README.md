# Workforce — who the 8 workers are and how they reason

This directory holds the **cognitive & execution plane** for AntFlow's 8 Core Digital Workers, cleanly separated from persistent worker identity/IAM (`../platform/workers/`), deterministic static/sandbox engines (`../engine/`), and the orchestration that decides *when* each worker runs (`../workflow/`, read its README first).

## Directory Layout

```text
workforce/
├── registry.ts                  # CORE_WORKER_PROFILES in canonical order (assembled from roles/*/profile.ts)
├── profile.ts                   # CoreWorkerSlug / CoreWorkerProfile types
├── harness/                     # Shared agent execution loop, memory, context, tools, and skills
│   ├── agentHarness.ts          # Hybrid-FSM loop, scratchpad, observation compaction, progress budget
│   ├── architectureMemory.ts    # Commit-scoped (orgId, targetId, commitSha) architecture profile store
│   ├── contextPack.ts           # Role-scoped context pack builder (Red vs Blue information separation)
│   ├── counterexampleRegistry.ts# Sanitized counterexample memory (zero oracle/held-out leakage)
│   ├── engagementRuntime.ts     # Shared tool/prompt runtime binding for Red/Blue engagement rounds
│   ├── incidentBlackboard.ts    # Shared per-incident memory read by Red/Blue engagement agents
│   ├── exploitSubject.ts        # Unified subject adapter (CVE advisory vs Recon/Runtime hypothesis)
│   ├── limits.ts                # Shared step & node wall-clock bounds
│   ├── tools.ts                 # IAM-gated security toolset
│   └── skills/                  # Markdown domain skill packs (owasp-deep, fintech-superapp-tt77, ...)
│
└── roles/<slug>/                # one folder per core worker; folder name == CoreWorkerSlug
    │                            # each holds profile.ts (identity, JD, capability templates) + agent code
    ├── threat-intel-analyst/    # OSV advisory digest & symbol extraction
    ├── recon-threat-modeler/    # single & hierarchical CPG threat modeling
    ├── triage-hunt-analyst/     # redacted gateway anomaly cluster triage
    ├── red-team-verifier/       # Red Team Operator: round-0 exploitPhase, PTT tree & re-attack agent
    ├── containment-officer/     # legit-traffic replay & containment rationale (advisory)
    ├── patch-engineer/          # Blue Team Engineer: root-cause patching, dep upgrade & change classifier
    ├── arbiter/                 # FrozenImpactOracle, scenarioRunner.mjs, engagementLoop, TrustGate G1-G7 & variants/
    └── security-gatekeeper/     # post-TrustGate sibling & compliance diff review (advisory)
```

## Security & Information-Separation Invariants

1. **Persistent Worker Identity:** Every tool call in `harness/tools.ts` checks `capabilityGrantRepository.listEffectiveByWorker()` against the persistent `DigitalWorker` record in `../platform/workers/` (via `platform/workers/iamGate.ts`).
2. **Held-Out Variant Isolation:** Only `roles/arbiter/trustGate.ts` may import `roles/arbiter/variants/heldOut.ts` (enforced by static import tests). Neither Red nor Blue ever sees `G3` held-out variants or `FrozenImpactOracle` JSON probes.
