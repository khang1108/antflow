# PR Evidence — AntFlow `v7.0` Zero-Leakage Architecture: Universal CPG (`L2`) + Cross-Repo `APIGraph` (`L1`), Hierarchical Sub-Loop Harness & Graph-Guided `2xx` Behavioral Runtime (`feat/v70-zero-leakage-architecture` -> `develop`)

**Base:** `develop` (`f187d5c`) · **Feature Branch:** `feat/v70-zero-leakage-architecture` · **Spec:** [`docs/references/v70_zero_leakage_architecture_spec.md`](../../references/v70_zero_leakage_architecture_spec.md)

---

## 1. Summary of Changes (3 Parallel Architectural Pillars)

### Phase 1 — Universal Structural `Code Property Graph` (`L2`) & Cross-Repo `APIGraph` (`L1`)
- **Zero-Leakage Purge (`universalGraph.test.ts` static guard):** Eliminated 100% of domain/fixture-coupled regexes (`wallet|ledger|balance|escrow|debit|credit|refund|withdraw|saga|bill|split` = `0` matches) across [`extractTs.ts`](../../../backend/src/engine/code-graph/extractTs.ts), [`extractPy.ts`](../../../backend/src/engine/code-graph/extractPy.ts), and [`pttAttackTree.ts`](../../../backend/src/engine/adversarial/pttAttackTree.ts).
- **Compiler-Grade 2-Way Call Graph, Route Contracts & Structural TX Tracking:**
  - `tsconfig.json` `paths`/`baseUrl`, barrel `export *` / `__init__.py` re-exports, class constructor DI (`this.svc.method()` / `self.svc.method()`), Python stdlib exclusion (`STDLIB_MODULES`), and `${os.getenv('VAR', 'fallback')}` / `${process.env['VAR'] ?? 'fallback'}` resolution ([`envResolver.ts`](../../../backend/src/engine/code-graph/envResolver.ts)).
  - Express, Fastify (`onRequest`/`preHandler`/`register`), NestJS (`@Controller`, `@UseGuards`), Next.js App Router (`app/**/route.ts`), FastAPI (`APIRouter`, `Depends`, `Security`), and Flask (`Blueprint`) route extraction paired with Zod, TypeBox, Joi, `class-validator`, and Pydantic `inputSchemaFields`.
  - Structural `TX_SCOPE` (`$transaction`, `withTransaction`, `BEGIN IMMEDIATE`, `SELECT ... FOR UPDATE`, `with self._lock:`, `async with lock:`) + callee lock propagation across resolved `calls` edges vs. non-transactional `hasAwaitBetweenReadAndWrite` race windows ([`analyze.ts`](../../../backend/src/engine/code-graph/analyze.ts)).
- **Cross-Repo `APIGraph` Trust-Gap Stitching & 4 New `query_code_graph` Modes:**
  - Added `CrossServiceTrustGap` detection (`forwardedIdentityHeaders`, `forwardedIdentityFields`, `acceptedIdentityInputs` into `consumerGuarded === false` routes) in [`fleetGraph.ts`](../../../backend/src/engine/code-graph/fleetGraph.ts).
  - Extended IAM-gated `query_code_graph` ([`tools.ts`](../../../backend/src/engine/runtime/tools.ts)) with `trace_call_chain` (`direction: 'forward' | 'backward'`), `inspect_route_contract`, `find_shared_io`, and `fleet_trust_gaps`, backed by org-isolated `FleetGraphService` across [`container.ts`](../../../backend/src/container.ts), Recon, Red, Engagement, and Gatekeeper.

### Phase 2 — Hierarchical Sub-Loop Agent Harness, Pinned Scratchpad & Architecture Memory
- **Pinned Investigation Scratchpad & Progress-Adaptive Step Budget ([`agentHarness.ts`](../../../backend/src/engine/runtime/agentHarness.ts)):**
  - Added `update_scratchpad` (`confirmedFacts`, `eliminatedDecoys`, `activeHypotheses`, `openQuestions`, `microExperimentNotes`) scrubbed through `SecretRedactor` on both persisted state and assistant `tool-call.input` blocks, surviving 5-turn observation compaction without truncation.
  - Added `ProgressStepBudget` (`baseSteps -> maxExtendedSteps` up to `28–30+` steps when productive evidence is gathered, halting early on unproductive stalls).
