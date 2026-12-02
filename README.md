<div align="center">

# AntFlow

**A 24/7 AI security response team that finds, proves and fixes vulnerabilities — and still leaves the final call to a human.**

*MoMo Techday · Imagine the Future Workspace — Human-Centered · AI-Powered*

![AntFlow](assets/login.png)

</div>

---

## Why AntFlow

A new CVE, a bug report or a strange traffic spike usually starts a slow manual loop: someone has to check whether the bug is real, whether the code is affected, write a fix and prove that the fix holds. That loop takes days or weeks. Attackers need minutes.

AntFlow runs that loop with a team of AI agents and closes it in minutes. It does not trust its own agents blindly:

- **Red agents attack** the real system in an isolated sandbox to turn a signal into a working exploit.
- **An independent judge** replays the exploit on a fresh copy of the system. Only a confirmed verdict opens an incident.
- **Blue agents fix** the bug, and Red attacks the patch again until it holds.
- **A human approves** the Draft PR. No agent can push code, open a PR, merge or deploy.

## How it works

![From a security signal to a human-approved fix](docs/diagrams/readme/antflow-overview-dark.png)

1. **Signals.** There are three ways in, and all of them feed the same pipeline:
   - **OSV watchdog:** checks the lockfiles of every onboarded system.
   - **Audits and reports:** scheduled audits, or a bug report from an engineer.
   - **Runtime anomalies:** unusual traffic seen by the Shield Gateway.
2. **Red-team campaign.** `red-lead` maps the attack surface and hands the work to specialist agents. These include threat modelling, authorization probing, race hunting, identity provisioning and exploit writing. The campaign runs against the whole multi-service system on an internal-only Docker network.
3. **Judge.** `arbiter-judge` gets each candidate and rebuilds a clean copy of the system to replay the exploit. A `confirmed` verdict only stands if it cites a recorded PoC replay and a control run. Anything less is downgraded.
4. **Blue fixes, Red re-attacks.** `root-cause-analyst`, `patch-author` and `regression-writer` produce a fix, and `patch-breaker` tries to break it. Patch verification then runs three checks: the repo's tests, a fresh judge session against the patched service, and a diff-integrity check.
5. **Human gate.** The verified patch waits as a Draft PR approval. Every agent action is recorded in the audit trail as `agent:<name>`.

## The team

There are 21 markdown agents in four teams. Each agent is one file in [`backend/src/workforce/agents/`](backend/src/workforce/agents/), and its frontmatter declares its tools, effort, stage and step budget.

| Team | Role | Agents |
|---|---|---|
| **Red** | Attack and prove | `red-lead`, `surface-mapper`, `threat-modeler`, `authz-prober`, `state-race-hunter`, `open-hunter`, `identity-provisioner`, `exploit-author`, `path-verifier`, `patch-breaker`, `skill-improver` |
| **Blue** | Fix and contain | `root-cause-analyst`, `patch-author`, `regression-writer`, `containment-reviewer`, `patch-strategy-improver` |
| **Arbiter** | Decide | `arbiter-judge`, `gatekeeper-reviewer` |
| **Intel** | Read the outside world | `advisory-analyst`, `anomaly-triage`, `threat-intel-digest` |

Org admins pick the model, effort ceiling and on/off switch for each team or agent in the UI. A per-agent override beats the team default, which beats the org default.

## Guardrails live in code, not in prompts

| Guarantee | Where it is enforced |
|---|---|
| An agent can only call the tools its markdown lists | `assertToolsAllowlisted`, checked when agents load (a violation stops boot) and again on every call |
| Push, PR, patch apply and containment apply are never callable by any agent | `HUMAN_GATED_SCOPES` in [`agentPermissions.ts`](backend/src/workforce/harness/agentPermissions.ts) |
| Red and Arbiter never write a worktree; Intel never writes one or runs a sandbox | Team ceilings, checked on every scoped call and audited (allow and deny) |
| Only a judge verdict backed by evidence opens an incident | [`verdictBoundary.ts`](backend/src/workforce/roles/arbiter/) |
| Approvals are single-use per action fingerprint | `ApprovalRequest` state machine: `pending → approved → consumed` |
| Containment rules always wait for a human, expire within 7 days, and are never lifted by a rollback | [`shield/containment/`](backend/src/shield/containment/) |
| Secrets never reach the browser, logs, audit payloads or LLM context | Scrubbed child env, `SecretRedactor`, `boundedFetch` with an exact-host allowlist |

## Proof: a real end-to-end run

On 2026-12-02, an engineer reported one suspected bug in **PayMesh**, a multi-service payment system that was onboarded only through its repository link. From that one report, the team:

- **Confirmed the reported bug** (MCP manifest poisoning) and **found three more on its own**: SSRF through a webhook `callbackUrl`, a repeated rebate credit, and a second MCP variant.
- **Ran 13 agent runs for $3.93** in a single focused campaign.
- **Produced verified patches** that are waiting as Draft PR approvals. One incident needed more than three Red↔Blue rounds and was escalated to a human instead of being forced through.

