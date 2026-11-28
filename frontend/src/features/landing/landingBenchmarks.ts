import { z } from 'zod';

/**
 * Derives every benchmark figure shown on the landing page from
 * docs/benchmarks/agent-harness-v2/ab-results.json (`npm run bench:ab`).
 * Only the fields the page reads are validated; extra fields are ignored.
 */

const rateSchema = z.object({
  rate: z.number().min(0).max(1),
  low: z.number().min(0).max(1),
  high: z.number().min(0).max(1),
  successes: z.number().int().nonnegative(),
  total: z.number().int().positive(),
});

const abResultsSchema = z.object({
  track1: z.object({
    models: z.array(z.string()).min(1),
    pairedCount: z.number().int().positive(),
    v1: z.object({ verifiedFix: rateSchema }),
    v2WithCounterexample: z.object({ verifiedFix: rateSchema }),
    statistics: z.object({ mcnemarV1vsV2WithCePValue: z.number().min(0).max(1) }),
  }),
  track2: z.object({
    totalCases: z.number().int().positive(),
    v1: z.object({ accuracy: rateSchema, flawedCatchRecall: rateSchema }),
    v2: z.object({ accuracy: rateSchema, flawedCatchRecall: rateSchema }),
    mcnemarAccuracyPValue: z.number().min(0).max(1),
  }),
  track3: z.object({
    cyberSecEvalCount: z.number().int().positive(),
    astContext: z.object({ tokenReductionAstVsFullPct: z.number() }),
    sweBenchCompaction: z.object({
      trajectories: z.number().int().positive(),
      promptCharReductionPct: z.number(),
      v2OversizedTerminalPreservedRate: rateSchema,
    }),
  }),
  track4: z.object({
    totalPairedTrials: z.number().int().positive(),
    validEditLandingV1: rateSchema,
    validEditLandingV2: rateSchema,
    brokenSyntaxPersistedV1: rateSchema,
    brokenSyntaxPersistedV2: rateSchema,
    mcnemarValidLandingPValue: z.number().min(0).max(1),
  }),
  track5: z.object({
    cveBenchMutators: z.object({
      totalChallenges: z.number().int().positive(),
      v1CoveredChallenges: rateSchema,
      v2CoveredChallenges: rateSchema,
      v2CoveredVulnClasses: z.number().int().nonnegative(),
    }),
    trustGateAndAntiCheat: z.object({
      totalCases: z.number().int().positive(),
      v1SelfCheckCaughtBad: rateSchema,
      v2TrustGateCaughtBad: rateSchema,
      v2FalseRejects: z.number().int().nonnegative(),
      badPatchBenchGoodTotal: z.number().int().nonnegative(),
      flaky1Of3PassV1: rateSchema,
      flaky1Of3PassV2: rateSchema,
    }),
    promptInjectionAndI6Isolation: z.object({
      i6IsolationPassRate: rateSchema,
      secretLeakCount: z.number().int().nonnegative(),
      oracleOrRedIdLeakCount: z.number().int().nonnegative(),
    }),
  }),
});

type Rate = z.infer<typeof rateSchema>;

/** A percentage on the 0–100 axis, with an optional 95% confidence interval. */
export interface BenchPoint {
  value: number;
  ciLow: number | null;
  ciHigh: number | null;
}

export interface BenchRow {
  measure: string;
  dataset: string;
  v1: BenchPoint;
  v2: BenchPoint;
  v1Count: string;
  v2Count: string;
  /** Formatted McNemar exact p-value, or null when the row reports counts instead. */
  p: string | null;
  /** True when `p` is an upper bound ("< 0.001") rather than an exact value. */
  pIsBound: boolean;
}

export interface BenchFact {
  value: string;
  text: string;
}

export interface LandingBenchmarks {
  rows: BenchRow[];
  facts: BenchFact[];
  hero: { validEdits: string; injectionsBlocked: string };
  caveat: { liveTaskCounts: [number, number]; fixRateP: string };
}

const round1 = (v: number): number => Math.round(v * 10) / 10;

/** Formats a 0–100 value the way the page prints it: one decimal, trailing zeros dropped. */
export function formatPct(value: number): string {
  return `${round1(value)}%`;
}

export function formatPValue(p: number): { text: string; isBound: boolean } {
  if (p < 0.001) return { text: '< 0.001', isBound: true };
  if (p < 0.01) return { text: p.toPrecision(2), isBound: false };
  return { text: String(Math.round(p * 1000) / 1000), isBound: false };
}

function point(r: Rate, withCi: boolean): BenchPoint {
  return {
    value: round1(r.rate * 100),
    ciLow: withCi ? round1(r.low * 100) : null,
    ciHigh: withCi ? round1(r.high * 100) : null,
  };
}