- **Commit-Invalidated Architecture Memory ([`architectureMemory.ts`](../../../backend/src/engine/runtime/architectureMemory.ts)):** Org-and-commit-isolated `(orgId, targetId, commitSha)` `TargetArchitectureProfileStore` with `SecretRedactor` scrubbing.
- **Two-Tier Hierarchical Recon & Carry-Forward Exploit Scratchpad:**
  - Added [`hierarchicalRecon.ts`](../../../backend/src/engine/audit-dag/hierarchicalRecon.ts) (`Lead Surface Planner -> <= 4 Scoped Deep-Dive Sub-Loops -> Deduplicated ThreatModelArtifact`) wired into [`dagExecutor.ts`](../../../backend/src/engine/audit-dag/dagExecutor.ts), plus carry-forward `initialScratchpad` micro-experiments across exploit rounds in [`exploitPhase.ts`](../../../backend/src/engine/adversarial/exploitPhase.ts).

### Phase 3 — Graph-Guided `2xx` Behavioral Runtime Engine & Blind Schema `Trust Gate G3` Fuzzer
- **4 Graph-Guided `2xx` Behavioral Detectors ([`behavioralDetectors.ts`](../../../backend/src/monitoring/behavioralDetectors.ts)):**
  - Detects `concurrency_race_burst`, `schema_payload_drift` (`__proto__`/`constructor.prototype`, negative numeric quantities, extreme overflow, type confusion), `bola_enumeration` (`:id` sweep by a single hashed principal), and `trust_sequence_drift` directly on `200 OK` / `2xx` traffic using `Universal CPG` route contracts & contention metadata — **zero reliance on `invariantProbes`** — wired into [`anomalyHeuristics.ts`](../../../backend/src/monitoring/anomalyHeuristics.ts), [`anomaly.job.ts`](../../../backend/src/monitoring/anomaly.job.ts), and [`triage.ts`](../../../backend/src/monitoring/triage.ts).
- **Blind Contract-Driven `Trust Gate G3` Fuzzer ([`schemaBlindFuzzer.ts`](../../../backend/src/engine/adversarial/variants/mutators/schemaBlindFuzzer.ts) + [`heldOut.ts`](../../../backend/src/engine/adversarial/variants/heldOut.ts)):**
  - Generates deterministic route/schema-adaptive held-out bypass variants (parallel jitter bursts, Unicode/whitespace/case/nested key perturbations, alternate auth/subrequest bypass headers, SSRF IPv6/octal/decimal encodings, traversal encodings) across all vulnerability classes while preserving strict `trustGate.ts`-only import isolation (`0` visibility to Red or Blue).

---

## 2. Geometry-Verified `/diagram-design` Diagrams (`4` New SVGs — `30/30` Total)

All 4 offline Editorial Light HTML sources passed `self_check.py --offline` (`OK`) and `verify_geometry.py` (`0` findings):

| Diagram | Source & SVG |
| :--- | :--- |
| **Architecture Delta (`Before vs. After`)** — `v6.4` vs `v7.0` Zero-Leakage Transformation | [`src/v70-architecture-delta.html`](../../diagrams/src/v70-architecture-delta.html) · [`v70-architecture-delta.svg`](../../diagrams/v70-architecture-delta.svg) |
| **Universal CPG (`L2`) + Cross-Repo `APIGraph` (`L1`)** — 2-Way Call Graph, Contracts & Trust Gaps | [`src/v70-universal-code-api-graph.html`](../../diagrams/src/v70-universal-code-api-graph.html) · [`v70-universal-code-api-graph.svg`](../../diagrams/v70-universal-code-api-graph.svg) |
| **Hierarchical Sub-Loop Agent Harness** — Planner, Deep-Dive Sub-Loops, Scratchpad & Memory | [`src/v70-hierarchical-agent-harness.html`](../../diagrams/src/v70-hierarchical-agent-harness.html) · [`v70-hierarchical-agent-harness.svg`](../../diagrams/v70-hierarchical-agent-harness.svg) |
| **End-to-End `v7.0` Security Workflow** — `2xx` Behavioral Radar → Sub-Loop Recon/Red↔Blue → Blind `G3` → Draft PR | [`src/v70-end-to-end-security-workflow.html`](../../diagrams/src/v70-end-to-end-security-workflow.html) · [`v70-end-to-end-security-workflow.svg`](../../diagrams/v70-end-to-end-security-workflow.svg) |

