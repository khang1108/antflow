import type { TelemetryDashboardResponse } from '@/shared/api/telemetryApi';

export function makeSampleKpis(): TelemetryDashboardResponse['kpis'] {
  return {
    m1Exposure: {
      measuredIncidents: 3,
      openIncidentsCount: 2,
      medianToContainmentMs: 12_000,
      medianToVerifiedFixMs: 95_000,
      medianToProtectedMs: null,
      industryBenchmarkDays: 43,
    },
    m2m3Shield: {
      totalRequests: 1200,
      blockedRequests: 120,
      attackerRequests: 120,
      attackerBlocked: 118,
      attackerSucceeded: 2,
      attackBlockRatePct: 98.3,
      attackerPassRatePct: 1.7,
      legitRequests: 1080,
      legitBlocked: 0,
      falsePositiveRatePct: 0,
      activeContainmentCount: 1,
    },
    m4m5Trust: {
      totalTrustEvaluations: 5,
      verifiedCount: 4,
      rejectedCount: 1,
      passRatePct: 80,
      round1FindingsCount: 4,
      round1BypassedCount: 1,
      round1BypassRatePct: 25,
      checkRejections: { tests: 0, judge_fixed: 1, integrity: 0 },
    },
    m6Rollout: {
      totalRollouts: 2,
      passedCount: 1,
      rolledBackCount: 1,
      activeCount: 0,
      medianRollbackLatencyMs: 650,
    },
    m7m8Operations: {
      inputTokens: 45_000,
      outputTokens: 12_500,
      estimatedUsd: 0.42,
      sandboxRuns: 7,
      sandboxMs: 18_400,
      avgUsdPerIncident: 0.14,
      deterministicZeroTokenFixes: 2,
      totalVerifiedFixes: 4,
      iamDeniedCount: 3,
      iamUnauthorizedSuccessCount: 0,
    },
  };
}
