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
│   ├── campaignBlackboard.ts    # append-only per-campaign blackboard (entries + candidates)
│   ├── agentRuntime.ts          # runs one markdown agent definition on runWorkerLoop
│   ├── definitions/             # Zod-validated loader for agents/, playbooks/ and skills/ markdown
│   ├── orchestrator/            # campaignRunner (red-lead, mandatory coverage), campaignTools
│   ├── engagement/              # stage-engagement agents: blueTeam (root-cause → patch → regression test),
│   │                            # patchBreaker (Red re-attack), variantAdversary (held-out writer)
│   └── principals.ts            # {{principal:x}} placeholders: masked in prompts, substituted at send time
├── agents/{red,blue}/           # agent markdown (frontmatter: owner_worker, tools, stage, max_steps)
├── playbooks/                   # api1-bola, api6-flow-race, advisory-verify, hypothesis-verify
├── skills/<id>/SKILL.md         # domain skill packs (YAML frontmatter; owasp-deep, fintech-superapp-tt77, ...)
│                                #   + skillVersions.repository.ts (org-approved versions served by load_skill)
│
└── roles/<slug>/                # one folder per core worker; folder name == CoreWorkerSlug
    │                            # each holds profile.ts (identity, JD, capability templates) + agent code
    ├── threat-intel-analyst/    # OSV advisory digest & symbol extraction
    ├── recon-threat-modeler/    # profile only: owns red-lead & surface-mapper agents
    ├── triage-hunt-analyst/     # redacted gateway anomaly cluster triage
    ├── red-team-verifier/       # Red Team Operator: owns campaign hunters, patch-breaker and variant-adversary
    ├── containment-officer/     # legit-traffic replay & containment rationale (advisory)
    ├── patch-engineer/          # Blue Team Engineer: root-cause patching, dep upgrade & change classifier
    ├── arbiter/                 # differentialOracle, controlDerivation, invariants, FrozenImpactOracle, scenarioRunner.mjs, engagementLoop, TrustGate G1-G7 & variants/ (incl. adversary/ held-out store, trustGate-only read)
    └── security-gatekeeper/     # post-TrustGate sibling & compliance diff review (advisory)
```

## Security & Information-Separation Invariants

1. **Persistent Worker Identity:** Every tool call in `harness/tools.ts` checks `capabilityGrantRepository.listEffectiveByWorker()` against the persistent `DigitalWorker` record in `../platform/workers/` (via `platform/workers/iamGate.ts`).
2. **Held-Out Variant Isolation:** Only `roles/arbiter/trustGate.ts` may import `roles/arbiter/variants/heldOut.ts` (enforced by static import tests). Neither Red nor Blue ever sees `G3` held-out variants or `FrozenImpactOracle` JSON probes.
