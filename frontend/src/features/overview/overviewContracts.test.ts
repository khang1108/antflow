import {
  telemetryDashboardResponseSchema
} from '@/shared/api/telemetryApi';
import { describe, expect, it } from 'vitest';

import { makeSampleDashboard } from './testing/sampleDashboard';

describe('Telemetry Dashboard Wire Contract & Formatters', () => {
  it('validates recentOperations contracts including edge constraints', () => {
    const parsed = telemetryDashboardResponseSchema.parse(makeSampleDashboard());
    expect(parsed.recentOperations).toHaveLength(1);
    expect(parsed.recentOperations[0]?.teams).toEqual(['red', 'blue']);

    const badProgress = makeSampleDashboard({
      recentOperations: [
        {
          id: 'inc-bad',
          title: 'Invalid progress',
          targetId: 'finledger-pay',
          source: 'cve',
          severity: 'critical',
          status: 'escalated',
          progressPct: 120,
          teams: [],
          openedAt: '2026-11-25T10:00:00.000Z',
          updatedAt: '2026-11-25T10:00:00.000Z',
        },
      ],
    });
    expect(() => telemetryDashboardResponseSchema.parse(badProgress)).toThrow();
  });

  it('parses activeDefenses.pendingApprovals and kpiSeries with defaults and range validation', () => {
    const sample = makeSampleDashboard();
    const parsed = telemetryDashboardResponseSchema.parse(sample);
    expect(parsed.activeDefenses.pendingApprovals).toHaveLength(1);
    expect(parsed.activeDefenses.pendingApprovals[0]?.githubRepo).toBe('example/finledger-pay');
    expect(parsed.kpiSeries).toEqual({
      m1ContainmentMs: [18_000, 12_000, 9_500],
      m4TrustPassRatePct: [66.7, 100],
      m7SpendUsd: [0, 0.12, 0.3],
    });

    // Resilient defaults when older wire payload omits pendingApprovals & kpiSeries
    const { kpiSeries: _omitSeries, activeDefenses, ...rest } = sample;
    void _omitSeries;
    const { pendingApprovals: _omitApprovals, ...legacyDefenses } = activeDefenses;
    void _omitApprovals;
    const legacyParsed = telemetryDashboardResponseSchema.parse({
      ...rest,
      activeDefenses: legacyDefenses,
    });
    expect(legacyParsed.activeDefenses.pendingApprovals).toEqual([]);
    expect(legacyParsed.kpiSeries).toEqual({
      m1ContainmentMs: [],
      m4TrustPassRatePct: [],
      m7SpendUsd: [],
    });

    // Reject invalid ranges in kpiSeries
    expect(() =>
      telemetryDashboardResponseSchema.parse({
        ...sample,
        kpiSeries: { ...sample.kpiSeries, m1ContainmentMs: [-5] },
      }),
    ).toThrow();
    expect(() =>
      telemetryDashboardResponseSchema.parse({
        ...sample,
        kpiSeries: { ...sample.kpiSeries, m4TrustPassRatePct: [101] },
      }),
    ).toThrow();
    expect(() =>
      telemetryDashboardResponseSchema.parse({
        ...sample,
        kpiSeries: { ...sample.kpiSeries, m7SpendUsd: [-0.01] },
      }),
    ).toThrow();
  });

});
