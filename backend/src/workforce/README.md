# Workforce — the agents and how they reason

The 24/7 response team is a set of **markdown agents in four teams** (`red`, `blue`, `arbiter`, `intel`).
There is no persistent worker, job description, lifecycle or capability grant
(`docs/plans/2026-12-02-agents-not-workers.md`). This directory holds the agent definitions, the shared
execution harness and the TypeScript that drives each family of agents. *When* an agent runs is decided
by [`../workflow/`](../workflow/README.md) (read its README first).

## Directory layout

```text
workforce/
├── agents/<team>/*.md           # one file per agent: frontmatter (name, team, effort, tools, skills,
│   │                            # playbooks, max_steps, stage, output) + system prompt / Boundaries
│   ├── red/                     # red-lead, surface-mapper, threat-modeler, identity-provisioner, authz-prober,
│   │                            # exploit-author, state-race-hunter, open-hunter, path-verifier,
│   │                            # patch-breaker, skill-improver
│   ├── blue/                    # root-cause-analyst, patch-author, regression-writer,
│   │                            # patch-strategy-improver, containment-reviewer
│   ├── arbiter/                 # arbiter-judge, gatekeeper-reviewer
│   └── intel/                   # advisory-analyst, threat-intel-digest, anomaly-triage
├── playbooks/*.playbook.md      # OWASP API playbooks + advisory/hypothesis verification (the coverage floor)
├── skills/<id>/SKILL.md         # domain skill packs, + skillVersions.repository.ts (org-approved versions)
├── harness/
│   ├── agentHarness.ts          # the loop (generateText + prepareStep, compaction, progress budget)
│   ├── agentRuntime.ts          # runs one markdown agent (allowlist check, model, finish_task)
│   ├── agentPermissions.ts      # HUMAN_GATED_SCOPES, team ceilings, TOOL_ACTION_SCOPES, enforceAgentScope
│   ├── tools.ts                 # scope-checked security tools (code graph, files, sandbox, probes, ...)
│   ├── principals.ts            # {{principal:x}} placeholders, substituted only at send time
│   ├── exploitSubject.ts        # CVE advisory vs hypothesis subject adapter
│   ├── definitions/             # Zod-validated loader for agents, playbooks and skills (shippedAgents, requireAgent)
│   ├── campaign/                # red-lead runner, shared step budget, blackboard, cell coverage,
│   │                            # steering, system instances, agent-run ledger
│   └── engagement/              # Red <-> Blue loop: blueTeam, patchBreaker, fixTargetSelection,
│                                # incidentBlackboard, contextPack, engagementAgent/Runtime
└── roles/<area>/                # TypeScript behind a family of agents (folder names are historical)
    ├── arbiter/                 # judge.ts (arbiter-judge), verdictBoundary, patchVerification, scenario runner
    ├── security-gatekeeper/     # gatekeeperReview.ts (gatekeeper-reviewer, advisory: can only lower autonomy)
    ├── containment-officer/     # containmentReview.ts (containment-reviewer, advisory: never changes a rule)
    ├── patch-engineer/          # changeClassifier, dependencyUpgrade (deterministic Blue helpers)
    ├── threat-intel-analyst/    # threatIntel.ts (threat-intel-digest)
    └── triage-hunt-analyst/     # triage.ts (anomaly-triage)
```

## Invariants

1. **Permissions are code.** An agent only receives the tools its markdown lists. `HUMAN_GATED_SCOPES`
   (push, PR, patch apply, containment apply) are never callable by any agent, and each team has a ceiling
   (red/arbiter: no worktree write; intel: no worktree write, no sandbox). Both are checked at definition
   load (boot fails) and on every scoped tool call; every allow and deny is audited as `agent:<name>`.
2. **Models come from agent settings.** Agent override → team default → org default provider; the effort
   setting is a ceiling. A disabled team or agent raises `AgentDisabledError` and is never run.
3. **Red/Blue separation.** `contextPack.ts` gives Blue only sanitized winning request sequences and Red
   only public variants and patched file paths; the judge runs on a fresh system instance per candidate and
   `verdictBoundary.ts` downgrades any verdict that does not cite a recorded PoC replay and a control.
4. **LLM reviews are advisory.** `gatekeeper-reviewer` can only lower autonomy; `containment-reviewer`
   never changes a containment rule or its status.
