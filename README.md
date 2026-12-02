# AntFlow — Trustworthy Autonomous Security Response (`v6.4`)

**24/7 AI-Powered Security & Anti-Scam Response Workforce** — shrinking the exposure window from weeks to minutes under human-signed governance (*MoMo Techday: Imagine the Future Workspace — Human-Centered · AI-Powered*).

![Image AntFlow](assets/background.jpg)

> **Start Here (Master Documentation):**
> - **[`docs/SYSTEM_GUIDE.md`](./docs/SYSTEM_GUIDE.md)** *(Vietnamese — Master Guide)*: Complete `v6.4` end-to-end walkthrough, evolution across `P1 → PR #20`, and deep-dive rationale behind every engineering & security technique.
> - **[`docs/[SPEC] - General.md`](./docs/%5BSPEC%5D%20-%20General.md)** *(Vietnamese — Canonical PRD / SRS `v7.0`)*: Domain contracts, state machines, 25-item threat model, acceptance criteria (`AC-01..AC-13`), and live metrics (`M1..M8`).
> - **[`docs/references/enterprise_onboarding_walkthrough_spec.md`](./docs/references/enterprise_onboarding_walkthrough_spec.md)** *(Vietnamese — Finals Enterprise Deploy & Walkthrough Spec)*: 2-plane Azure topology (`Azure Container Apps` + `Linux VM Security Runner`), lockfile-cached Git-native sandbox builder, `Product` ground-truth tab, and 1-click SSE-driven `Walkthrough`.
> - **[`docs/benchmarks/agent-harness-v2/BENCHMARK_REPORT.md`](./docs/benchmarks/agent-harness-v2/BENCHMARK_REPORT.md)** *(English — Paired A/B Empirical Benchmark)*: Reproducible evaluation of `Agent Harness v2` across `SecBench.js`, `CVE-Bench`, `CyberSecEval v2`, and `SWE-bench Lite`.
> - **[`backend/README.md`](./backend/README.md)** *(Vietnamese — Backend System Walkthrough)*: Module-by-module algorithms, HTTP/SSE APIs, SQLite baseline schema (`0001_baseline.sql`), and invariant test suites (`P-1..P-6`, `I-1..I-9`).
> - **[`docs/architecture.md`](./docs/architecture.md)** *(English — ADRs 001–007)*: Key architectural decisions from the worker-first control plane to 2-tier graph projection and the single-scene 3D campus.

---

## Core Architecture (`v6.3`): Maximum Capability in Exploration · Zero Trust in Verification

AntFlow pairs **Maximum Capability in Exploration** (frontier LLM agents in four teams — red, blue, arbiter, intel — each limited to the scope-checked ACI tools its markdown lists, domain Skill Packs, and 2-tier multi-repo knowledge graphs) with **Zero Trust in Verification** (100% deterministic oracles, gates, and human-approved runtime controls):

![AntFlow v6.3 System Architecture](docs/diagrams/architecture.svg)

![AntFlow v6.3 End-to-End Zero-Trust Workflow](docs/diagrams/v63-end-to-end-workflow.svg)

1. **Three Autonomous Signal Sources → Unified `ExploitSubject` (`P4 / PR #11`):**
   - **Flow A (`OSV Watchdog`):** Polls `api.osv.dev` (`15m` tick + manual `Poll OSV Now`, per-org incident cap, `boundedFetch` egress allowlist) across `npm`, `PyPI`, `Composer`, and `Maven` lockfiles (stopping honestly at `unsupported_runtime` for ecosystems without a sandbox).
   - **Flow B (`Code Audits`):** On-demand (`POST /security/audits`) and scheduled (`02:00` `off | nightly_diff | weekly_full`) Recon threat modeling grounded strictly in real repository files.
   - **Flow C (`Runtime Anomaly & 30-Day Hunt`):** Deterministic 2-minute Shield Gateway clustering (`5xx` spikes, `401/403` bursts, `invariantProbes`) + rate-limited LLM triage, paired with a **30-day Historical Hunt** over off-hot-path redacted `request_excerpt` logs whenever containment activates.
2. **Trustworthy Verification (`Trust Gate G1–G7` & Advisory-Only AI):**
   - Every confirmed finding must flip a SHA-256 **Frozen Impact Oracle** (`false → true`) inside a hardened `--network=none` Docker sandbox, survive context-isolated **Red ↔ Blue** rounds (`ContextPack`, ceiling `12` rounds via human re-run), clear import-isolated static & dynamic **`held_out`** variants (`G3`), preserve existing tests (`G4`), and pass measured **Bad Patch Bench** checks (`M4`).
   - **Containment Officer** (500-legit deterministic FP replay + rationale) and **Security Gatekeeper** (advisory diff review that can only downgrade autonomy `2 → 3`) make the system *more cautious, never less*.
