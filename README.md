<div align="center">

# AntFlow

**A 24/7 AI security response team that finds, proves, and patches vulnerabilities in isolated sandboxes — while leaving every release decision to a human.**

[![Release](https://img.shields.io/github/v/release/khang1108/digital-workers-studio?label=release&color=brightgreen)](https://github.com/khang1108/digital-workers-studio/releases/tag/v0.1.0)
[![License: AGPL-3.0-only](https://img.shields.io/badge/License-AGPL--3.0--only-blue.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522-339933?logo=node.js&logoColor=white)](./backend/package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](./backend/tsconfig.json)
[![Sandbox](https://img.shields.io/badge/Sandbox-Hardened%20Docker-2496ED?logo=docker&logoColor=white)](./docker/Dockerfile.sandbox)

<p>
  <a href="#key-features">Key Features</a> ·
  <a href="#how-it-works">How It Works</a> ·
  <a href="#security-model">Security Model</a> ·
  <a href="#live-run-proof">Live Run Proof</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#documentation">Documentation</a>
</p>

<img src="assets/final-office-live-run.png" alt="AntFlow 3D virtual office during a live Red-team campaign" width="100%" />

<sub><em>AntFlow's 3D virtual office during a live campaign — one room per team and one desk per active agent run.</em></sub>

</div>

---

## Why AntFlow

When a new CVE drops, an engineer files a bug report, or production traffic spikes unexpectedly, security teams fall into a slow manual loop: verify whether the bug is real, trace whether the service is actually reachable, write a fix, and prove the fix holds. That loop takes days or weeks. Attackers need minutes.

**AntFlow** automates that investigation-to-patch loop with a team of specialized AI agents — without trusting any single agent blindly. Red agents must prove an exploit against the real running system, an independent judge replays it on a clean instance before an incident opens, Blue agents patch and re-test against Red, and a human approves the resulting Draft PR.

## Key Features

- **Exploit-First Verification** — Red agents attack the real multi-service system inside an `--internal` Docker network. Only candidates confirmed by an independent `arbiter-judge` on a fresh instance open an incident.
- **Adversarial Red ↔ Blue Patching** — Blue agents diagnose root cause, write the fix, and add regression tests; `patch-breaker` tries to bypass the fix; three-stage verification validates repo tests, a fresh judge session, and diff integrity.
- **Code-Enforced Guardrails** — Tool allowlists, team ceilings, and human-only approval scopes (`push`, `PR`, `patch apply`, `containment apply`) are enforced in backend TypeScript — never left to prompt instructions.
- **Zero-Token Multi-Repo Code Graph** — Deterministic TypeScript & Python AST analysis maps cross-service `HTTP`, `Kafka`, `MQ`, and `gRPC` attack paths and blast radius before spending a single LLM token.
- **Built-in Shield Gateway & Containment** — Reverse-proxy gateway (`:4330`) for runtime anomaly detection, human-approved temporary containment rules (≤ 7 days), and staging canary rollouts.
- **Model-Agnostic Workforce** — 21 markdown-defined agents powered by the Vercel AI SDK (`ai`), supporting Anthropic, OpenAI, Amazon Bedrock, Google, and OpenAI-compatible providers with per-team and per-agent model/effort controls.

## How It Works

![From a security signal to a human-approved fix](docs/diagrams/readme/antflow-overview-dark.png)

1. **Signals** — Three entry points feed the same pipeline:
   - **OSV Watchdog:** continuously checks lockfiles across onboarded services.
   - **Audits & Reports:** scheduled security audits or suspected bugs filed by engineers.
   - **Runtime Anomalies:** unusual traffic clusters observed by the Shield Gateway.
2. **Red-Team Campaign** — `red-lead` maps the attack surface and dispatches specialist agents (threat modeling, authz probing, race hunting, identity provisioning, exploit authoring) against the whole multi-service system on an internal-only Docker network.
3. **Independent Judge** — `arbiter-judge` receives each candidate, spins up a clean copy of the system, and replays the exploit. A `confirmed` verdict only stands if it cites both a recorded PoC replay and a control run; anything less is automatically downgraded.
4. **Blue Fixes, Red Re-Attacks** — `root-cause-analyst`, `patch-author`, and `regression-writer` build a patch in an isolated per-finding Git worktree while `patch-breaker` attempts to break it. Verification runs three gates: repository tests, a fresh judge session against the patched service, and diff integrity.
5. **Human Approval Gate** — Each verified patch waits as an independent Draft PR approval request. Every agent action is recorded in the audit log as `agent:<name>`.

> [!IMPORTANT]
> **Human-in-the-loop by construction:** No agent can push a branch, open a PR, arm a containment rule, merge to `main`, or deploy to production.

## The Agent Workforce

AntFlow ships **21 markdown-defined agents** organized into four teams under [`backend/src/workforce/agents/`](backend/src/workforce/agents/). Each file's frontmatter declares its `team`, `tools` allowlist, `effort`, `stage`, and step budget.

| Team | Mission | Agents |
|---|---|---|
| **Red** | Attack & prove exploitability | `red-lead`, `surface-mapper`, `threat-modeler`, `authz-prober`, `state-race-hunter`, `open-hunter`, `identity-provisioner`, `exploit-author`, `path-verifier`, `patch-breaker`, `skill-improver` |
| **Blue** | Patch & contain | `root-cause-analyst`, `patch-author`, `regression-writer`, `containment-reviewer`, `patch-strategy-improver` |
| **Arbiter** | Verify & gate | `arbiter-judge`, `gatekeeper-reviewer` |
| **Intel** | Triage external & runtime signals | `advisory-analyst`, `anomaly-triage`, `threat-intel-digest` |

<details>
<summary><strong>Model & effort resolution</strong></summary>

Organization admins configure the model, reasoning-effort ceiling, and on/off toggle per team or per agent in **Settings**. Resolution follows a strict precedence chain with no silent fallback:

```text
Per-agent override  →  Team default  →  Organization default provider
```

Disabling a team or agent raises `AgentDisabledError` cleanly (campaigns note and skip, incident pipelines escalate, advisory digests fall back deterministically).

</details>

## Security Model

Guardrails live in backend code, not in prompts:

| Guarantee | Enforcement Point |
|---|---|
| Agents may only invoke tools listed in their markdown definition | `assertToolsAllowlisted` — checked at boot (violations abort startup) and on every tool call |
| `push`, `PR`, `patch apply`, and `containment apply` are never callable by agents | `HUMAN_GATED_SCOPES` in [`agentPermissions.ts`](backend/src/workforce/harness/agentPermissions.ts) |
| Red & Arbiter cannot write worktrees; Intel cannot write worktrees or run sandboxes | Hard team ceilings checked on every scoped call and audited (both allow and deny) |
| Only evidence-backed judge verdicts can open an incident | [`verdictBoundary.ts`](backend/src/workforce/roles/arbiter/) |
| Approvals are single-use per action fingerprint | `ApprovalRequest` state machine (`pending → approved → consumed`) |
| Containment rules require human approval, expire in ≤ 7 days, and survive rollbacks | [`shield/containment/`](backend/src/shield/containment/) |
| Secrets never reach the browser, logs, audit payloads, or LLM context | Scrubbed child env, `SecretRedactor`, and `boundedFetch` with exact-host allowlisting |

> [!CAUTION]
> **Responsible Use:** AntFlow performs active security testing inside isolated Docker containers. Use it only against repositories and systems you own or have explicit written authorization to test, configured with appropriate Rules of Engagement.

## Live Run Proof

On **2026-12-02**, an engineer reported a single suspected bug in **PayMesh**, a multi-service payment system onboarded solely via its repository links. From that one report, AntFlow:

| Metric | Measured Result |
|---|---|
| **Confirmed vulnerabilities** | **4** — confirmed the reported MCP manifest poisoning bug and autonomously discovered 3 more (webhook `callbackUrl` SSRF, repeated rebate credit, second MCP variant) |
| **Campaign cost** | **$3.93** across **13** agent runs in one focused campaign |
| **Remediation outcome** | Verified patches queued as Draft PR approvals; 1 finding requiring > 3 Red ↔ Blue rounds was honestly escalated to a human instead of forced through |

An earlier full-system E2E run (**2026-12-01**) confirmed 5 vulnerabilities and verified a patch through all three verification gates. Full traces, diagrams, and screenshots live in [`docs/evidence/2026-12-01-red-team-v2-e2e/`](docs/evidence/2026-12-01-red-team-v2-e2e/README.md).

<details open>
<summary><strong>Product UI Screenshots (from the live PayMesh E2E run)</strong></summary>

<br />

<table>
  <tr>
    <td width="50%">
      <img src="docs/evidence/2026-12-01-red-team-v2-e2e/03a-campaign-agent-tree.png" alt="Campaign live agent tree" />
      <br />
      <sub><strong>Campaigns</strong> — Live agent spawn tree, step budgets, and interactive steering (pause, hint, stop).</sub>
    </td>
    <td width="50%">
      <img src="docs/evidence/2026-12-01-red-team-v2-e2e/03d-campaign-judge-sessions.png" alt="Independent Arbiter Judge sessions" />
      <br />
      <sub><strong>Arbiter Judge</strong> — Independent clean-instance replays with cited PoC and control evidence.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/evidence/2026-12-01-red-team-v2-e2e/05-incident-selected-needs-approval.png" alt="Incident remediation and verification" />
      <br />
      <sub><strong>Incidents</strong> — Red ↔ Blue rounds, VEX status, and 3-stage patch verification.</sub>
    </td>
    <td width="50%">
      <img src="docs/evidence/2026-12-01-red-team-v2-e2e/06-approvals.png" alt="Human approval queue for Draft PRs and containment" />
      <br />
      <sub><strong>Approvals</strong> — Single-use human gates for Draft PRs, containment rules, and four-eyes activations.</sub>
    </td>
  </tr>
</table>

</details>

<details>
<summary><strong>All workspace views</strong></summary>

| View | What you do there |
|---|---|
| **Overview** | Exposure clock, verified-patch rate, agent spend, and scope denials |
| **Signal Sources** | OSV Watchdog feed, manual/scheduled security audits, and engineer bulletins |
| **Campaigns** | Live agent tree, attack-surface coverage, judge sessions, and live steering |
| **Incidents** | Red ↔ Blue rounds, exploit evidence, VEX statements, and patch verification |
| **Approvals** | Draft PRs, temporary containment rules, and four-eyes skill/playbook approvals |
| **Office** | Real-time 3D view of active team rooms and running agents |
| **Settings** | Per-team/per-agent models, LLM providers, and Rules of Engagement |

</details>

## Quick Start

### Prerequisites

- **Node.js ≥ 22** (uses built-in `node:sqlite`)
- **Docker** (running daemon for hardened target sandboxes)
- **CLI tools:** `git`, `ripgrep` (`rg`), and `python3` (for Python code graphs)
- **LLM API key** for at least one supported provider (Anthropic, OpenAI, Amazon Bedrock, Google, or OpenAI-compatible)

### 1. Clone and build the sandbox image

```bash
git clone https://github.com/khang1108/digital-workers-studio.git
cd digital-workers-studio

docker build -t antflow-sandbox:latest -f docker/Dockerfile.sandbox .
```

### 2. Configure and start Backend + Frontend

> [!NOTE]
> There is no root `package.json`. `backend/` and `frontend/` are independent npm projects.

```bash
# Terminal 1 — Backend (Control-plane API on :4310, Shield Gateway on :4330)
cd backend
cp .env.example .env   # add your LLM provider key (and optional GitHub PAT)
npm install
npm run dev
```

```bash
# Terminal 2 — Frontend (http://127.0.0.1:4173, proxies /api to :4310)
cd frontend
cp .env.example .env
npm install
npm run dev
```

On first start, the backend automatically initializes SQLite using the single schema migration [`0001_schema.sql`](backend/src/db/migrations/0001_schema.sql).

### 3. Onboard a target repository

Target repositories are never bundled inside AntFlow. Open `http://127.0.0.1:4173`, navigate to **Repositories**, and onboard a target by pasting its Git repository URL. Clones are stored outside the workspace under `ANTFLOW_TARGETS_ROOT`.

### Optional autonomous background jobs

Autonomous pollers are **disabled by default** so local development makes no unexpected outbound calls:

| Environment Variable | Effect |
|---|---|
| `ANTFLOW_WATCHDOG=1` | Enables periodic OSV lockfile polling |
| `ANTFLOW_ANOMALY=1` | Enables Shield Gateway runtime anomaly clustering |
| `ANTFLOW_SLACK_WEBHOOK_URL` | Sends operational alerts to Slack |

### Run checks & tests

```bash
# Backend
cd backend && npm run typecheck && npm test && npm run build

# Frontend
cd frontend && npm run check && npm run build
```

## Architecture & Tech Stack

| Layer | Technology |
|---|---|
| **Backend** | Node.js, Fastify 5, Drizzle ORM on SQLite (`node:sqlite`), Zod v4 |
| **Agent Runtime** | Markdown agent definitions, Vercel AI SDK (`ai`), multi-provider model resolver |
| **Sandbox** | Hardened Docker (`--network=none` / `--internal`, read-only rootfs, `--cap-drop=ALL`, non-root `65534:65534`) |
| **Frontend** | React 19, TypeScript, Vite 8, Zustand, React Flow, Three.js |
| **Deployment** | GitHub Actions → Azure VM (`nginx` + `systemd`) |

<details>
<summary><strong>Repository layout</strong></summary>

```text
backend/src/
  workflow/    signals (OSV · audit · runtime), campaigns, incidents, pipeline
  workforce/   agents/<team>/*.md, harness, permissions, judge & patch verification
  shield/      gateway (:4330), containment, staging canary rollouts
  platform/    auth, agent settings, governance, targets & rules of engagement
  engine/      code graph, hardened sandbox, guardrails
frontend/src/
  features/    overview, campaigns, incidents, approvals, repositories, office, settings, …
docker/        hardened sandbox Dockerfile
docs/          PRD/SRS, design docs, architecture diagrams, E2E evidence
```

</details>

## Documentation

| Document | Contents |
|---|---|
| [`docs/[SPEC] - General.md`](docs/%5BSPEC%5D%20-%20General.md) | Canonical PRD/SRS (Vietnamese) |
| [`backend/src/workflow/README.md`](backend/src/workflow/README.md) | Pipeline walkthrough and agent-to-step mapping |
| [`docs/red-team-engine-design.md`](docs/red-team-engine-design.md) | Red-team engine, advisory chain, and judge design |
| [`backend/README.md`](backend/README.md) | Backend modules, APIs, and security invariants |
| [`docs/diagrams/README.md`](docs/diagrams/README.md) | Architecture, state-machine, and knowledge-graph diagrams |
| [`docs/evidence/2026-12-01-red-team-v2-e2e/`](docs/evidence/2026-12-01-red-team-v2-e2e/README.md) | Full end-to-end run report on PayMesh with screenshots |
| [`AGENTS.md`](AGENTS.md) | Engineering, security invariants, and development status |

## Contributing

1. Create a feature branch prefixed with `feat/` from `develop` (do not push directly to `main`).
2. Keep TypeScript `strict` clean (zero `any`) and validate boundaries with Zod.
3. Run `npm run typecheck && npm test && npm run build` in `backend/` and `npm run check && npm run build` in `frontend/` before opening a PR.

> External contributions require acceptance of a Contributor License Agreement (CLA). See [`NOTICE`](./NOTICE) for details.

## License

Copyright © 2026 [Phuc-Khang Nguyen](https://github.com/khang1108) & [Nguyen-Huy Le-Huu](https://github.com/huylhn1810).

AntFlow is dual-licensed:

- **Open Source:** [`AGPL-3.0-only`](./LICENSE). If you modify AntFlow, or run a modified version as a network service, you must make the complete corresponding source code available under the same license.
- **Commercial:** A commercial license without AGPL-3.0 copyleft obligations is available from the copyright holder. See [`NOTICE`](./NOTICE).

The "AntFlow" name and brand assets belong to the copyright holder. External contributions require a CLA.
