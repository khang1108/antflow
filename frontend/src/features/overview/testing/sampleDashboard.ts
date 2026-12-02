import type { TelemetryDashboardResponse } from '@/shared/api/telemetryApi';
import { makeSampleKpis } from './sampleKpis';

export function makeSampleDashboard(
  overrides: Partial<TelemetryDashboardResponse> = {},
): TelemetryDashboardResponse {
  return {
    generatedAt: '2026-11-25T15:00:00.000Z',
    window: '24h',
    windowSeconds: 86_400,
    bucketSeconds: 3_600,
    selectedTargetId: null,
    targets: [
      {
        id: 't-1',
        targetId: 'finledger-pay',
        displayName: 'FinLedger Pay',
        auditSchedule: 'weekly',
      },
    ],
    subsystems: {
      gateway: {
        servingTargetsCount: 2,
        activeBlockRulesCount: 1,
        canaryActiveCount: 1,
        currentRps: 14.5,
      },
      watchdog: {
        enabled: true,
        trackedAdvisoriesCount: 12,
      },
      anomalyDetector: {
        enabled: true,
        openClustersCount: 1,
      },
      sandbox: {
        maxConcurrent: 2,
        runsInWindow: 7,
        totalDurationMsInWindow: 18_400,
      },
    },
    alerts: {
      pendingApprovalsCount: 1,
      pendingContainmentCount: 1,
      expiringContainmentCount: 0,
      escalatedIncidentsCount: 0,
      activeRolloutsCount: 1,
    },
    kpis: makeSampleKpis(),
    kpiSeries: {
      m1ContainmentMs: [18_000, 12_000, 9_500],
      m4TrustPassRatePct: [66.7, 100],
      m7SpendUsd: [0, 0.12, 0.3],
    },
    trafficSeries: {
      buckets: [
        {
          bucketStart: '2026-11-25T14:00:00.000Z',
          bucketEnd: '2026-11-25T15:00:00.000Z',
          totalRequests: 500,
          legitRequests: 450,
          legitBlocked: 0,
          attackerBlocked: 49,
          attackerPassed: 1,
          error5xxCount: 0,
          p95LatencyMs: 24.5,
        },
      ],
      markers: [
        {
          id: 'm-1',
          occurredAt: '2026-11-25T14:30:00.000Z',
          kind: 'containment_activated',
          label: 'Containment armed',
          incidentId: 'inc-1',
          targetId: 'finledger-pay',
        },
      ],
    },
    pipelineFunnel: {
      bySource: { cve: 4, audit: 5, runtime: 1 },
      stages: {
        totalIntake: 10,
        filteredNoise: 3,
        activeInvestigation: 2,
        containedOrCanary: 2,
        awaitingHumanOrPrOpen: 1,
        resolved: 2,
        inconclusive: 0,
        escalatedOrFailed: 0,
      },
    },
    activeDefenses: {
      containmentShields: [
        {
          id: 'ca-1',
          incidentId: 'inc-1',
          targetId: 'finledger-pay',
          status: 'active',
          activatedAt: '2026-11-25T14:30:00.000Z',
          expiresAt: '2026-11-26T14:30:00.000Z',
          ruleSummary: 'Block prototype pollution key __proto__ on POST /api/split',
        },
      ],
      recentRollouts: [],
      openAnomalyClusters: [],
      pendingApprovals: [
        {
          id: 'apr-1',
          incidentId: 'inc-1',
          findingId: 'fnd-1',
          targetId: 'finledger-pay',
          githubRepo: 'example/finledger-pay',
          branchName: 'antflow/fix-inc1-fnd1',
          expiresAt: '2026-11-26T14:30:00.000Z',
          createdAt: '2026-11-25T14:30:00.000Z',
        },
      ],
    },
    teamTelemetry: [
      {
        team: 'red',
        label: 'Red Team',
        openRuns: 1,
        activeIncidentId: 'inc-1',
        activeIncidentTitle: 'Prototype pollution in split service',
        inputTokens: 20_000,
        outputTokens: 5_000,
        estimatedUsd: 0.25,
        sandboxRuns: 4,
        sandboxMs: 10_000,
      },
    ],
    liveFeed: [
      {
        id: 'lf-1',
        occurredAt: '2026-11-25T14:55:00.000Z',
        category: 'adversarial',
        tone: 'success',
        actorLabel: 'Trust Gate',
        headline: 'Verified patch held against 4 held-out bypass variants',
        detail: 'G1–G7 passed',
        incidentId: 'inc-1',
        targetId: 'finledger-pay',
      },
    ],
    recentOperations: [
      {
        id: 'inc-1',
        title: 'Prototype pollution in split service',
        targetId: 'finledger-pay',
        source: 'audit',
        severity: 'high',
        status: 'contained_remediating',
        progressPct: 68,
        teams: ['red', 'blue'],
        openedAt: '2026-11-24T10:00:00.000Z',
        updatedAt: '2026-11-25T14:55:00.000Z',
      },
    ],
    ...overrides,
  };
}