3. **Repair (`Deterministic First, LLM Last`):** Attempts 0-token offline dependency upgrades first, then falls back to isolated worktree patches (`1 Confirmed Finding = 1 Git Worktree`) and fail-closed `ChangeClassifier` (`stateless` vs `stateful` over configurable `sourceRoots`).
4. **Reversible Containment & Staging Canary (`Shield Gateway :4330`):** Proposes deterministic `block_signature` rules (armed only after human approval, `≤7`-day TTL, lifted only after human deployment attestation or emergency override) and runs `stateless` Level-2 fixes through a sticky **staging canary** (`5% → 25% → 50% → 100%` on `127.0.0.1` replicas) with `<5s` in-memory auto-rollback before opening an independent **GitHub Draft PR** (`draft: true`, TOCTOU-checked via `diffSha256`). Humans always own merge and production deployment.

---

## Core Workspace Views

* **Spatial 3D Landing Showroom (`PR #13`):** 4-act interactive landing page with neutral grey frosted glass (`.landing-glass`, zero gradients), PBR 3D Ant mascot (`HologramAntMascot3D` with orbital rings, 42 starlight particles, pointer follow-through & click impulse), 16,800-particle GLSL cursor wave (`PrismaticWaveBackground`), interactive 3D studio tour (`LandingOfficeStage`), Red ↔ Blue ↔ Shield arena (`InteractivePipelineDemo`), and multi-repo containment showcase (`FleetAttackSimulator`).
* **SOC Command & Telemetry Bento Dashboard (`overview/`, `PR #12`):** Backed by org-scoped read-only `GET /api/v1/security/telemetry/dashboard` (`SecretRedactor`-scrubbed) with `15m / 1h / 24h / 7d / 30d` & `targetId` filters across 3 views (`Dashboard`, `Gateway & Canary`, `Workforce & Trust`): 4-row Monochrome Zinc Bento layout featuring `M1–M8` KPI sparklines, SVG Spline Area gateway traffic chart with vertical defense event markers (`containment_activated`, `canary_*`), 3-source intake & noise-reduction funnel, 8-worker cost/token breakdown (Recon deduplication + `0-token` deterministic fix split), `RecentOperationsTable`, Bad Patch Bench stats, and `liveFeed`.
* **Incident Command:** Signal & hypothesis provenance, Exposure Clock (`M1`), Frozen Impact Oracle evidence, 30-day Historical Hunt (`First seen · Last seen`), smart `Inspect Graph` deep-link, Trust Report (`G1–G7` + Gatekeeper review), Containment & Staging Canary telemetry (`M2/M3/M6`), and per-role LLM/sandbox cost (`M7`).
* **2-Tier Security Knowledge Graph & Multi-Department Coordination (`PR #6 + PR #8 + PR #9`):**
  * **L1 (`Macro Fleet Topology`):** Cross-service `HTTP`, `Kafka`, `RabbitMQ`, and `gRPC` topology across TypeScript & Python repos, CVE blast-radius `Dispatch Plan`, coordinated multi-team dispatch, and per-incident **Peer Negotiation** threads (`proposal` / `ack` / `counter` / `agreed`).
  * **L2 (`Intra-Service Graph`):** Deterministic `<= 150`-node projection across **4 Security Lenses** (`Attack Surface`, `CVE Reachability`, `Shared-State & Race Contention`, `Hubs & Blast Radius`), 5-rank Sugiyama barycenter layout, and a memoized `<= 25`-line **Redacted Read-Only Code Peek** (IDE-free).
