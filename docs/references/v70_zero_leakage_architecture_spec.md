# AntFlow v7.0 — Zero-Leakage Universal Graph, Sub-Loop Harness & 2xx Behavioral Runtime Architecture

> **Status:** Architectural Blueprint & Refactoring Specification  
> **Scope:** Engine-wide generalization eliminating fixture-specific heuristics/leakage across `engine/code-graph/`, `engine/runtime/`, `engine/adversarial/`, `audits/`, and `monitoring/` while preserving 100% of AntFlow's Zero-Trust verification and governance invariants.

---

## 1. Anti-Leakage Audit & Architectural Mandate

To operate credibly on **any arbitrary repository** onboarded into AntFlow—rather than overfitting to pre-seeded fintech fixtures—every engine component must obey the **Zero-Leakage Invariant**:

1. **No Domain-Vocabulary Regexes in Static Analysis:** Delete hardcoded identifier patterns such as `wallet|ledger|balance|escrow` and `withLock|mutex` in `extractTs.ts` / `extractPy.ts`, and fixture feature names such as `saga|bill|split` in `pttAttackTree.ts`.
2. **No Fixture-Bound Static Variant Files in G3:** Retire target-coupled `pp-held-*.json` payloads in `variants/heldOut.ts`; replace them with **Blind Contract-Driven Perturbation & Semantic Fuzzing** synthesized from the target route's extracted DTO/OpenAPI/Zod/Pydantic schema and CWE class.
3. **No Pre-Baked Answer Probes Required for Runtime Detection:** `invariantProbes` remain an optional user-configured health check, never a crutch required to notice business-logic, BOLA/IDOR, or race-condition attacks returning `200 OK`.

![Architecture Delta: v6.4 Current vs v7.0 Zero-Leakage Target](../diagrams/v70-architecture-delta.svg)

---

## 2. Pillar 1 — Universal Structural CPG (L2) & Cross-Repo APIGraph (L1)

CodeGraph stops guessing vulnerabilities via variable names and becomes a **compiler-grade structural navigation and API contract index** (`0` LLM tokens to build) injected into **all 8 Digital Workers**.

![Universal CodeGraph and Cross-Repo APIGraph Engine](../diagrams/v70-universal-code-api-graph.svg)

### 2.1 Intra-Repo Structural Property Graph (`L2`)

| Layer | Extracted Primitives (TS/JS Compiler API & Python `ast`/Symbol Table) | Security Navigation Purpose |
| :--- | :--- | :--- |
| **Module & DI Resolution** | Relative imports, `tsconfig.json` `paths` aliases, barrel `index.ts` re-exports, constructor/property service injection (`this.svc.method()`) | Enables unbroken $k$-hop `callers_of` and `callees_of` traversal across controller → service → repository layers without `rg` guessing |
| **Framework Entry & Guard Chain** | Express, Fastify, NestJS (`@Controller`, `@UseGuards`), Next.js Route Handlers, FastAPI (`APIRouter`, `Depends`), Flask blueprints, gRPC/MQ consumers | Enumerates real external entrypoints and ordered middleware/dependency guards structurally |
| **Route Input Schema / DTO** | Zod, TypeBox, Joi, `class-validator` DTO classes, TypeScript parameter types, Pydantic `BaseModel` fields & constraints | Exposes exact validated vs. unvalidated request fields for mass-assignment, injection, and runtime drift checks |
| **Technical Effect & TX Scopes** | `DB_READ`, `DB_WRITE`, `TX_SCOPE` (whether `DB_READ → await → DB_WRITE` shares a transaction/session handle), `HTTP_CLIENT`, `QUEUE_PUB`, `FS_IO`, `SUBPROCESS`, `LLM_CALL` | Detects TOCTOU race candidates and sensitive sinks on **any** domain (e-commerce, SaaS, healthcare, banking) without naming heuristics |

### 2.2 Cross-Repo `APIGraph` (`L1` ↔ `L2` Stitcher)

- **Producer ↔ Consumer Contract Matching:** Links outbound `fetch` / `axios` / `got` / `httpx` / gRPC / Kafka calls in Repo A (resolving `.env.sandbox` / `pipeline.yaml` base URLs and canonicalized path templates `/orders/:param`) directly to the handler node in Repo B.
- **Cross-Service Trust Gap Flags:** Highlights internal routes in Repo B that lack authentication middleware while accepting caller-supplied identity headers/fields (`x-user-id`, `tenantId`, `role`) forwarded from Repo A.
- **Mandatory Worker Wiring:** `FleetGraphService` is wired into `SecurityToolsContext.fleetGraphProvider` across `audits.service.ts` (Flow B), `01-intake` / `02-reachability` (Flow A), `03-exploit` & `05-engagement` (Red/Blue/Gatekeeper), and `anomaly.job.ts` (Flow C).

