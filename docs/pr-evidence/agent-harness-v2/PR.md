# PR Evidence — AntFlow vNext Agent Harness v2, PTT Loop & 8-Worker Integration (`feat/agent-harness-v2` -> `develop`)

**Base:** `develop` (`ffbb4f0`) · **Feature Branch:** `feat/agent-harness-v2` · **Method:** Strict TDD (`REQ-001`..`REQ-018`) + Adversarial Review (`Model: "pro"`) + `/diagram-design` + Live Playwright E2E

---

## 1. Summary of Changes

### Slice S1 — Unified Hybrid-FSM Agent Harness & AST-Stratified ACI (`REQ-001`..`REQ-006`)
- **[agentHarness.ts](../../backend/src/engine/runtime/agentHarness.ts):** Built `runWorkerLoop` on Vercel AI SDK v7 (`generateText`, `stepCountIs`, `prepareStep`, `onStepFinish`) with phase-scoped `allowedTools`, deterministic `nextPhaseOnSuccess` transitions, precondition locks (`unlockRequires`), `submitRunwaySteps` terminal-tool runway forcing, `purifySandboxReport`, 5-observation `compactMessageHistory`, `>6,000`-char `OutputOffloader` (preserving full redacted payloads on `terminalTools` and in `allExtractedResults`), `DoomLoopDetector` (hint at 2, halt at 3), `SilentModelRefusalError`, `AUTHORIZED_SECURITY_FRAMING`, and per-step `onStepUsage`.
- **[astContext.ts](../../backend/src/engine/code-graph/astContext.ts), [code-graph/index.ts](../../backend/src/engine/code-graph/index.ts):** Added `extractAstCompoundContext` (TS Compiler API + Python AST/indentation fallback, `[20, 100]` line enclosing block, `functionSignature`, `returnStatements`) and new `SecurityCodeGraph` query modes `'symbol_skeleton'` and `'sibling_handlers'`.
- **[tools.ts](../../backend/src/engine/runtime/tools.ts):** Lowered `MAX_SEARCH_MATCHES` to `50` with `groupedByFile` summary; upgraded `read_file_slice` `'ast_block'` mode with 1-hop `calleeHints`; added IAM-gated `load_skill` (`workspace:files:read`), `edit_file_block` (exact + `>= 0.92` fuzzy anchor + post-edit TS/JSON/Python syntax auto-revert), `write_new_file` (new regression tests permitted, auto-unlink on syntax error), and `sandbox_http_probe` (quota `<= 6`); wired optional `trafficReader` / `containmentProposer` while preserving `not_available_in_phase` fallback; hardened `apply_worktree_patch` `--numstat -z` + extended rename/copy header parsing and `HEAD:./` prefix checks.