* **Signal Sources & Admin:** OSV Watchdog controls, per-target `auditSchedule`, Shield Gateway runtime monitoring & Flow C `Anomaly Clusters`, and secret-blind `Runtime Subsystems` status.
* **Policies & Approvals:** Human-signed `AutonomyPolicy` (`level2Enabled`, `protectedPaths`, canary thresholds) and single-use approvals for Draft PRs and Containment (displaying `Containment Officer` FP/500 review).
* **Unified 3D Cybernetic SOC Campus & Telegram `SOC War Room` (`PR #10 + PR #11 + Concept C`):** Single-scene Titanium-Zinc 3D diorama rendering `Security HQ` (housing the org's shared 8-specialist response team) alongside compact per-repo **Target Service Pods** where field specialists and concurrent translucent **`Holo-Relay`** projections deploy dynamically during incidents, complete with `Camera Fly-to`, Smart LOD scoped nameplates, and GLSL comet-shader optical floor conduits (`Command Bus` + `Service Mesh`), paired with a GPU `clip-path` Chibi roster rail and right-dock **1-way SSE `SOC War Room Group Chat`** that never feeds back into Red/Blue prompts.
* **Floating Capsule Islands Interior Console (`feat/interior-ui-overhaul`):** Consistent Dark Monochrome Zinc spatial shell (`floating-islands.css`, `IslandCard`, `SegmentedMeter`, self-hosted `@fontsource-variable/plus-jakarta-sans` & `@fontsource-variable/jetbrains-mono` under strict `font-src 'self' data:;` CSP) with hardware-composited `clip-path` hover rails and `uiMotionGate` frame-budget coordination over Three.js.

---

## Tech Stack

* **Backend (`backend/`):** Node.js 20+, Fastify 5, Drizzle ORM + SQLite (`node:sqlite` WAL), Zod v4, Vercel AI SDK v7 (`ai` + `@ai-sdk/amazon-bedrock`), TypeScript Compiler API + Python `ast` (`Security Graphify` + `FleetKnowledgeGraph`), Docker (`--network=none` sandbox + `127.0.0.1` staging replicas).
* **Frontend (`frontend/`):** React 19, Vite 8, TypeScript (`strict: true`), Tailwind CSS v4 (`@layer components`), Zustand, `@xyflow/react`, bundled `Plus Jakarta Sans` & `JetBrains Mono` variable fonts, Three.js (`NoToneMapping` Titanium-Zinc toon pipeline + `EffectComposer` HalfFloat MSAA + CSS-1x `UnrealBloomPass`).
* **Quality & Testing:** Vitest (`60` backend suites / `413` tests; `23` frontend suites / `112` tests), ESLint, `tsc --noEmit`, and `19` geometry-verified `/diagram-design` SVGs.

---

## Repository Layout

```text
.
├── AGENTS.md                        # Engineering rules, security invariants & live status checkpoint
├── configs/                         # Shared ESLint and Vitest configurations
├── docker/                          # Hardened network-disabled PoC/verification sandbox image
├── docs/
│   ├── README.md                    # Documentation index & navigation map
│   ├── SYSTEM_GUIDE.md              # ★ Master Vietnamese guide: architecture, examples & 4 core highlights
│   ├── [SPEC] - General.md          # Canonical PRD / SRS (v7.0)
│   ├── architecture.md              # Architecture Decision Records (ADRs 001–007)
│   ├── references/                  # Deep-dive sub-specs & OSS research (KG UI spec, 7-OSS analysis)
│   ├── diagrams/                    # 19 verified standalone SVGs (19 src/*.html) + 2 Mermaid companions
│   └── pr-evidence/                 # Real browser & E2E verification captures across recent PRs
├── backend/                         # Control-plane API (:4310), Shield Gateway (:4330) & security engine
│   └── README.md                    # Deep-dive backend walkthrough, routes, state machines & invariants
└── frontend/                        # Thin-client React 19 web workspace (:4173)
```

---

## Getting Started

### 1. Backend (`:4310` Control-Plane API + `:4330` Shield Gateway)

```bash
cd backend
cp .env.example .env
npm install
npm run dev
```

Optional P4 autonomous subsystems (all off by default so local dev makes zero outbound calls): `ANTFLOW_WATCHDOG=1` polls `api.osv.dev` every 15 minutes for locked packages, `ANTFLOW_ANOMALY=1` enables 2-minute Shield Gateway anomaly clustering + LLM triage, `ANTFLOW_SLACK_WEBHOOK_URL` (`https://hooks.slack.com/services/...`) delivers HIGH/CRITICAL & containment/hunt alerts via `boundedFetch`, and per-target `auditSchedule` (`nightly_diff` / `weekly_full`) runs scheduled 02:00 code audits.

### 2. Frontend (`http://127.0.0.1:4173`)

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

### 3. Verification Commands

```bash
# Backend (0 type errors · 60/60 test suites · 413/413 tests · clean build)
cd backend && npm run typecheck && npm test && npm run build

# Frontend (0 type errors · 17/17 test suites · 76/76 tests · clean Vite build)
cd frontend && npm run typecheck && npm test && npm run build
```

---

## Security & Governance Invariants

* **Thin Web Client:** Every authorization check (`orgId` tenant isolation, principal role, `accountableHumanId`, and agent permissions: tools allowlist, team ceilings and never-callable human-gated scopes in `agentPermissions.ts`) runs on the backend; the browser holds only an opaque Bearer token.
* **Secret-Blind Execution:** Child environments are scrubbed via `buildSafeChildEnv()`, filesystem access is locked inside `realpathSync` (`pathContainment.ts`), outbound HTTP goes strictly through `boundedFetch`, and tool/SSE/War Room/snippet payloads pass through `SecretRedactor` + `piiMasker`.
* **Human Final Authority:** No agent or control-plane path can arm containment without human approval, merge a PR (`scm:pr:merge` is `hard_deny`), or deploy to production.

---

## License

Copyright (c) 2026 [Phuc-Khang Nguyen](https://github.com/khang1108) & [Nguyen-Huy Le-Huu](https://github.com/huylhn1810).

AntFlow uses a **dual-licensing** model:

* **Open Source (`AGPL-3.0-only`):** Licensed under the [GNU Affero General Public License v3.0](./LICENSE). Anyone who modifies AntFlow or runs a modified version over a network/SaaS must release the complete corresponding source code under `AGPL-3.0-only`.
* **Commercial License:** Available from the copyright holder for organizations that want to use, modify, embed, white-label, or operate AntFlow in proprietary or commercial products without AGPL-3.0 copyleft obligations. See [NOTICE](./NOTICE) for details.
* **Trademarks & Contributions:** The "AntFlow" name and brand assets remain the exclusive property of the copyright holder. External pull requests will require a Contributor License Agreement (CLA) to preserve dual-licensing rights.
