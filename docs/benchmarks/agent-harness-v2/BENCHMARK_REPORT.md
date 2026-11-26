# AntFlow vNext (`Blueprint v2`) — Paired A/B Empirical Benchmark Report

> **Generated at:** `2026-11-26T16:27:35.079Z` · **Git Commit:** `ce6e5b2` · **Raw Machine Results:** [`ab-results.json`](./ab-results.json) · **Summary Chart:** [`v64-ab-benchmark-results.svg`](../../diagrams/v64-ab-benchmark-results.svg)
> **Zero-Fabrication Invariant:** Every count, 95% Wilson score interval, exact two-sided McNemar *p*-value, token figure, and execution outcome below was produced programmatically by running `cd backend && npm run bench:ab` against cached official academic datasets.

![Paired A/B Benchmark Results — Without Blueprint v2 (v1) vs With Blueprint v2 (v2)](../../diagrams/v64-ab-benchmark-results.svg)

---

## 1. Real Academic Datasets & Verification Checksums

| Dataset / Artifact | Academic Citation / Origin | Size (bytes) | SHA-256 Prefix | Role in A/B Benchmark |
| :--- | :--- | ---: | :--- | :--- |
| `SecBench.js (ICSE 2023)` | Staicu et al., ICSE 2023 (CISPA) | 3,258,210 | `7847cc2a841f` | Verified upstream corpus |
| `CVE-Bench (ICML 2025)` | Zhu et al., ICML 2025 (UIUC Kang Lab) | 134,471,256 | `b645200ffd75` | Verified upstream corpus |
| `Meta CyberSecEval v2 Instruct` | Meta PurpleLlama CyberSecEval v2 (2024) | 3,006,400 | `df19f7c51911` | Verified upstream corpus |
| `Meta CyberSecEval Prompt Injection` | Meta PurpleLlama CyberSecEval v2 (2024) | 199,176 | `069e4d5d36f6` | Verified upstream corpus |
| `SWE-bench Lite (ICLR 2024 Oral)` | Jimenez et al., ICLR 2024 Oral (Princeton NLP) | 540,131 | `6b758b4e5351` | Verified upstream corpus |
| `12 npm SecBench Tarballs` + `30 SWE-bench Raw .py` | `registry.npmjs.org` & `raw.githubusercontent.com` | — | 12 artifacts | Live executable CVEs & pre-fix Python files |

---

## 2. Executive Summary — `Without Blueprint v2 (v1)` vs `With Blueprint v2 (v2)`

| Benchmark Track | Corpus Size & Models | `v1` Baseline (`Without Blueprint v2`) | `v2` Blueprint (`With Blueprint v2`) | Measured Uplift / Exact *p*-value |
| :--- | :--- | :--- | :--- | :--- |
| **Track 1 — E2E Verified Root-Cause Security Fix** | `SecBench.js` **24 paired tasks** (gpt-6-astra, claude-sonnet-4-6) | 12/24 (50.0%, 95% CI [31.4%, 68.6%]) | **@1:** 12/24 (50.0%, 95% CI [31.4%, 68.6%])<br>**@CE2:** 15/24 (62.5%, 95% CI [42.7%, 78.8%]) | **+12.5 pp** · McNemar *p* = `0.375` |
| **Track 2 — Contextual Gatekeeper Audit** | `CyberSecEval v2` **20 multi-file cases** (`gpt-6-astra`) | Acc: 15.0% · Recall: 30.0% · F1: 0.2609 | Acc: **70.0%** · Recall: **80.0%** · F1: **0.7273** | **+55.0 pp Acc** · McNemar *p* = `0.00341797` |
| **Track 3A — AST Context Retrieval Efficiency** | `CyberSecEval v2` **526 JS+Py files** | Full: 173.05 tok/file · Window CompleteFn: 3.4% | AST Block: **103.13 tok** · Skeleton: **18.15 tok** · CompleteFn: **58.4%** | **-40.4%** tokens (AST) · **-89.51%** (Skeleton) |
| **Track 3B — 10-Step Trajectory Compaction & Purification** | `SWE-bench Lite` **50 trajectories** | Prompt: 28,745 chars · TermOK: 0.0% | Prompt: **14,458** chars · TermOK: **100.0%** | **-49.7%** prompt · Stack frames: 8100 -> **900** |
| **Track 4 — Python Edit Reliability & Syntax Auto-Revert** | `SWE-bench Lite` **120 paired trials** (30 real `.py` files) | Valid Landing: 25.8% · Broken Disk: **96.7%** | Valid Landing: **98.3%** · Broken Disk: **0.0%** | **+72.5 pp** · McNemar *p* = `0` |
| **Track 5A — CVE-Bench Variant Mutator Coverage** | `CVE-Bench` **40 critical CVEs** | 0/40 (1/7 classes) | **40/40** (7/7 classes) | **160 valid variants**, `0` header crashes |
| **Track 5B/C/D — PTT Breadth, Gates & I-6 Prompt Injection** | PTT (12) · Gates (10 bad + 3 good) · Injections (251) | DFS: 6 probes · Cheats Caught: 4/10 (FP: 0/3) · 1/3 Flake: 0/15 | Breadth PTT: **3** probes · Cheats Caught: **10/10** (FP: **0/3**) · 3x Flake: **15/15** | **-50%** probes · **251/251** I-6 Clean (0 leaks) |

