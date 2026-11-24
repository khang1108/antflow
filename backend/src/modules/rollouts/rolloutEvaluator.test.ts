import { describe, expect, it } from 'vitest';
import { DEFAULT_CANARY_CONFIG, type VariantMetrics } from '../security-engine/contracts/incident';
import { evaluateStep, type EvaluateStepInput } from './rolloutEvaluator';

const metrics = (over: Partial<VariantMetrics> = {}): VariantMetrics => ({
  requests: 500, err5xxPct: 0.5, p95Ms: 10, businessSuccessPct: 99, businessRequests: 100, ...over,
});

const base = (over: Partial<EvaluateStepInput> = {}): EvaluateStepInput => ({
  stable: metrics(),
  candidate: metrics(),
  hardSignals: { healthOk: true, invariantsPassed: true, exploitReplayBlocked: true },
  thresholds: DEFAULT_CANARY_CONFIG.thresholds,
  minRequests: 200,
  elapsedS: 31,
  holdS: 30,
  maxStepS: 120,
  ...over,
});

const isRollback = (d: ReturnType<typeof evaluateStep>) => typeof d === 'object' && 'rollback' in d;

describe('P-2 evaluateStep', () => {
  it('hard signals roll back immediately even without enough requests', () => {
    const few = { candidate: metrics({ requests: 3 }), elapsedS: 1 };
    expect(isRollback(evaluateStep(base({ ...few, hardSignals: { healthOk: false, invariantsPassed: null, exploitReplayBlocked: null } })))).toBe(true);
    expect(isRollback(evaluateStep(base({ ...few, hardSignals: { healthOk: true, invariantsPassed: false, exploitReplayBlocked: null } })))).toBe(true);
    expect(isRollback(evaluateStep(base({ ...few, hardSignals: { healthOk: true, invariantsPassed: null, exploitReplayBlocked: false } })))).toBe(true);
  });

  it('5xx 0.5% -> 1.6% rolls back', () => {
    expect(isRollback(evaluateStep(base({ stable: metrics({ err5xxPct: 0.5 }), candidate: metrics({ err5xxPct: 1.6 }) })))).toBe(true);
  });

  it('p95 10ms -> 16ms is not a violation', () => {
    expect(evaluateStep(base({ stable: metrics({ p95Ms: 10 }), candidate: metrics({ p95Ms: 16 }) }))).toBe('advance');
  });

  it('p95 120ms -> 190ms rolls back', () => {
    expect(isRollback(evaluateStep(base({ stable: metrics({ p95Ms: 120 }), candidate: metrics({ p95Ms: 190 }) })))).toBe(true);
  });

  it('business success drop of 2.5 points rolls back', () => {
    expect(isRollback(evaluateStep(base({ stable: metrics({ businessSuccessPct: 99 }), candidate: metrics({ businessSuccessPct: 96.5 }) })))).toBe(true);
  });

  it('not enough requests before the ceiling waits', () => {
    expect(evaluateStep(base({ candidate: metrics({ requests: 150 }), elapsedS: 60 }))).toBe('wait');
  });

  it('not enough requests at the ceiling rolls back', () => {
    expect(isRollback(evaluateStep(base({ candidate: metrics({ requests: 150 }), elapsedS: 120 })))).toBe(true);
  });

  it('enough requests, within thresholds, after holdSeconds advances (and waits before)', () => {
    expect(evaluateStep(base({ elapsedS: 30 }))).toBe('advance');
    expect(evaluateStep(base({ elapsedS: 29 }))).toBe('wait');
  });
});
