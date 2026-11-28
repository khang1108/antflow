import { describe, expect, it } from 'vitest';
import {
  impactCheckSpecSchema,
  responseProbeSchema,
  variantRequestSchema,
} from './index';

describe('Contract Zod schemas', () => {
  it('validates responseProbeSchema and impactCheckSpecSchema synced with backend v7.0', () => {
    expect(
      responseProbeSchema.safeParse({
        requestIndex: 0,
        status: 200,
        minMatches: 2,
      }).success,
    ).toBe(true);

    // Rejects responseProbe when jsonPath and header are both set
    expect(
      responseProbeSchema.safeParse({
        requestIndex: 0,
        jsonPath: '$.ok',
        header: 'location',
        op: 'eq',
        value: true,
      }).success,
    ).toBe(false);

    // Accepts impactCheckSpec with responseProbes and empty GET probes
    expect(
      impactCheckSpecSchema.safeParse({
        probes: [],
        responseProbes: [{ requestIndex: 0, status: 200, minMatches: 2 }],
        combinator: 'all',
      }).success,
    ).toBe(true);

    // Rejects impactCheckSpec when both probes and responseProbes are empty
    expect(
      impactCheckSpecSchema.safeParse({
        probes: [],
      }).success,
    ).toBe(false);
  });

  it('validates variantRequestSchema concurrency, extract, and parallelGroup fields', () => {
    expect(
      variantRequestSchema.safeParse({
        method: 'POST',
        path: '/transfers',
        concurrency: 4,
        parallelGroup: 'race-batch-1',
        extract: {
          txId: { from: 'body', path: '$.transactionId' },
        },
      }).success,
    ).toBe(true);

    expect(
      variantRequestSchema.safeParse({
        method: 'POST',
        path: '/transfers',
        concurrency: 99,
      }).success,
    ).toBe(false);
  });
});