### Slice S2 — Execution Harness v2, PTT Red Tree, Counterexamples, Mutators & TrustGate (`REQ-007`..`REQ-013`)
- **[contracts/incident.ts](../../backend/src/engine/contracts/incident.ts) & [scenarioRunner.mjs](../../backend/src/engine/adversarial/scenarioRunner.mjs) & [arbiter.ts](../../backend/src/engine/adversarial/arbiter.ts):** Added optional `extract`, `parallelGroup`, `header`, and `maxDurationMs` (with zero `.default(...)`, preserving bit-identical legacy `FrozenImpactOracle` hashes); added runner metrics (`durationMs`, lowercase `headers`, `healthAliveAfter`), ephemeral `extract`/`{{var}}` interpolation with strict path-var (`UNSAFE_PATH_VAR_REGEX`) & header control-char (`INVALID_HEADER_VALUE_REGEX`) + `try/catch` protection around `http.request`, `parallelGroup` concurrent execution (`<= 8`), and `probeSandboxHttp` (`mode: 'probe'`).
- **[pttAttackTree.ts](../../backend/src/engine/adversarial/pttAttackTree.ts):** Added PentestGPT-inspired `SurfaceAttackTree` with immutable `applyLeafOnlyUpdate` (`LeafOnlyViolationError`), breadth-first sibling lane selection (`selectNextBreadthTask`), and bounded prompt rendering.
- **[counterexampleRegistry.ts](../../backend/src/engine/adversarial/counterexampleRegistry.ts), [contextPack.ts](../../backend/src/engine/adversarial/remediation/contextPack.ts), [engagementLoop.ts](../../backend/src/engine/adversarial/engagementLoop.ts):** Added cross-round `CounterexampleRegistry` rejecting duplicate `diffSha256` before oracle re-run (`duplicate_diff`) and forwarding I-6-clean `counterexamples` to Blue with zero Red/Oracle leaks.
- **[fintechMutators.ts](../../backend/src/engine/adversarial/variants/mutators/fintechMutators.ts) & [variants/index.ts](../../backend/src/engine/adversarial/variants/index.ts):** Added deterministic mutators for `auth_bypass`, `ssrf`, `path_traversal`, `injection`, `rce`, and `other` while keeping HTTP headers & `{{var}}` tokens intact and `variants/heldOut.ts` strictly isolated inside `trustGate.ts`.
- **[trustGate.ts](../../backend/src/engine/adversarial/trustGate.ts):** Added `testRuns?: 1 | 3` majority G4 test resilience (`>= 2/3`), `checkPatchAntiShortcuts`, `DiffScopeContext` route/entry shrinkage checks, and `guardDiffCheck()` inside `G6`.

### Slice S3 — `IncidentBlackboard`, Semantic AST Diff & Full 8-Worker Integration (`REQ-014`..`REQ-018`)
- **[incidentBlackboard.ts](../../backend/src/incidents/pipeline/incidentBlackboard.ts):** Added `extractSemanticAstDiff` (early-returning empty diff when `changedFiles` is empty), strict I-6 `projectForBlue` / `projectForRed`, and `classifyPipelineError`.
- **All 8 Core Workers Upgraded onto `runWorkerLoop`:**
  - `Recon & Threat Modeler`: [dagExecutor.ts](../../backend/src/engine/audit-dag/dagExecutor.ts) (`EXPLORE -> FINALIZE`, 5-obs compaction, `OutputOffloader`).
  - `Red Team Operator` & `Red Team Verifier` & `Blue Team Engineer`: [exploitPhase.ts](../../backend/src/engine/adversarial/exploitPhase.ts), [03-exploit.step.ts](../../backend/src/incidents/pipeline/03-exploit.step.ts), [05-engagement.step.ts](../../backend/src/incidents/pipeline/05-engagement.step.ts) (`SurfaceAttackTree`, `probeSandboxHttp`, post-edit `blueUnlockRequires`, `CounterexampleRegistry`, bounded `MAX_PARALLEL_FINDINGS = 2` with `AbortController` + `Promise.allSettled`).
  - `Security Gatekeeper`: [gatekeeperReview.ts](../../backend/src/engine/adversarial/gatekeeperReview.ts) + [container.ts](../../backend/src/container.ts) (`maxSteps: 5`, read-only `query_code_graph` + `read_file_slice`, `costRecorder`).
  - `Threat Intel Analyst`: [threatIntel.ts](../../backend/src/intel/threatIntel.ts) + [01-intake.step.ts](../../backend/src/incidents/pipeline/01-intake.step.ts) (`runWorkerLoop` with IRIS `rationale`-before-verdict, deterministic fallback preserved).
  - `Triage & Hunt Analyst`: [triage.ts](../../backend/src/monitoring/triage.ts), [anomaly.job.ts](../../backend/src/monitoring/anomaly.job.ts), [workerProfiles.ts](../../backend/src/workers/workerProfiles.ts) (`runWorkerLoop`, per-tool `enforceWorkerGate`, `collectOrgSecrets` redactor).
  - `Containment Officer`: [containmentReview.ts](../../backend/src/containment/containmentReview.ts) + [container.ts](../../backend/src/container.ts) (`compileSystemPrompt`, `runWorkerLoop`, correlation-scoped auth queue preventing cross-incident telemetry races, `costRecorder`).