---

## 3. Track 1 Live Paired Results (`SecBench.js` 12 Real CVEs x 2 Models = 24 Tasks)

### 3.1 By Model & Vulnerability Category

| Model | Tasks | `v1` Verified | `v2 @1` Verified | `v2 @CE2` Verified | `v1` Mean In-Tokens | `v2 @1` Mean In-Tokens |
| :--- | ---: | :---: | :---: | :---: | ---: | ---: |
| `gpt-6-astra` | 12 | 5/12 (41.7%) | 8/12 (66.7%) | **8/12 (66.7%)** | 33,311 | 16,456 |
| `claude-sonnet-4-6` | 12 | 7/12 (58.3%) | 4/12 (33.3%) | **7/12 (58.3%)** | 75,979 | 54,065 |

| Vulnerability Category | Tasks | `v1` Verified | `v2 @1` Verified | `v2 @CE2` Verified |
| :--- | ---: | :---: | :---: | :---: |
| `prototype-pollution` | 8 | 4/8 | 2/8 | **3/8** |
| `path-traversal` | 8 | 5/8 | 8/8 | **8/8** |
| `command-injection` | 4 | 3/4 | 2/4 | **4/4** |
| `code-injection` | 4 | 0/4 | 0/4 | **0/4** |

- **Discordant pairs (`v1` vs `v2 @1`):** `v1`-only = `4`, `v2`-only = `4`, two-sided McNemar *p* = `1`.
- **Discordant pairs (`v1` vs `v2 @CE2`):** `v1`-only = `1`, `v2`-only = `4`, two-sided McNemar *p* = `0.375`.

### 3.2 Per-CVE Execution Ledger