### 2.3 Upgraded Graph ACI Modes (`query_code_graph`)

- `trace_call_chain`: `{ symbolOrRoute, direction: 'callees' | 'callers', maxDepth: 1..6, crossRepo: boolean }`
- `inspect_route_contract`: `{ route }` → returns middleware chain, extracted input DTO fields/types, technical IO effects, TX scope coverage, and upstream/downstream cross-repo peers
- `find_shared_io`: `{ resourceId }` → lists all routes reading/writing the same ORM model/table/collection and whether each writer executes inside `TX_SCOPE`
- `symbol_skeleton` & `sibling_handlers` (retained and enriched with resolved call edges)

---

## 3. Pillar 2 — Hierarchical Sub-Loop Agent Harness

Inspired by **Claude Code** (context-isolated subagents), **OpenAI Codex CLI** (tight hypothesis → micro-probe loop), and **Nous Research Hermes Agent** (layered persistent architecture memory), workers move beyond a single flat `12`-step cap.

![Hierarchical Sub-Loop Agent Harness](../diagrams/v70-hierarchical-agent-harness.svg)

### 3.1 Two-Tier `Lead Surface Planner` → `Scoped Deep-Dive Sub-Loops`

1. **Tier 1 — Lead Surface Planner (`clean context`):**
   - Queries the `Unified CPG + APIGraph` skeleton (`0` raw file dumps).
   - Partitions the repository's attack surface into bounded **Investigation Tracks** (e.g., *Auth & Principal Isolation*, *Non-Transactional State Mutations*, *Cross-Repo Trust Boundaries*, *External File/URL/LLM IO*).
2. **Tier 2 — Scoped Sub-Agent Loop (`25–40` dynamic steps per track):**
   - Each track runs inside an **isolated `runWorkerLoop` context window** so reading 15 files in Track A never pollutes Track B (*zero context rot*).
   - **Progress-Aware Step Budget:** Continues while new call-chain nodes or probe observations are uncovered (up to track ceiling), halting early via `DoomLoopDetector` (`hint@2`, `halt@3`) or token/wall-clock cap.
   - Returns only a compact **Grounded Evidence Bundle** (`entrypoint`, `callChain`, `verifiedFiles` checked via `realpathSync + statSync().isFile()`, `cweId`, `attackVector`) to the Lead Planner.

### 3.2 Pinned Investigation Scratchpad & Architecture Memory

- **`update_scratchpad` Tool (In-Session Memory):** Maintains a structured state block (`verified_guards`, `ruled_out_paths`, `active_hypotheses`, `probe_observations`) pinned above rolling message history so 5-turn observation compaction never erases prior deductions.
- **`TargetArchitectureProfile` (Cross-Session Memory, Keyed by `(orgId, targetId, commitSha)`):**
  - Automatically synthesized from the repository itself during initial onboarding/recon (authentication mechanism, principal extraction pattern, ORM/transaction idiom, error wrapper).
  - Re-hydrated during `diff_scoped` audits and Flow C `Triage`—achieving fast, repo-aware reasoning with **zero hardcoded assumptions in AntFlow source code**.

### 3.3 Blind Contract-Driven `Trust Gate G3`

- Replaces static fixture JSONs with a **Blind Schema & Protocol Mutator** that reads only the target route's extracted `Input Schema` + confirmed Round-0 `VariantScenario`:
  - Generates structural/encoding equivalents (nested prototype/object keys, boundary numeric/decimal values, array-vs-scalar coercion, header/path canonicalization, concurrent burst) invisible to Blue during remediation.

---

## 4. Pillar 3 — Graph-Guided 2xx Behavioral Runtime Engine (Flow C)

Real-world exploits (BOLA/IDOR, coupon/price manipulation, TOCTOU double-spend, mass assignment) return **`200 OK`** without triggering `5xx` spikes. Flow C pairs Shield Gateway telemetry with `CPG + APIGraph` metadata to detect stealthy `2xx` anomalies without pre-written exploit probes:

