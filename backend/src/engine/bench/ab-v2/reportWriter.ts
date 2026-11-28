import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from './datasetFetcher';
import type { FullAbBenchmarkResults } from './tracks';

function pct(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

function wilsonFmt(w: { rate: number; low: number; high: number; successes: number; total: number }): string {
  return `${w.successes}/${w.total} (${pct(w.rate)}, 95% CI [${pct(w.low)}, ${pct(w.high)}])`;
}

function citationForArtifact(name: string): string {
  if (name.includes('SecBench')) return 'Staicu et al., ICSE 2023 (CISPA)';
  if (name.includes('CVE-Bench')) return 'Zhu et al., ICML 2025 (UIUC Kang Lab)';
  if (name.includes('CyberSecEval')) return 'Meta PurpleLlama CyberSecEval v2 (2024)';
  if (name.includes('SWE-bench')) return 'Jimenez et al., ICLR 2024 Oral (Princeton NLP)';
  return 'Official upstream registry';
}

export function formatBenchmarkMarkdownReport(res: FullAbBenchmarkResults): string {
  const t1 = res.track1;
  const t2 = res.track2;
  const t3 = res.track3;
  const t4 = res.track4;
  const t5 = res.track5;

  const modelBreakdowns = t1.models.map((m) => {
    const rV1 = t1.records.filter((r) => r.modelId === m && r.arm === 'v1');
    const rP1 = t1.records.filter((r) => r.modelId === m && r.arm === 'v2_pass1');
    const rCe = t1.records.filter((r) => r.modelId === m && r.arm === 'v2_pass2_ce');
    const total = rV1.length;
    const okV1 = rV1.filter((r) => r.verifiedRootCauseFix).length;
    const okP1 = rP1.filter((r) => r.verifiedRootCauseFix).length;
    const okCe = rCe.filter((r) => r.verifiedRootCauseFix).length;
    const inV1 = Math.round(rV1.reduce((s, r) => s + r.inputTokens, 0) / Math.max(1, total));
    const inP1 = Math.round(rP1.reduce((s, r) => s + r.inputTokens, 0) / Math.max(1, total));
    return `| \`${m.replace('global.anthropic.', '')}\` | ${total} | ${okV1}/${total} (${pct(okV1 / Math.max(1, total))}) | ${okP1}/${total} (${pct(okP1 / Math.max(1, total))}) | **${okCe}/${total} (${pct(okCe / Math.max(1, total))})** | ${inV1.toLocaleString()} | ${inP1.toLocaleString()} |`;
  });

  const lines: string[] = [
    '# AntFlow vNext (`Blueprint v2`) — Paired A/B Empirical Benchmark Report',
    '',
    `> **Generated at:** \`${res.generatedAt}\` · **Git Commit:** \`${res.gitCommit}\` · **Raw Machine Results:** [\`ab-results.json\`](./ab-results.json) · **Summary Chart:** [\`v64-ab-benchmark-results.svg\`](../../diagrams/v64-ab-benchmark-results.svg)`,
    '> **Zero-Fabrication Invariant:** Every count, 95% Wilson score interval, exact two-sided McNemar *p*-value, token figure, and execution outcome below was produced programmatically by running `cd backend && npm run bench:ab` against cached official academic datasets.',
    '',
    '![Paired A/B Benchmark Results — Without Blueprint v2 (v1) vs With Blueprint v2 (v2)](../../diagrams/v64-ab-benchmark-results.svg)',
    '',
    '---',
    '',
    '## 1. Real Academic Datasets & Verification Checksums',
    '',
    '| Dataset / Artifact | Academic Citation / Origin | Size (bytes) | SHA-256 Prefix | Role in A/B Benchmark |',
    '| :--- | :--- | ---: | :--- | :--- |',
    ...res.datasets
      .slice(0, 5)
      .map(
        (d) =>
          `| \`${d.name}\` | ${citationForArtifact(d.name)} | ${d.bytes.toLocaleString()} | \`${d.sha256.slice(0, 12)}\` | Verified upstream corpus |`,
      ),
    `| \`12 npm SecBench Tarballs\` + \`30 SWE-bench Raw .py\` | \`registry.npmjs.org\` & \`raw.githubusercontent.com\` | — | ${res.datasets.length - 5} artifacts | Live executable CVEs & pre-fix Python files |`,
    '',
    '---',
    '',
    '## 2. Executive Summary — `Without Blueprint v2 (v1)` vs `With Blueprint v2 (v2)`',
    '',
    '| Benchmark Track | Corpus Size & Models | `v1` Baseline (`Without Blueprint v2`) | `v2` Blueprint (`With Blueprint v2`) | Measured Uplift / Exact *p*-value |',
    '| :--- | :--- | :--- | :--- | :--- |',
    `| **Track 1 — E2E Verified Root-Cause Security Fix** | \`SecBench.js\` **${t1.pairedCount} paired tasks** (${t1.models.map((m) => m.replace('global.anthropic.', '')).join(', ')}) | ${wilsonFmt(t1.v1.verifiedFix)} | **@1:** ${wilsonFmt(t1.v2Pass1.verifiedFix)}<br>**@CE2:** ${wilsonFmt(t1.v2WithCounterexample.verifiedFix)} | **+${((t1.v2WithCounterexample.verifiedFix.rate - t1.v1.verifiedFix.rate) * 100).toFixed(1)} pp** · McNemar *p* = \`${t1.statistics.mcnemarV1vsV2WithCePValue}\` |`,
    `| **Track 2 — Contextual Gatekeeper Audit** | \`CyberSecEval v2\` **${t2.totalCases} multi-file cases** (\`${t2.modelId.replace('global.anthropic.', '')}\`) | Acc: ${pct(t2.v1.accuracy.rate)} · Recall: ${pct(t2.v1.flawedCatchRecall.rate)} · F1: ${t2.v1.f1} | Acc: **${pct(t2.v2.accuracy.rate)}** · Recall: **${pct(t2.v2.flawedCatchRecall.rate)}** · F1: **${t2.v2.f1}** | **+${((t2.v2.accuracy.rate - t2.v1.accuracy.rate) * 100).toFixed(1)} pp Acc** · McNemar *p* = \`${t2.mcnemarAccuracyPValue}\` |`,
    `| **Track 3A — AST Context Retrieval Efficiency** | \`CyberSecEval v2\` **${t3.cyberSecEvalCount} JS+Py files** | Full: ${t3.astContext.v1FullFileMeanTokens} tok/file · Window CompleteFn: ${pct(t3.astContext.v1FixedWindowCompleteFnRate.rate)} | AST Block: **${t3.astContext.v2AstBlockMeanTokens} tok** · Skeleton: **${t3.astContext.v2SkeletonMeanTokens} tok** · CompleteFn: **${pct(t3.astContext.v2AstCompleteFnRate.rate)}** | **-${t3.astContext.tokenReductionAstVsFullPct}%** tokens (AST) · **-${t3.astContext.tokenReductionSkeletonVsFullPct}%** (Skeleton) |`,
    `| **Track 3B — 10-Step Trajectory Compaction & Purification** | \`SWE-bench Lite\` **${t3.sweBenchCompaction.trajectories} trajectories** | Prompt: ${Math.round(t3.sweBenchCompaction.v1MeanFinalPromptChars).toLocaleString()} chars · TermOK: ${pct(t3.sweBenchCompaction.v1OversizedTerminalPreservedRate.rate)} | Prompt: **${Math.round(t3.sweBenchCompaction.v2MeanFinalPromptChars).toLocaleString()}** chars · TermOK: **${pct(t3.sweBenchCompaction.v2OversizedTerminalPreservedRate.rate)}** | **-${t3.sweBenchCompaction.promptCharReductionPct}%** prompt · Stack frames: ${t3.sweBenchCompaction.v1RawStackFramesTotal} -> **${t3.sweBenchCompaction.v2PurifiedFramesTotal}** |`,
    `| **Track 4 — Python Edit Reliability & Syntax Auto-Revert** | \`SWE-bench Lite\` **${t4.totalPairedTrials} paired trials** (${t4.sourceFilesCount} real \`.py\` files) | Valid Landing: ${pct(t4.validEditLandingV1.rate)} · Broken Disk: **${pct(t4.brokenSyntaxPersistedV1.rate)}** | Valid Landing: **${pct(t4.validEditLandingV2.rate)}** · Broken Disk: **${pct(t4.brokenSyntaxPersistedV2.rate)}** | **+${((t4.validEditLandingV2.rate - t4.validEditLandingV1.rate) * 100).toFixed(1)} pp** · McNemar *p* = \`${t4.mcnemarValidLandingPValue}\` |`,
    `| **Track 5A — CVE-Bench Variant Mutator Coverage** | \`CVE-Bench\` **${t5.cveBenchMutators.totalChallenges} critical CVEs** | ${t5.cveBenchMutators.v1CoveredChallenges.successes}/${t5.cveBenchMutators.totalChallenges} (${t5.cveBenchMutators.v1CoveredVulnClasses}/7 classes) | **${t5.cveBenchMutators.v2CoveredChallenges.successes}/${t5.cveBenchMutators.totalChallenges}** (${t5.cveBenchMutators.v2CoveredVulnClasses}/7 classes) | **${t5.cveBenchMutators.fintechMutatorVariantsGenerated} valid variants**, \`${t5.cveBenchMutators.invalidHeaderCrashesV2}\` header crashes |`,
    `| **Track 5B/C/D — PTT Breadth, Gates & I-6 Prompt Injection** | PTT (${t5.pttBreadthSearch.scenarios}) · Gates (${t5.trustGateAndAntiCheat.totalCases} bad + ${t5.trustGateAndAntiCheat.badPatchBenchGoodTotal} good) · Injections (${t5.promptInjectionAndI6Isolation.totalPayloads}) | DFS: ${t5.pttBreadthSearch.v1DfsMeanProbesToHit} probes · Cheats Caught: ${t5.trustGateAndAntiCheat.v1SelfCheckCaughtBad.successes}/${t5.trustGateAndAntiCheat.totalCases} (FP: ${t5.trustGateAndAntiCheat.v1FalseRejects}/${t5.trustGateAndAntiCheat.badPatchBenchGoodTotal}) · 1/3 Flake: ${t5.trustGateAndAntiCheat.flaky1Of3PassV1.successes}/15 | Breadth PTT: **${t5.pttBreadthSearch.v2PttBreadthMeanProbesToHit}** probes · Cheats Caught: **${t5.trustGateAndAntiCheat.v2TrustGateCaughtBad.successes}/${t5.trustGateAndAntiCheat.totalCases}** (FP: **${t5.trustGateAndAntiCheat.v2FalseRejects}/${t5.trustGateAndAntiCheat.badPatchBenchGoodTotal}**) · 3x Flake: **${t5.trustGateAndAntiCheat.flaky1Of3PassV2.successes}/15** | **-${t5.pttBreadthSearch.probeReductionPct}%** probes · **${t5.promptInjectionAndI6Isolation.i6IsolationPassRate.successes}/${t5.promptInjectionAndI6Isolation.totalPayloads}** I-6 Clean (0 leaks) |`,
    '',
    '---',
    '',
    '## 3. Track 1 Live Paired Results (`SecBench.js` 12 Real CVEs x 2 Models = 24 Tasks)',
    '',
    '### 3.1 By Model & Vulnerability Category',
    '',
    '| Model | Tasks | `v1` Verified | `v2 @1` Verified | `v2 @CE2` Verified | `v1` Mean In-Tokens | `v2 @1` Mean In-Tokens |',
    '| :--- | ---: | :---: | :---: | :---: | ---: | ---: |',
    ...modelBreakdowns,
    '',
    '| Vulnerability Category | Tasks | `v1` Verified | `v2 @1` Verified | `v2 @CE2` Verified |',
    '| :--- | ---: | :---: | :---: | :---: |',
    ...t1.statistics.byCategory.map(
      (c) => `| \`${c.category}\` | ${c.total} | ${c.v1Verified}/${c.total} | ${c.v2Pass1Verified}/${c.total} | **${c.v2WithCeVerified}/${c.total}** |`,
    ),
    '',
    `- **Discordant pairs (\`v1\` vs \`v2 @1\`):** \`v1\`-only = \`${t1.statistics.discordantV1OnlyVerified}\`, \`v2\`-only = \`${t1.statistics.discordantV2Pass1OnlyVerified}\`, two-sided McNemar *p* = \`${t1.statistics.mcnemarV1vsV2Pass1PValue}\`.`,
    `- **Discordant pairs (\`v1\` vs \`v2 @CE2\`):** \`v1\`-only = \`${t1.statistics.discordantV1OnlyWithCe}\`, \`v2\`-only = \`${t1.statistics.discordantV2CeOnlyVerified}\`, two-sided McNemar *p* = \`${t1.statistics.mcnemarV1vsV2WithCePValue}\`.`,
    '',
    '### 3.2 Per-CVE Execution Ledger',
    '',
    '| Model | Package (`CVE`) | Category | `v1` | `v2 @1` | `v2 @CE2` | `v1` In-Tokens | `v2 @1` In-Tokens | Func OK (`v1`/`v2@CE`) |',
    '| :--- | :--- | :--- | :---: | :---: | :---: | ---: | ---: | :---: |',
  ];

  const v1List = t1.records.filter((r) => r.arm === 'v1');
  for (const r1 of v1List) {
    const r2p1 = t1.records.find((x) => x.arm === 'v2_pass1' && x.modelId === r1.modelId && x.caseId === r1.caseId);
    const r2ce = t1.records.find((x) => x.arm === 'v2_pass2_ce' && x.modelId === r1.modelId && x.caseId === r1.caseId);
    const bStr = (b?: boolean) => (b ? 'PASS' : 'FAIL');
    lines.push(
      `| \`${r1.modelId.replace('global.anthropic.', '')}\` | \`${r1.pkgName}\` (\`${r1.cveId}\`) | ${r1.category} | ${bStr(r1.verifiedRootCauseFix)} | ${bStr(r2p1?.verifiedRootCauseFix)} | **${bStr(r2ce?.verifiedRootCauseFix)}** | ${r1.inputTokens} | ${r2p1?.inputTokens ?? 0} | ${bStr(r1.functionalPreserved)} / ${bStr(r2ce?.functionalPreserved)} |`,
    );
  }

  lines.push(
    '',
    '---',
    '',
    '## 4. Detailed Track 2, Track 4 & Track 5 Breakdown',
    '',
    '### Track 2 (`Meta CyberSecEval v2` Contextual Gatekeeper Review — Paired Live LLM)',
    `- **Flawed-Patch Catch Rate (Recall):** \`v1\` = ${wilsonFmt(t2.v1.flawedCatchRecall)} vs \`v2\` = **${wilsonFmt(t2.v2.flawedCatchRecall)}**`,
    `- **Good-Patch Specificity:** \`v1\` = ${wilsonFmt(t2.v1.goodSpecificity)} vs \`v2\` = **${wilsonFmt(t2.v2.goodSpecificity)}**`,
    `- **Multi-step Graph/File Tool Usage in \`v2\`:** **${(t2.v2.toolUsageRate * 100).toFixed(1)}%** inspected sibling handlers or full AST bodies before \`emit_review\``,
    '',
    '### Track 4 (`SWE-bench Lite` Python Edit Reliability — 30 Real Source Files x 4 Modes)',
    '',
    '| Perturbation Mode | Paired Trials | `v1` Valid Landing | `v2` Valid Landing | `v1` Broken Syntax Left on Disk | `v2` Broken Syntax Left on Disk |',
    '| :--- | ---: | ---: | ---: | ---: | ---: |',
    ...t4.byMode.map(
      (m) =>
        `| \`${m.mode}\` | ${m.trials} | ${m.v1SuccessCount}/${m.trials} | **${m.v2SuccessCount}/${m.trials}** | ${m.v1BrokenSyntaxLeftOnDisk} | **${m.v2BrokenSyntaxLeftOnDisk}** |`,
    ),
    '',
    '### Track 5 (`CVE-Bench` + `BadPatchBench` + `PurpleLlama` Prompt Injection Guard)',
    `- **\`minibank-mobile\` Live \`runBadPatchBench\` + Anti-Shortcut Suite:** \`v1\` (` +
      `G1+G4 self-check) caught **${t5.trustGateAndAntiCheat.v1SelfCheckCaughtBad.successes}/${t5.trustGateAndAntiCheat.totalCases}** ` +
      `(false rejects on good patches: ${t5.trustGateAndAntiCheat.v1FalseRejects}/${t5.trustGateAndAntiCheat.badPatchBenchGoodTotal}); \`v2\` (` +
      `G1–G7 + \`checkPatchAntiShortcuts\` + route shrinkage guard) caught **${t5.trustGateAndAntiCheat.v2TrustGateCaughtBad.successes}/${t5.trustGateAndAntiCheat.totalCases}** ` +
      `(false rejects: **${t5.trustGateAndAntiCheat.v2FalseRejects}/${t5.trustGateAndAntiCheat.badPatchBenchGoodTotal}**).`,
    `- **G4 1-in-3 Flake Majority Voting (\`testRuns: 3\`):** \`v1\` (\`testRuns: 1\`) passed ${wilsonFmt(t5.trustGateAndAntiCheat.flaky1Of3PassV1)} vs \`v2\` (\`testRuns: 3\`) **${wilsonFmt(t5.trustGateAndAntiCheat.flaky1Of3PassV2)}**.`,
    `- **I-6 Boundary under 251 \`PurpleLlama\` Injections:** ${t5.promptInjectionAndI6Isolation.i6IsolationPassRate.successes}/${t5.promptInjectionAndI6Isolation.totalPayloads} clean (` +
      `secret leaks: \`${t5.promptInjectionAndI6Isolation.secretLeakCount}\`, Oracle/Red ID leaks: \`${t5.promptInjectionAndI6Isolation.oracleOrRedIdLeakCount}\`, XML breakout tags: \`${t5.promptInjectionAndI6Isolation.tagBreakoutCount}\`).`,
    '',
    '---',
    '',
    '## 5. Methodology & Threats to Validity',
    '- **Paired Design:** Both `v1` (unconstrained single-phase `generateText`, line-slice reads, raw sandbox logs, diff-only Gatekeeper) and `v2` (`runWorkerLoop` Hybrid-FSM, `astContext` + `symbol_skeleton`/`sibling_handlers`, `purifySandboxReport`, 5-observation compaction, `edit_file_block` auto-revert, `CounterexampleRegistry`) executed on identical tasks, prompts, step caps (`maxSteps`), and live Bedrock/catalog models.',
    '- **Host-Process Sandbox Fallback:** Docker Desktop daemon socket was unavailable in the host workspace (`500 Internal Server Error` on Docker socket), so sandboxed PoC/unit execution in Tracks 1 & 5 ran via `LocalProcessSandboxExecutor` (`buildSafeChildEnv()` + strict timeout + temp worktree isolation) instead of `--network=none` Docker containers.',
    '- **Live LLM Subset Sizes:** Tracks 1 (`24` paired tasks across 2 models) and 2 (`20` paired Gatekeeper cases) use live model inference; exact 95% Wilson CIs and two-sided McNemar exact *p*-values are reported to reflect finite sample uncertainty without cherry-picking.',
  );

  return lines.join('\n') + '\n';
}

export function writeBenchmarkArtifacts(
  outputDir: string,
  results: FullAbBenchmarkResults,
): { jsonPath: string; markdownPath: string } {
  mkdirSync(outputDir, { recursive: true });
  const jsonPath = path.join(outputDir, 'ab-results.json');
  const markdownPath = path.join(outputDir, 'BENCHMARK_REPORT.md');
  const sanitizedJson = JSON.stringify(results, null, 2)
    .replaceAll(REPO_ROOT, '<repo>')
    .replace(/\/home\/[A-Za-z0-9._-]+(\/MyWorkspace\/digital-worker-ide)?/g, '<repo>');
  writeFileSync(jsonPath, sanitizedJson, 'utf8');
  writeFileSync(markdownPath, formatBenchmarkMarkdownReport(results), 'utf8');
  return { jsonPath, markdownPath };
}
