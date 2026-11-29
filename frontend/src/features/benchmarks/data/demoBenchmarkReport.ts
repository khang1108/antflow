import type { BenchmarkReport } from '../model/benchmarkReport';

// UI fixture only. These invented sample counts are NEVER evaluation evidence or product KPIs.
export const DEMO_BENCHMARK_REPORT: BenchmarkReport = {
  id: 'demo-report-not-evaluation', mode: 'demo', suiteId: 'synthetic-ui-protocol', answerKeyHash: null,
  commit: null, model: null, budget: null, split: 'unknown', runs: null, providers: [], providerConditions: null,
  costUsd: null, durationMs: null, limitation: 'Synthetic UI example only; no benchmark, provider call or target test was executed. Not official evidence.',
  discovery: [], advisory: null, oracle: [], fix: null, feedback: null,
};
