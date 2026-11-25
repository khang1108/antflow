import type { CanaryThresholds, VariantMetrics } from '../security-engine/contracts/incident';

/**
 * Signals that roll back immediately, before enough requests are collected. `null` means the
 * signal has not been measured yet in this step (never treated as a pass or a failure).
 */
export interface HardSignals {
  healthOk: boolean;
  invariantsPassed: boolean | null;
  /** True when replaying the exploit (and public variants) against the candidate is blocked. */
  exploitReplayBlocked: boolean | null;
}

export interface EvaluateStepInput {
  stable: VariantMetrics;
  candidate: VariantMetrics;
  hardSignals: HardSignals;
  thresholds: CanaryThresholds;
  minRequests: number;
  elapsedS: number;
  holdS: number;
  maxStepS: number;
}

export type StepDecision = 'wait' | 'advance' | { rollback: string };

/** Statistical violations only; empty when the candidate is within every threshold. */
export function statisticalViolation(stable: VariantMetrics, candidate: VariantMetrics, t: CanaryThresholds): string | null {
  const err5xxDelta = candidate.err5xxPct - stable.err5xxPct;
  if (err5xxDelta > t.max5xxDeltaPct) {
    return `5xx rate ${candidate.err5xxPct.toFixed(2)}% vs stable ${stable.err5xxPct.toFixed(2)}% (delta ${err5xxDelta.toFixed(2)} > ${t.max5xxDeltaPct} points)`;
  }
  // p95 violates only when BOTH relative and absolute bounds are exceeded (spec §3.8), so that a
  // 10ms -> 16ms jitter on a fast route is not a regression.
  const p95Delta = candidate.p95Ms - stable.p95Ms;
  if (candidate.p95Ms > stable.p95Ms * t.maxP95Ratio && p95Delta >= t.minP95DeltaMs) {
    return `p95 ${Math.round(candidate.p95Ms)}ms vs stable ${Math.round(stable.p95Ms)}ms (> ${t.maxP95Ratio}x and +${Math.round(p95Delta)}ms)`;
  }
  const businessDrop = stable.businessSuccessPct - candidate.businessSuccessPct;
  if (businessDrop > t.maxBusinessSuccessDropPct) {
    return `business success ${candidate.businessSuccessPct.toFixed(2)}% vs stable ${stable.businessSuccessPct.toFixed(2)}% (drop ${businessDrop.toFixed(2)} > ${t.maxBusinessSuccessDropPct} points)`;
  }
  return null;
}

/** Hard-signal violation, or null. */
export function hardSignalViolation(h: HardSignals): string | null {
  if (!h.healthOk) return 'candidate health check failed';
  if (h.invariantsPassed === false) return 'invariant probe failed on candidate';
  if (h.exploitReplayBlocked === false) return 'exploit replay succeeded against candidate';
  return null;
}

/**
 * One canary step decision (spec §3.8). Pure: the controller calls it every tick.
 * Order: hard signals -> sample size / step ceiling -> statistical thresholds -> hold time.
 */
export function evaluateStep(input: EvaluateStepInput): StepDecision {
  const hard = hardSignalViolation(input.hardSignals);
  if (hard) return { rollback: hard };

  if (input.candidate.requests < input.minRequests) {
    if (input.elapsedS >= input.maxStepS) {
      return { rollback: `insufficient traffic: ${input.candidate.requests}/${input.minRequests} candidate requests after ${Math.round(input.elapsedS)}s step ceiling` };
    }
    return 'wait';
  }

  const stat = statisticalViolation(input.stable, input.candidate, input.thresholds);
  if (stat) return { rollback: stat };

  return input.elapsedS >= input.holdS ? 'advance' : 'wait';
}