---

## 2. Architecture & Benchmark Diagrams (`/diagram-design`)

All three offline Editorial Light diagrams passed `self_check.py --offline`, `verify_geometry.py` (`0` findings), `export_svg.py --system-fonts`, and visual inspection:

| Diagram | Source & Exported SVG |
| :--- | :--- |
| Hybrid-FSM `runWorkerLoop` & 8 Upgraded Digital Workers | [`src/v64-hybrid-fsm-harness.html`](../../diagrams/src/v64-hybrid-fsm-harness.html) · [`v64-hybrid-fsm-harness.svg`](../../diagrams/v64-hybrid-fsm-harness.svg) |
| Adversarial PTT (`SurfaceAttackTree`) & I-6 `IncidentBlackboard` Loop | [`src/v64-adversarial-ptt-loop.html`](../../diagrams/src/v64-adversarial-ptt-loop.html) · [`v64-adversarial-ptt-loop.svg`](../../diagrams/v64-adversarial-ptt-loop.svg) |
| Paired A/B Benchmark (`Without vs With Blueprint v2`) | [`src/v64-ab-benchmark-results.html`](../../diagrams/src/v64-ab-benchmark-results.html) · [`v64-ab-benchmark-results.svg`](../../diagrams/v64-ab-benchmark-results.svg) |

![Hybrid-FSM runWorkerLoop & 8 Upgraded Digital Workers](../../diagrams/v64-hybrid-fsm-harness.svg)

![Adversarial PTT & I-6 Engagement Loop](../../diagrams/v64-adversarial-ptt-loop.svg)

![Paired A/B Benchmark Results — Without Blueprint v2 (v1) vs With Blueprint v2 (v2)](../../diagrams/v64-ab-benchmark-results.svg)

---

## 3. Paired A/B Empirical Benchmark (`Without Blueprint v2 [v1]` vs `With Blueprint v2 [v2]`)

Full machine-generated results & methodology live in [`BENCHMARK_REPORT.md`](../../benchmarks/agent-harness-v2/BENCHMARK_REPORT.md) and [`ab-results.json`](../../benchmarks/agent-harness-v2/ab-results.json) (run via `cd backend && npm run bench:ab`, host `LocalProcessSandboxExecutor` fallback noted in §5):

