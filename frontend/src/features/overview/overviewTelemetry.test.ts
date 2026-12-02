import {
  telemetryApi,
  telemetryDashboardResponseSchema,
  telemetryWindowSchema
} from '@/shared/api/telemetryApi';
import { httpClient } from '@/shared/auth/authClient';
import { describe, expect, it, vi } from 'vitest';

import { makeSampleDashboard } from './testing/sampleDashboard';

describe('Telemetry Dashboard Wire Contract & Formatters', () => {
  it('validates telemetry windows and full dashboard payload including nullable honest states', () => {
    expect(telemetryWindowSchema.parse('15m')).toBe('15m');
    expect(telemetryWindowSchema.parse('30d')).toBe('30d');
    expect(() => telemetryWindowSchema.parse('1y')).toThrow();

    const parsed = telemetryDashboardResponseSchema.parse(makeSampleDashboard());
    expect(parsed.kpis.m1Exposure.medianToProtectedMs).toBeNull();
    expect(parsed.kpis.m7m8Operations.iamUnauthorizedSuccessCount).toBe(0);

    const nullKpisSample = makeSampleDashboard({
      kpis: {
        m1Exposure: {
          measuredIncidents: 0,
          openIncidentsCount: 0,
          medianToContainmentMs: null,
          medianToVerifiedFixMs: null,
          medianToProtectedMs: null,
          industryBenchmarkDays: 43,
        },
        m2m3Shield: {
          totalRequests: 0,
          blockedRequests: 0,
          attackerRequests: 0,
          attackerBlocked: 0,
          attackerSucceeded: 0,
          attackBlockRatePct: null,
          attackerPassRatePct: null,
          legitRequests: 0,
          legitBlocked: 0,
          falsePositiveRatePct: null,
          activeContainmentCount: 0,
        },
        m4m5Trust: {
          totalTrustEvaluations: 0,
          verifiedCount: 0,
          rejectedCount: 0,
          passRatePct: null,
          round1FindingsCount: 0,
          round1BypassedCount: 0,
          round1BypassRatePct: null,
          checkRejections: { tests: 0, judge_fixed: 0, integrity: 0 },
        },
        m6Rollout: {
          totalRollouts: 0,
          passedCount: 0,
          rolledBackCount: 0,
          activeCount: 0,
          medianRollbackLatencyMs: null,
        },
        m7m8Operations: {
          inputTokens: 0,
          outputTokens: 0,
          estimatedUsd: 0,
          sandboxRuns: 0,
          sandboxMs: 0,
          avgUsdPerIncident: null,
          deterministicZeroTokenFixes: 0,
          totalVerifiedFixes: 0,
          iamDeniedCount: 0,
          iamUnauthorizedSuccessCount: 0,
        },
      },
    });
    expect(telemetryDashboardResponseSchema.parse(nullKpisSample).kpis.m4m5Trust.passRatePct).toBeNull();
  });

  it('rejects non-zero iamUnauthorizedSuccessCount or out-of-range percentages', () => {
    const bad = makeSampleDashboard();
    const invalidIam = {
      ...bad,
      kpis: {
        ...bad.kpis,
        m7m8Operations: {
          ...bad.kpis.m7m8Operations,
          iamUnauthorizedSuccessCount: 1,
        },
      },
    };
    expect(() => telemetryDashboardResponseSchema.parse(invalidIam)).toThrow();

    const invalidPct = {
      ...bad,
      kpis: {
        ...bad.kpis,
        m2m3Shield: {
          ...bad.kpis.m2m3Shield,
          attackBlockRatePct: 105,
        },
      },
    };
    expect(() => telemetryDashboardResponseSchema.parse(invalidPct)).toThrow();
  });

  it('calls the locked telemetry endpoint with query parameters via httpClient.get', async () => {
    const sample = makeSampleDashboard({ selectedTargetId: 'finledger-pay', window: '1h' });
    const spy = vi.spyOn(httpClient, 'get').mockResolvedValueOnce(sample);

    const res = await telemetryApi.getDashboard({ window: '1h', targetId: 'finledger-pay' });
    expect(spy).toHaveBeenCalledWith(
      '/security/telemetry/dashboard?window=1h&targetId=finledger-pay',
      { signal: undefined },
    );
    expect(res.selectedTargetId).toBe('finledger-pay');
    spy.mockRestore();
  });

});