| Detector | Graph Metadata Used | Behavioral Trigger on Redacted Traffic (`2xx` & `4xx/5xx`) | Targeted Bug Classes |
| :--- | :--- | :--- | :--- |
| **1. Mutating Concurrency Burst** | Routes tagged `DB_WRITE` without enclosing `TX_SCOPE` | `>= 2` overlapping or `< 100ms` requests by the same `principal` or target resource key both returning `2xx` | Race conditions, TOCTOU double-spend, coupon stacking |
| **2. DTO Schema & Payload Drift** | Route `Input Schema` + rolling request-shape baseline | Undeclared JSON keys (`role`, `isAdmin`, `__proto__`), scalar→object type confusion, or negative/zero/extreme outliers on historically positive fields returning `2xx` | Mass assignment, NoSQL/prototype injection, negative-quantity logic flaws |
| **3. Cross-Object Enumeration** | Routes with `:param` + `DB_READ`/`DB_WRITE` | High distinct-ID velocity per `principal` or accessing resource IDs owned/created by distinct principals in the window | BOLA / IDOR, horizontal privilege escalation |
| **4. Sequence & Trust-Header Drift** | `APIGraph` step transitions & internal-only headers | Invoking terminal settlement/mutation routes without prior session prerequisite steps, or external ingress carrying internal service-to-service headers | Workflow bypass, cross-service header spoofing |

---

## 5. End-to-End 8-Worker Coordination & Zero-Trust Workflow

All three discovery flows converge on the deterministic verification and human-approval pipeline:

![End-to-End 8-Worker Zero-Leakage Security Workflow](../diagrams/v70-end-to-end-security-workflow.svg)

1. **Stage 01 — Graph & 2xx Sensing (`0` LLM tokens):** Compiler-grade `CPG + APIGraph` indexes onboarded repos; OSV poller and `2xx` behavioral detectors emit deduplicated, rate-limited signals.
2. **Stage 02 — Sub-Loop Discovery (`Workers #1, #2, #3`):**
   - `#1 Threat Intel Analyst` normalizes advisories → static `CPG` symbol reachability filters unreachable deps.
   - `#2 Recon & Threat Modeler` runs `Lead + Deep-Dive Sub-Loops` across `CPG + APIGraph`.
   - `#3 Triage & Hunt Analyst` correlates `2xx` drift clusters with actual handler code via `resolveRouteFiles(CPG)`.
3. **Stage 03 — Live Sandbox PoC & Shield Proposal (`Workers #4, #5, #7` + Human Gate 1):**
   - `#4 Red Team Operator` boots the real target in `--network=none` Docker and proves impact by flipping a read-only `GET` check (`false → true`), frozen by `#7 Arbiter` as `FrozenImpactOracle`.
   - Deterministic rule derivation + `500`-request legit replay is reviewed by `#5 Containment Officer`; **Human Gate 1** arms Shield Gateway (`:4330`) and triggers a 30-day retroactive hunt.
4. **Stage 04 — Isolated Red ↔ Blue Loop & Trust Gate (`Workers #6, #4, #7, #8`):**
   - `#6 Blue Team Engineer` patches root causes inside an isolated per-finding git worktree (`1 finding = 1 worktree`) behind the `I-6` information barrier, guided by its `Scratchpad`.
   - `#7 Arbiter` grades every candidate across **G1–G7** (including Blind Schema `G3` and `3×` test stability `G4`), followed by `#8 Security Gatekeeper` one-way ratchet (`Level 2 → Level 3` only).
5. **Stage 05 — Staging Canary, Single-Use Approval & Draft PR (`0` AI):**
   - Optional `127.0.0.1` staging replica canary (`p95` / `5xx` auto-rollback), TOCTOU `diffSha256` verification, **Human Gate 2** single-use `actionFingerprint` consumption to open **1 GitHub Draft PR per confirmed finding**, and manual post-deploy attestation before lifting Shield.

---

## 6. Phased Implementation Plan

1. **Phase 1 — Anti-Leakage Purge & Universal `CPG + APIGraph` (`feat/v70-universal-graph`):**
   - Remove domain regexes in `extractTs.ts`, `extractPy.ts`, and `pttAttackTree.ts`.
   - Add TS/Python import/alias/DI call resolution, DTO schema extraction, technical `DB_READ/DB_WRITE/TX_SCOPE` markers, and wire `FleetGraphService` (`fleetGraphProvider`) into all worker tool contexts.
2. **Phase 2 — Hierarchical Sub-Loop Harness & Memory (`feat/v70-subloop-harness`):**
   - Implement `Scratchpad` state tool in `agentHarness.ts`, `TargetArchitectureProfile` repository/cache, and `Lead Planner → Scoped Track Sub-Loops` in `audits/` & `exploitPhase.ts`.
3. **Phase 3 — 2xx Behavioral Runtime Engine & Blind Schema G3 (`feat/v70-behavioral-runtime`):**
   - Implement the 4 graph-guided `2xx` detectors in `monitoring/anomalyHeuristics.ts` and replace static `pp-held-*.json` reliance in `variants/heldOut.ts` with schema-driven blind perturbation.