| Track | Academic Dataset | `v1` (`Without Blueprint v2`) | `v2` (`With Blueprint v2`) | Delta / Exact *p*-value |
| :--- | :--- | :--- | :--- | :--- |
| **Track 1 — E2E Verified Root-Cause Fix** | `SecBench.js` (`24` live pairs: `gpt-6-astra`, `claude-sonnet-4-6`) | `12/24` (50.0%, 95% CI [31.4%, 68.6%]) | `@1`: `12/24` (50.0%, -35.47% in-tokens)<br>`@CE2`: **`15/24` (62.5%)** | **+12.5 pp** · McNemar *p* = `0.375` |
| **Track 2 — Contextual Gatekeeper Audit** | `Meta CyberSecEval v2` (`20` live multi-file cases, `gpt-6-astra`) | Acc `15.0%` (3/20) · Recall `30.0%` · Spec `0.0%` | Acc **`70.0%`** (14/20) · Recall **`80.0%`** · Spec **`60.0%`** | **+55.0 pp Acc** · McNemar *p* = `0.00341797` |
| **Track 3A — AST Context Efficiency** | `Meta CyberSecEval v2` (`526` JS+Py files) | Full: `173.05` tok · CompleteFn: `3.4%` (`18/526`) | AST: **`103.13`** tok · Skeleton: **`18.15`** tok · CompleteFn: **`58.4%`** (`307/526`) | **-40.4%** / **-89.51%** tokens · **+54.9 pp** |
| **Track 3B — Trajectory Compaction** | `SWE-bench Lite` (`50` trajectories) | `28,744.8` chars · `8,100` frames · TermOK `0/50` | **`14,458.22`** chars · **`900`** frames · TermOK **`50/50`** (`100%`) | **-49.7%** prompt · **+100.0 pp** |
| **Track 4 — Python Edit & Auto-Revert** | `SWE-bench Lite` (`120` paired trials on 30 real `.py` files) | Valid: `25.8%` (`31/120`) · Broken Disk: `96.7%` (`29/30`) | Valid: **`98.3%`** (`118/120`) · Broken Disk: **`0.0%`** (`0/30`) | **+72.5 pp** · McNemar *p* = `0` |
| **Track 5A — CVE-Bench Mutators** | `CVE-Bench` (`40` critical CVEs) | `0/40` (`1/7` vuln classes) | **`40/40`** (`7/7` classes, `160` variants, `0` crashes) | **+100.0 pp** |
| **Track 5B/C/D — PTT, Gates & I-6** | PTT (`12`) · BadPatchBench (`10+3`) · Flake (`15`) · Injections (`251`) | DFS `6` probes · Caught `4/10` (FP `0/3`) · Flake `0/15` | PTT **`3`** probes · Caught **`10/10`** (FP **`0/3`**) · Flake **`15/15`** · I-6 **`251/251`** (`0` leaks) | **-50%** probes · **+60 pp** / **+100 pp** |

---

## 4. Verification Summary

- **Backend (`cd backend && npm run typecheck && npm test && npm run build`):** **70/70 test files, 508/508 tests passed** (`0` failed, `0` skipped; `tsc --noEmit` & `tsc` build exit `0`).
- **Frontend (`cd frontend && npm run typecheck && npm test && npm run build`):** **17/17 test files, 76/76 tests passed** (`0` failed, `0` skipped; Vite build exit `0`).
- **Diagrams (`self_check.py --offline`, `verify_geometry.py`, `export_svg.py --system-fonts`):** Clean (`0` geometry findings across all 3 v6.4 SVGs including `v64-ab-benchmark-results.svg`).
- **Held-Out Boundary (`grep -rn "variants/heldOut" backend/src/`):** Imported exclusively by `engine/adversarial/trustGate.ts` (and unit tests).
- **Playwright MCP E2E Check (`1440x900` isolated stack `:4419 / :4439 / :4479` + `:4489` diagrams):**
  - Fresh workspace sign-up auto-provisioned all **8 active Core Workers**; Overview, Response Team, 3D Virtual Office, Fleet Knowledge Graph, and Signal Sources rendered with **0 uncaught console errors** and **0 failed `/api/*` requests** (diagram static server had 1 expected `/favicon.ico` 404).

---

## 5. Playwright Screenshots (`1440x900`)

| Surface | Capture |
| :--- | :--- |
| Overview Bento Console | ![Overview Console](./01-overview-console.png) |
| Response Team (`8` Provisioned Core Workers) | ![Response Team 8 Workers](./02-response-team-8-workers.png) |
| 3D Virtual Office & SOC War Room | ![3D Virtual Office](./03-office-3d-workforce.png) |
| Fleet Knowledge Graph (L1 Topology) | ![Fleet Knowledge Graph](./04-fleet-knowledge-graph.png) |
| Signal Sources (Watchdog, Audits & Shield Gateway) | ![Signal Sources](./05-watchdog-and-incidents.png) |
| Diagram — Hybrid-FSM `runWorkerLoop` & 8 Workers | ![Diagram Hybrid-FSM Harness](./06-diagram-hybrid-fsm-harness.png) |
| Diagram — Adversarial PTT & I-6 Wall | ![Diagram Adversarial PTT Loop](./07-diagram-adversarial-ptt-loop.png) |