![The 3D virtual office during the live run](assets/final-office-live-run.png)

*The virtual office during the run. There is one room per team and one desk per active agent run; here the Red room is active and `identity-provisioner` is at work.*

The first full run (2026-12-01) confirmed 5 bugs and verified a patch. Details are in [`docs/evidence/2026-12-01-red-team-v2-e2e/`](docs/evidence/2026-12-01-red-team-v2-e2e/README.md).

## Inside the app

| View | What you do there |
|---|---|
| **Overview** | Exposure clock, verified-patch rate, agent spend, scope denials |
| **Signal Sources** | Watchdog feed, new security audit, engineer bulletins |
| **Campaigns** | Live agent tree, coverage, judge sessions, steering (pause, hint, stop) |
| **Incidents** | Red↔Blue rounds, evidence, VEX, patch verification |
| **Approvals** | Draft PRs, containment rules, learned skills and playbooks (four-eyes) |
| **Office** | A 3D view of the team at work |
| **Settings** | Per-team and per-agent models, providers, rules of engagement |

## Tech stack

| Layer | Stack |
|---|---|
| Backend | Node.js, Fastify 5, Drizzle ORM on SQLite (`node:sqlite`), Zod v4 |
| Agents | Markdown agent definitions, a tool-calling harness, any OpenAI- or Anthropic-compatible provider |
| Sandbox | Hardened Docker: read-only rootfs, dropped capabilities, `--internal` networks |
| Frontend | React 19, TypeScript, Vite 8, Zustand, Three.js |
| Deploy | GitHub Actions to an Azure VM (nginx + systemd) |

## Getting started

There is no root `package.json`. The backend and the frontend are two separate npm projects.

```bash
# Backend: control-plane API on :4310, Shield Gateway on :4330
cd backend && cp .env.example .env && npm install && npm run dev

# Frontend: http://127.0.0.1:4173 (proxies /api to the backend)
cd frontend && cp .env.example .env && npm install && npm run dev
```

The database schema is one migration, [`0001_schema.sql`](backend/src/db/migrations/0001_schema.sql). A fresh database is created on first start.

The autonomous sources are off by default, so local development makes no outbound calls:

| Variable | What it turns on |
|---|---|
| `ANTFLOW_WATCHDOG=1` | OSV polling |
| `ANTFLOW_ANOMALY=1` | Runtime anomaly clustering |
| `ANTFLOW_SLACK_WEBHOOK_URL` | Slack alerts |

Targets are never stored in this repository. You onboard a system by pasting its repository link in the UI, and the clone goes under `ANTFLOW_TARGETS_ROOT`.

```bash
# Verify
cd backend  && npm run typecheck && npm test && npm run build
cd frontend && npm run check && npm run build
```

## Repository layout

```
backend/src/
  workflow/    signals (OSV · audit · runtime), campaigns, incidents, pipeline
  workforce/   agents/<team>/*.md, harness, permissions, judge and patch verification
  shield/      gateway, containment, staging canary rollouts
  platform/    auth, agent settings, governance, targets and rules of engagement
  engine/      code graph, hardened sandbox, guardrails
frontend/src/  features/ (overview, campaigns, incidents, approvals, office, …)
docs/          PRD/SRS, design docs, diagrams, evidence
```

## Documentation

| Document | Contents |
|---|---|
| [`docs/[SPEC] - General.md`](docs/%5BSPEC%5D%20-%20General.md) | Canonical PRD/SRS (Vietnamese) |
| [`backend/src/workflow/README.md`](backend/src/workflow/README.md) | Every pipeline step and which agent runs where |
| [`docs/red-team-engine-design.md`](docs/red-team-engine-design.md) | Red-team engine and judge design |
| [`backend/README.md`](backend/README.md) | Backend walkthrough: modules, APIs, invariants |
| [`AGENTS.md`](AGENTS.md) | Engineering and security guide, current status |
| [`docs/evidence/2026-12-01-red-team-v2-e2e/`](docs/evidence/2026-12-01-red-team-v2-e2e/README.md) | First full end-to-end run on PayMesh, with screenshots |

## License

Copyright (c) 2026 [Phuc-Khang Nguyen](https://github.com/khang1108) & [Nguyen-Huy Le-Huu](https://github.com/huylhn1810).

AntFlow is dual-licensed:

- **Open source:** [`AGPL-3.0-only`](./LICENSE). If you modify AntFlow, or run a modified version as a network service, you must release the full source under the same license.
- **Commercial:** a license without the AGPL obligations is available from the copyright holder. See [NOTICE](./NOTICE).

The "AntFlow" name and brand assets belong to the copyright holder. External contributions require a CLA.