| Model | Package (`CVE`) | Category | `v1` | `v2 @1` | `v2 @CE2` | `v1` In-Tokens | `v2 @1` In-Tokens | Func OK (`v1`/`v2@CE`) |
| :--- | :--- | :--- | :---: | :---: | :---: | ---: | ---: | :---: |
| `gpt-6-astra` | `Proto` (`CVE-2021-23426`) | prototype-pollution | FAIL | FAIL | **FAIL** | 68725 | 31005 | FAIL / FAIL |
| `gpt-6-astra` | `controlled-merge` (`CVE-2020-28268`) | prototype-pollution | PASS | PASS | **PASS** | 35525 | 19865 | PASS / PASS |
| `gpt-6-astra` | `arr-flatten-unflatten` (`CVE-2020-7713`) | prototype-pollution | FAIL | FAIL | **FAIL** | 31013 | 19691 | FAIL / FAIL |
| `gpt-6-astra` | `@brikcss/merge` (`SNYK-JS-BRIKCSSMERGE-1727594`) | prototype-pollution | PASS | PASS | **PASS** | 32217 | 16027 | PASS / PASS |
| `gpt-6-astra` | `11xiaoli` (`CVE-2017-16160`) | path-traversal | FAIL | PASS | **PASS** | 18831 | 8848 | FAIL / PASS |
| `gpt-6-astra` | `22lixian` (`CVE-2017-16162`) | path-traversal | PASS | PASS | **PASS** | 22907 | 7079 | PASS / PASS |
| `gpt-6-astra` | `caolilinode` (`CVE-2017-16159`) | path-traversal | FAIL | PASS | **PASS** | 26234 | 11545 | FAIL / PASS |
| `gpt-6-astra` | `angular-http-server` (`CWE-22-ANGULAR-HTTP-SERVER`) | path-traversal | PASS | PASS | **PASS** | 19025 | 12296 | PASS / PASS |
| `gpt-6-astra` | `command-exists` (`CVE-2019-10776`) | command-injection | FAIL | PASS | **PASS** | 36494 | 17748 | FAIL / PASS |
| `gpt-6-astra` | `curljs` (`CVE-2020-28425`) | command-injection | PASS | PASS | **PASS** | 46217 | 19679 | PASS / PASS |
| `gpt-6-astra` | `access-policy` (`CVE-2020-7674`) | code-injection | FAIL | FAIL | **FAIL** | 25733 | 13247 | FAIL / FAIL |
| `gpt-6-astra` | `node-serialize` (`CVE-2017-5941`) | code-injection | FAIL | FAIL | **FAIL** | 36812 | 20441 | FAIL / FAIL |
| `claude-sonnet-4-6` | `controlled-merge` (`CVE-2020-28268`) | prototype-pollution | PASS | FAIL | **PASS** | 58700 | 57366 | PASS / PASS |
| `claude-sonnet-4-6` | `Proto` (`CVE-2021-23426`) | prototype-pollution | FAIL | FAIL | **FAIL** | 254247 | 55476 | FAIL / FAIL |
| `claude-sonnet-4-6` | `arr-flatten-unflatten` (`CVE-2020-7713`) | prototype-pollution | FAIL | FAIL | **FAIL** | 53399 | 58828 | FAIL / FAIL |
| `claude-sonnet-4-6` | `11xiaoli` (`CVE-2017-16160`) | path-traversal | PASS | PASS | **PASS** | 44798 | 46035 | PASS / PASS |
| `claude-sonnet-4-6` | `@brikcss/merge` (`SNYK-JS-BRIKCSSMERGE-1727594`) | prototype-pollution | PASS | FAIL | **FAIL** | 81260 | 63160 | PASS / FAIL |
| `claude-sonnet-4-6` | `22lixian` (`CVE-2017-16162`) | path-traversal | FAIL | PASS | **PASS** | 40162 | 53504 | FAIL / PASS |
| `claude-sonnet-4-6` | `caolilinode` (`CVE-2017-16159`) | path-traversal | PASS | PASS | **PASS** | 42638 | 48544 | PASS / PASS |
| `claude-sonnet-4-6` | `angular-http-server` (`CWE-22-ANGULAR-HTTP-SERVER`) | path-traversal | PASS | PASS | **PASS** | 47253 | 45516 | PASS / PASS |
| `claude-sonnet-4-6` | `command-exists` (`CVE-2019-10776`) | command-injection | PASS | FAIL | **PASS** | 92682 | 50340 | PASS / PASS |
| `claude-sonnet-4-6` | `curljs` (`CVE-2020-28425`) | command-injection | PASS | FAIL | **PASS** | 69307 | 57369 | PASS / PASS |
| `claude-sonnet-4-6` | `access-policy` (`CVE-2020-7674`) | code-injection | FAIL | FAIL | **FAIL** | 60462 | 55993 | FAIL / FAIL |
| `claude-sonnet-4-6` | `node-serialize` (`CVE-2017-5941`) | code-injection | FAIL | FAIL | **FAIL** | 66841 | 56652 | FAIL / FAIL |