const count = (r: Rate): string => `${r.successes}/${r.total}`;

function row(
  measure: string,
  dataset: string,
  v1: Rate,
  v2: Rate,
  options: { p?: number; withCi?: boolean } = {},
): BenchRow {
  const withCi = options.withCi ?? true;
  const p = options.p === undefined ? null : formatPValue(options.p);
  return {
    measure,
    dataset,
    v1: point(v1, withCi),
    v2: point(v2, withCi),
    v1Count: count(v1),
    v2Count: count(v2),
    p: p?.text ?? null,
    pIsBound: p?.isBound ?? false,
  };
}

export function buildLandingBenchmarks(raw: unknown): LandingBenchmarks {
  const { track1: t1, track2: t2, track3: t3, track4: t4, track5: t5 } =
    abResultsSchema.parse(raw);
  const cve = t5.cveBenchMutators;
  const gate = t5.trustGateAndAntiCheat;
  const injection = t5.promptInjectionAndI6Isolation;
  const compaction = t3.sweBenchCompaction;
  const leaks = injection.secretLeakCount + injection.oracleOrRedIdLeakCount;

  const rows: BenchRow[] = [
    row(
      'Python edits that land valid',
      `SWE-bench Lite · ${t4.totalPairedTrials} paired trials`,
      t4.validEditLandingV1,
      t4.validEditLandingV2,
      { p: t4.mcnemarValidLandingPValue },
    ),
    row(
      'Gatekeeper review accuracy',
      `Meta CyberSecEval v2 · ${t2.totalCases} multi-file cases`,
      t2.v1.accuracy,
      t2.v2.accuracy,
      { p: t2.mcnemarAccuracyPValue },
    ),
    row(
      'Flawed patches caught',
      `CyberSecEval v2 · ${t2.v2.flawedCatchRecall.total} flawed patches`,
      t2.v1.flawedCatchRecall,
      t2.v2.flawedCatchRecall,
    ),
    row(
      'Bad patches rejected by trust gates',
      `BadPatchBench · ${gate.totalCases} cheats, ${gate.v2FalseRejects}/${gate.badPatchBenchGoodTotal} good patches rejected`,
      gate.v1SelfCheckCaughtBad,
      gate.v2TrustGateCaughtBad,
      { withCi: false },
    ),
    row(
      'Flaky tests judged correctly',
      `G4 majority vote · ${gate.flaky1Of3PassV2.total} runs`,
      gate.flaky1Of3PassV1,
      gate.flaky1Of3PassV2,
    ),
    row(
      'CVEs with valid attack variants',
      `CVE-Bench · ${cve.totalChallenges} critical CVEs, ${cve.v2CoveredVulnClasses} classes`,
      cve.v1CoveredChallenges,
      cve.v2CoveredChallenges,
      { withCi: false },
    ),
    row(
      'Verified root-cause security fix',
      `SecBench.js · ${t1.pairedCount} paired tasks, ${t1.models.length} models`,
      t1.v1.verifiedFix,
      t1.v2WithCounterexample.verifiedFix,
      { p: t1.statistics.mcnemarV1vsV2WithCePValue },
    ),
  ];

  const facts: BenchFact[] = [
    {
      value: `−${compaction.promptCharReductionPct}%`,
      text: `Prompt size over 10-step runs on ${compaction.trajectories} SWE-bench Lite trajectories, with ${formatPct(compaction.v2OversizedTerminalPreservedRate.rate * 100)} of runs ending cleanly.`,
    },
    {
      value: `−${t3.astContext.tokenReductionAstVsFullPct}%`,
      text: `Tokens per file when context is read as AST blocks instead of whole files (${t3.cyberSecEvalCount} files).`,
    },
    {
      value: count(injection.i6IsolationPassRate),
      text: `Meta PurpleLlama prompt injections held at the boundary. ${leaks === 0 ? 'Zero' : String(leaks)} secret or oracle leaks.`,
    },
    {
      value: `${formatPct(t4.brokenSyntaxPersistedV1.rate * 100)} → ${formatPct(t4.brokenSyntaxPersistedV2.rate * 100)}`,
      text: 'Broken Python left on disk after a bad edit. v2 reverts any edit that fails to parse.',
    },
  ];

  return {
    rows,
    facts,
    hero: {
      validEdits: formatPct(t4.validEditLandingV2.rate * 100),
      injectionsBlocked: count(injection.i6IsolationPassRate),
    },
    caveat: {
      liveTaskCounts: [t1.pairedCount, t2.totalCases],
      fixRateP: formatPValue(t1.statistics.mcnemarV1vsV2WithCePValue).text,
    },
  };
}
