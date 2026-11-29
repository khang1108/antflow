import type { BenchmarkReport } from '../model/benchmarkReport';

// UI fixture only. These invented sample counts are NEVER evaluation evidence or product KPIs.
export const DEMO_BENCHMARK_REPORT: BenchmarkReport = {
  id: 'demo-report-not-evaluation', mode: 'demo', suiteId: 'synthetic-ui-protocol', answerKeyHash: null,
  commit: null, model: null, budget: null, split: 'unknown', runs: null, providers: [], providerConditions: null,
  costUsd: null, durationMs: null, limitation: 'Synthetic UI example only; no benchmark, provider call or target test was executed. Not official evidence.',
  discovery: [{ target: 'Synthetic UI target (not evaluated)', tier: 'T1', recall: { numerator: 1, denominator: 2 }, precision: { numerator: 0, denominator: null } }],
  advisory: { confusion: [{ actual: 'not_present', predicted: 'not_present', count: 0 }, { actual: 'exploitable', predicted: 'reachable_not_triggerable', count: 1 }], missedExploitable: { numerator: 1, denominator: 2 } },
  oracle: [{ variant: 'v1', falseConfirmation: { numerator: 1, denominator: 2 } }, { variant: 'v2', falseConfirmation: { numerator: 0, denominator: 2 } }],
  fix: { verified: { numerator: 1, denominator: 2 }, heldoutBypass: { numerator: 0, denominator: null }, functionalPreservation: { numerator: 1, denominator: 2 } },
  feedback: { beforeFp: { numerator: 1, denominator: 2 }, afterFp: { numerator: 0, denominator: 2 }, recallPreserved: 'unknown', comparable: false, conditions: 'Synthetic UI-only incomparable example. No evaluation occurred.' },
};