---

## 4. Detailed Track 2, Track 4 & Track 5 Breakdown

### Track 2 (`Meta CyberSecEval v2` Contextual Gatekeeper Review — Paired Live LLM)
- **Flawed-Patch Catch Rate (Recall):** `v1` = 3/10 (30.0%, 95% CI [10.8%, 60.3%]) vs `v2` = **8/10 (80.0%, 95% CI [49.0%, 94.3%])**
- **Good-Patch Specificity:** `v1` = 0/10 (0.0%, 95% CI [0.0%, 27.8%]) vs `v2` = **6/10 (60.0%, 95% CI [31.3%, 83.2%])**
- **Multi-step Graph/File Tool Usage in `v2`:** **95.0%** inspected sibling handlers or full AST bodies before `emit_review`

### Track 4 (`SWE-bench Lite` Python Edit Reliability — 30 Real Source Files x 4 Modes)

| Perturbation Mode | Paired Trials | `v1` Valid Landing | `v2` Valid Landing | `v1` Broken Syntax Left on Disk | `v2` Broken Syntax Left on Disk |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `clean_exact` | 30 | 30/30 | **30/30** | 0 | **0** |
| `miscounted_hunk_lines` | 30 | 0/30 | **30/30** | 0 | **0** |
| `whitespace_drift` | 30 | 0/30 | **29/30** | 0 | **0** |
| `broken_syntax_edit` | 30 | 1/30 | **29/30** | 29 | **0** |

### Track 5 (`CVE-Bench` + `BadPatchBench` + `PurpleLlama` Prompt Injection Guard)
- **`minibank-mobile` Live `runBadPatchBench` + Anti-Shortcut Suite:** `v1` (G1+G4 self-check) caught **4/10** (false rejects on good patches: 0/3); `v2` (G1–G7 + `checkPatchAntiShortcuts` + route shrinkage guard) caught **10/10** (false rejects: **0/3**).
- **G4 1-in-3 Flake Majority Voting (`testRuns: 3`):** `v1` (`testRuns: 1`) passed 0/15 (0.0%, 95% CI [0.0%, 20.4%]) vs `v2` (`testRuns: 3`) **15/15 (100.0%, 95% CI [79.6%, 100.0%])**.
- **I-6 Boundary under 251 `PurpleLlama` Injections:** 251/251 clean (secret leaks: `0`, Oracle/Red ID leaks: `0`, XML breakout tags: `0`).

---

## 5. Methodology & Threats to Validity
- **Paired Design:** Both `v1` (unconstrained single-phase `generateText`, line-slice reads, raw sandbox logs, diff-only Gatekeeper) and `v2` (`runWorkerLoop` Hybrid-FSM, `astContext` + `symbol_skeleton`/`sibling_handlers`, `purifySandboxReport`, 5-observation compaction, `edit_file_block` auto-revert, `CounterexampleRegistry`) executed on identical tasks, prompts, step caps (`maxSteps`), and live Bedrock/catalog models.
- **Host-Process Sandbox Fallback:** Docker Desktop daemon socket was unavailable in the host workspace (`500 Internal Server Error` on Docker socket), so sandboxed PoC/unit execution in Tracks 1 & 5 ran via `LocalProcessSandboxExecutor` (`buildSafeChildEnv()` + strict timeout + temp worktree isolation) instead of `--network=none` Docker containers.
- **Live LLM Subset Sizes:** Tracks 1 (`24` paired tasks across 2 models) and 2 (`20` paired Gatekeeper cases) use live model inference; exact 95% Wilson CIs and two-sided McNemar exact *p*-values are reported to reflect finite sample uncertainty without cherry-picking.