![v7.0 Architecture Delta](../../diagrams/v70-architecture-delta.svg)

![v7.0 Universal CPG + Cross-Repo APIGraph](../../diagrams/v70-universal-code-api-graph.svg)

![v7.0 Hierarchical Sub-Loop Agent Harness](../../diagrams/v70-hierarchical-agent-harness.svg)

![v7.0 End-to-End Security Workflow](../../diagrams/v70-end-to-end-security-workflow.svg)

---

## 3. Verification Summary

- **Backend (`cd backend && npm run typecheck && npm test && npm run build`):** **78/78 test files, 537/537 tests passed** (including `universalGraph.test.ts` `8/8`, `paymesh2026.test.ts` `4/4`, `threatWatchdog.test.ts` `3/3`, `hierarchicalRecon.test.ts` `5/5`, `behavioralDetectors.test.ts` `9/9`, `schemaBlindFuzzer.test.ts` `7/7`), `tsc --noEmit` & `tsc` build exit `0`.
- **Frontend (`cd frontend && npm run typecheck && npm test && npm run build`):** **21/21 test files, 102/102 tests passed**, `tsc --noEmit` & `vite build` exit `0`.
- **Playwright MCP Live Browser E2E (`1440×900`, isolated stack `:4428` API / `:4448` Shield Gateway / `:4478` Vite, fresh SQLite DB):**
  - Onboarded `paymesh-edge`, `paymesh-ledger`, `paymesh-partner-hub`, and `finledger-pay` with `invariantProbes: []`, verifying `0`-token `Universal CPG (L2)` (`32` entrypoints / `72` sinks) and `Cross-Repo APIGraph (L1)` (`5` cross-service links, `22` cross-service attack paths).
  - Sent live `200 OK` HTTP behavioral attacks (`8×` concurrent saga compensation burst + `__proto__`/negative-amount payload drift) through Shield Gateway `:4448` and verified immediate `concurrency_race_burst` and `schema_payload_drift` clusters on **Overview → Gateway & Canary** with `0` `invariantProbes`.
  - Executed Zero-Leakage Watchdog campaigns (`OWASP-MCP03-2025`, `CVE-2025-29927`) verifying exact target isolation (`Incident opened` vs `Immune`) and live `SOC War Room` broadcast on the **3D Virtual Office** (`0` console errors across the entire session).

---

## 4. Playwright MCP Live Screenshots (`1440×900`)

| Surface | Capture |
| :--- | :--- |
| Repositories & Departments Hub (`4` Repos · `32/72` Universal CPG Entrypoints/Sinks · `5` Cross-Service Channels) | ![Repositories Universal CPG Hub](./01-repositories-universal-cpg-hub.png) |
| Cross-Repo `APIGraph` (`L1 Fleet Topology` — `HTTP`, `Kafka`, `MQ` Links & `22` Cross-Service Attack Paths) | ![APIGraph L1 Cross-Repo Topology](./02-apigraph-l1-cross-repo-topology.png) |
| Universal `CPG` (`L2 · paymesh-ledger` `Shared State` Structural Contention Lens) | ![CPG L2 Structural Drilldown](./03-cpg-l2-structural-drilldown.png) |
| Live `200 OK` Behavioral Runtime Anomalies (`concurrency_race_burst` & `schema_payload_drift`, `invariantProbes: []`) | ![Runtime 2xx Behavioral Anomalies](./04-runtime-2xx-behavioral-anomalies.png) |
| Zero-Leakage Autonomous Threat Watchdog (`OWASP-MCP03-2025` & `CVE-2025-29927` Precision Pre-Filter) | ![Watchdog Zero-Leakage Hunt](./05-watchdog-zero-leakage-hunt.png) |
| 3D Cybernetic Campus (`All Departments (5)` · `4 × 8` Chibi Workers · Live `SOC War Room` Broadcast) | ![3D Campus 8 Workers War Room](./06-3d-campus-8-workers-war-room.png) |
