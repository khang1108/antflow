# AntFlow — Trustworthy Autonomous Security Response

**24/7 AI-Powered Security & Anti-Scam Response Workforce** — shrinking the exposure window from weeks to minutes under human-signed governance (*MoMo Techday: Imagine the Future Workspace — Human-Centered · AI-Powered*).

![Image AntFlow](assets/background.jpg)

---

## Core Architecture: Three Pillars & Zero-Trust Verification

AntFlow combines **Maximum Capability in Exploration** (frontier LLM Digital Workers equipped with IAM-gated ACI tools, domain Skill Packs, and whole-repo / multi-repo knowledge graphs) with **Zero Trust in Verification** (100% deterministic oracles, gates, and human-approved runtime controls):

1. **Trustworthy (`Trust Gate G1–G7`):** Every patch must defeat an adversarial Red ↔ Blue engagement loop, pass a SHA-256 **Frozen Impact Oracle** inside a `--network=none` Docker sandbox, clear held-out exploit variants, and preserve existing tests. The gate itself is measured against an intentional **Bad Patch Bench**.
2. **Repair (`Deterministic First, LLM Last`):** Attempts 0-token offline dependency upgrades first, then falls back to context-isolated Red ↔ Blue rounds (`ContextPack`) and deterministic `ChangeClassifier` (`stateless` vs `stateful` over configurable `sourceRoots`).
3. **Reversible Rollout & Containment (`Shield Gateway :4330`):** Proposes `block_signature` containment rules (armed only after human approval, ≤7-day TTL, never auto-lifted by merge or rollback) and runs `stateless` Level-2 fixes through a sticky **staging canary** (`5% → 25% → 50% → 100%`) with automatic `<5s` rollback before opening a GitHub **Draft PR**. Humans always own merge and production deployment.

---

## Core Views

* **SOC Overview:** Open incidents, active Shield Gateway containments, live staging rollouts, and Bad Patch Bench catch rates.
* **Incident Command:** Exposure clock (`M1`), Frozen Impact Oracle evidence, Trust Report (`G1–G7`), Containment & Staging Canary telemetry (`M2/M3/M6`), and per-role LLM/sandbox cost (`M7`).
* **Fleet Knowledge Graph:** Multi-repo topology across TypeScript & Python microservices (`HTTP`, `Kafka`, `RabbitMQ`, `gRPC`), cross-service attack paths, CVE blast-radius dispatch planning, and multi-department peer negotiation.
* **Signal Sources:** Automated OSV Watchdog (`Poll OSV Now` + per-org incident cap), scheduled/on-demand code audits (`off` / `nightly_diff` / `weekly_full`), and PII-masked Shield Gateway runtime anomaly clusters + 30-day Historical Hunt.
* **Policies, Approvals & Admin:** Human-signed `AutonomyPolicy` (`level2Enabled`, `protectedPaths`, canary thresholds), Containment Officer false-positive replay review, Security Gatekeeper advisory diff review, single-use approvals, and secret-blind Runtime Subsystems status.
* **Response Team, 3D Multi-Department Campus & SOC War Room:** Fixed roster of 8 accountable Digital Workers per repo department (`Threat Intel`, `Recon`, `Triage & Hunt`, `Red Team`, `Blue Team`, `Containment Officer`, `Arbiter`, `Security Gatekeeper`) rendered on an isometric 3D Campus alongside a right-docked Telegram-style **1-way `SOC War Room` SSE group chat**.

---

## Tech Stack

* **Backend (`backend/`):** Node.js 20+, Fastify 5, Drizzle ORM + SQLite (`node:sqlite`), Zod v4, Vercel AI SDK v7 (`ai` + `@ai-sdk/amazon-bedrock`), TypeScript Compiler API + Python `ast` (`Security Graphify`), Docker (`--network=none` sandbox + `127.0.0.1` staging replicas).
* **Frontend (`frontend/`):** React 19, Vite 8, TypeScript (`strict: true`), Tailwind CSS v4, Zustand, `@xyflow/react`, Three.js.
* **Quality & Testing:** Vitest, ESLint, `tsc --noEmit`, geometry-verified `/diagram-design` SVGs.

---

## Repository Layout

```text
.
├── AGENTS.md                 # Engineering rules, security invariants & status checkpoint
├── configs/                  # Shared ESLint and Vitest configurations
├── docker/                   # Hardened network-disabled PoC/verification sandbox image
├── docs/
│   ├── momo_shieldops_spec.md  # Canonical PRD / SRS (v6.2) with embedded SVG diagrams
│   ├── architecture.md         # Architecture Decision Records (ADRs 001–006)
│   └── diagrams/               # Standalone SVGs + Mermaid flows (p3-shield.md, p4-completion.md)
├── backend/                  # Control-plane API (:4310), Shield Gateway (:4330) & security engine
└── frontend/                 # Thin-client React 19 web workspace (:4173)
```

See [`docs/momo_shieldops_spec.md`](./docs/momo_shieldops_spec.md) for the full specification, [`backend/README.md`](./backend/README.md) for the backend walkthrough, and [`docs/architecture.md`](./docs/architecture.md) for ADRs.

---

## Getting Started

### 1. Backend (`:4310` API + `:4330` Shield Gateway)

```bash
cd backend
cp .env.example .env
npm install
npm run dev
```

Optional P4 signal sources (all off by default): `ANTFLOW_WATCHDOG=1` polls OSV for every locked package, `ANTFLOW_ANOMALY=1` turns gateway traffic anomalies into triaged runtime incidents, `ANTFLOW_SLACK_WEBHOOK_URL` sends HIGH/CRITICAL and containment alerts to Slack, and a target's `auditSchedule` (`nightly_diff` / `weekly_full`) schedules code audits. Architecture walkthrough: [`backend/README.md`](backend/README.md); decisions: [`docs/architecture.md`](docs/architecture.md) (ADR 005 for P4).

### 2. Frontend (`http://127.0.0.1:4173`)

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

### 3. Verification

```bash
# Backend
cd backend && npm run typecheck && npm test && npm run build

# Frontend
cd frontend && npm run typecheck && npm test && npm run build
```

---

## Security & Governance

* **Thin Web Client:** Every authorization check (`orgId`, principal role, `accountableHumanId`, and `listEffectiveByWorker()` IAM grants with `deny` precedence) runs on the backend; the browser holds only an opaque Bearer token.
* **Secret-Blind Execution:** Child environments are scrubbed via `buildSafeChildEnv()`, paths are contained with `realpathSync` (`pathContainment.ts`), and tool/SSE/notification payloads pass through `SecretRedactor`.
* **Human Final Authority:** No worker or control-plane path can merge a PR (`scm:pr:merge` is `hard_deny`) or deploy to production.

---

## License

Copyright (c) 2026 [Phuc-Khang Nguyen](https://github.com/khang1108) & [Nguyen-Huy Le-Huu](https://github.com/huylhn1810).

AntFlow uses a **dual-licensing** model:

* **Open Source (`AGPL-3.0-only`):** Licensed under the [GNU Affero General Public License v3.0](./LICENSE). Anyone who modifies AntFlow or runs a modified version over a network/SaaS must release the complete corresponding source code under `AGPL-3.0-only`.
* **Commercial License:** Available from the copyright holder for organizations that want to use, modify, embed, white-label, or operate AntFlow in proprietary or commercial products without AGPL-3.0 copyleft obligations. See [NOTICE](./NOTICE) for details.
* **Trademarks & Contributions:** The "AntFlow" name and brand assets remain the exclusive property of the copyright holder. External pull requests will require a Contributor License Agreement (CLA) to preserve dual-licensing rights.
