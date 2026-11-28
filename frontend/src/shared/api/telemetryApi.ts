import { z } from 'zod';
import { httpClient } from '@/shared/auth/authClient';
import { API_ENDPOINTS } from '@/shared/config/endpoints';

export const telemetryWindowSchema = z.enum(['15m', '1h', '24h', '7d', '30d']);
export type TelemetryWindow = z.infer<typeof telemetryWindowSchema>;

export const telemetryDashboardResponseSchema = z.object({
  generatedAt: z.string(),
  window: telemetryWindowSchema,
  windowSeconds: z.number().int().nonnegative(),
  bucketSeconds: z.number().int().positive(),
  selectedTargetId: z.string().nullable(),
  targets: z.array(
    z.object({
      id: z.string(),
      targetId: z.string(),
      displayName: z.string(),
      auditSchedule: z.string(),
    }),
  ),
  subsystems: z.object({
    gateway: z.object({
      servingTargetsCount: z.number().int().nonnegative(),
      activeBlockRulesCount: z.number().int().nonnegative(),
      canaryActiveCount: z.number().int().nonnegative(),
      currentRps: z.number().nonnegative(),
    }),
    watchdog: z.object({
      enabled: z.boolean(),
      trackedAdvisoriesCount: z.number().int().nonnegative(),
    }),
    anomalyDetector: z.object({
      enabled: z.boolean(),
      openClustersCount: z.number().int().nonnegative(),
    }),
    sandbox: z.object({
      maxConcurrent: z.number().int().positive(),
      runsInWindow: z.number().int().nonnegative(),
      totalDurationMsInWindow: z.number().int().nonnegative(),
    }),
  }),
  alerts: z.object({
    pendingApprovalsCount: z.number().int().nonnegative(),
    pendingContainmentCount: z.number().int().nonnegative(),
    expiringContainmentCount: z.number().int().nonnegative(),
    escalatedIncidentsCount: z.number().int().nonnegative(),
    activeRolloutsCount: z.number().int().nonnegative(),
  }),
  kpis: z.object({
    m1Exposure: z.object({
      measuredIncidents: z.number().int().nonnegative(),
      openIncidentsCount: z.number().int().nonnegative(),
      medianToContainmentMs: z.number().nonnegative().nullable(),
      medianToVerifiedFixMs: z.number().nonnegative().nullable(),
      medianToProtectedMs: z.number().nonnegative().nullable(),
      industryBenchmarkDays: z.number().int().positive(),
    }),
    m2m3Shield: z.object({
      totalRequests: z.number().int().nonnegative(),
      blockedRequests: z.number().int().nonnegative(),
      attackerRequests: z.number().int().nonnegative(),
      attackerBlocked: z.number().int().nonnegative(),
      attackerSucceeded: z.number().int().nonnegative(),
      attackBlockRatePct: z.number().min(0).max(100).nullable(),
      attackerPassRatePct: z.number().min(0).max(100).nullable(),
      legitRequests: z.number().int().nonnegative(),
      legitBlocked: z.number().int().nonnegative(),
      falsePositiveRatePct: z.number().min(0).max(100).nullable(),
      activeContainmentCount: z.number().int().nonnegative(),
    }),
    m4m5Trust: z.object({
      totalTrustEvaluations: z.number().int().nonnegative(),
      verifiedCount: z.number().int().nonnegative(),
      rejectedCount: z.number().int().nonnegative(),
      passRatePct: z.number().min(0).max(100).nullable(),
      round1FindingsCount: z.number().int().nonnegative(),
      round1BypassedCount: z.number().int().nonnegative(),
      round1BypassRatePct: z.number().min(0).max(100).nullable(),
      gateRejectionsByGate: z.object({
        G1: z.number().int().nonnegative(),
        G2: z.number().int().nonnegative(),
        G3: z.number().int().nonnegative(),
        G4: z.number().int().nonnegative(),
        G5: z.number().int().nonnegative(),
        G6: z.number().int().nonnegative(),
        G7: z.number().int().nonnegative(),
      }),
      latestBench: z
        .object({
          targetId: z.string(),
          badCaught: z.number().int().nonnegative(),
          badTotal: z.number().int().nonnegative(),
          falseRejects: z.number().int().nonnegative(),
          goodTotal: z.number().int().nonnegative(),
          baselineBadCaught: z.number().int().nonnegative(),
          completedAt: z.string(),
        })
        .nullable(),
    }),
    m6Rollout: z.object({
      totalRollouts: z.number().int().nonnegative(),
      passedCount: z.number().int().nonnegative(),
      rolledBackCount: z.number().int().nonnegative(),
      activeCount: z.number().int().nonnegative(),
      medianRollbackLatencyMs: z.number().nonnegative().nullable(),
    }),
    m7m8Operations: z.object({
      inputTokens: z.number().int().nonnegative(),
      outputTokens: z.number().int().nonnegative(),
      estimatedUsd: z.number().nonnegative(),
      sandboxRuns: z.number().int().nonnegative(),
      sandboxMs: z.number().int().nonnegative(),
      avgUsdPerIncident: z.number().nonnegative().nullable(),
      deterministicZeroTokenFixes: z.number().int().nonnegative(),
      totalVerifiedFixes: z.number().int().nonnegative(),
      iamDeniedCount: z.number().int().nonnegative(),
      iamUnauthorizedSuccessCount: z.literal(0),
    }),
  }),
  kpiSeries: z
    .object({
      m1ContainmentMs: z.array(z.number().nonnegative()),
      m4TrustPassRatePct: z.array(z.number().min(0).max(100)),
      m7SpendUsd: z.array(z.number().nonnegative()),
    })
    .default({ m1ContainmentMs: [], m4TrustPassRatePct: [], m7SpendUsd: [] }),
  trafficSeries: z.object({
    buckets: z.array(
      z.object({
        bucketStart: z.string(),
        bucketEnd: z.string(),
        totalRequests: z.number().int().nonnegative(),
        legitRequests: z.number().int().nonnegative(),
        legitBlocked: z.number().int().nonnegative(),
        attackerBlocked: z.number().int().nonnegative(),
        attackerPassed: z.number().int().nonnegative(),
        error5xxCount: z.number().int().nonnegative(),
        p95LatencyMs: z.number().nonnegative().nullable(),
      }),
    ),
    markers: z.array(
      z.object({
        id: z.string(),
        occurredAt: z.string(),
        kind: z.enum([
          'containment_activated',
          'canary_started',
          'canary_rolled_back',
          'canary_passed',
        ]),
        label: z.string(),
        incidentId: z.string(),
        targetId: z.string(),
      }),
    ),
  }),
  pipelineFunnel: z.object({
    bySource: z.object({
      cve: z.number().int().nonnegative(),
      audit: z.number().int().nonnegative(),
      runtime: z.number().int().nonnegative(),
    }),
    stages: z.object({
      totalIntake: z.number().int().nonnegative(),
      filteredNoise: z.number().int().nonnegative(),
      activeInvestigation: z.number().int().nonnegative(),
      containedOrCanary: z.number().int().nonnegative(),
      awaitingHumanOrPrOpen: z.number().int().nonnegative(),
      resolved: z.number().int().nonnegative(),
      escalatedOrFailed: z.number().int().nonnegative(),
    }),
  }),
  activeDefenses: z.object({
    containmentShields: z.array(
      z.object({
        id: z.string(),
        incidentId: z.string(),
        targetId: z.string(),
        status: z.enum(['pending_approval', 'active']),
        activatedAt: z.string().nullable(),
        expiresAt: z.string(),
        ruleSummary: z.string(),
      }),
    ),
    recentRollouts: z.array(
      z.object({
        id: z.string(),
        incidentId: z.string(),
        findingId: z.string(),
        targetId: z.string(),
        status: z.string(),
        currentWeightPct: z.number().nullable(),
        rollbackReason: z.string().nullable(),
        rollbackLatencyMs: z.number().nullable(),
        startedAt: z.string(),
        endedAt: z.string().nullable(),
      }),
    ),
    openAnomalyClusters: z.array(
      z.object({
        id: z.string(),
        targetId: z.string(),
        kind: z.string(),
        path: z.string(),
        eventCount: z.number().int().nonnegative(),
        triageLabel: z.string().nullable(),
        incidentId: z.string().nullable(),
        lastSeenAt: z.string(),
        evidence: z.record(z.string(), z.unknown()).optional(),
      }),
    ),
    pendingApprovals: z
      .array(
        z.object({
          id: z.string(),
          incidentId: z.string().nullable(),
          findingId: z.string().nullable(),
          targetId: z.string().nullable(),
          githubRepo: z.string().nullable(),
          branchName: z.string().nullable(),
          expiresAt: z.string(),
          createdAt: z.string(),
        }),
      )
      .default([]),
  }),
  workforceTelemetry: z.array(
    z.object({
      workerId: z.string(),
      slug: z.string(),
      displayName: z.string(),
      roleTitle: z.string(),
      department: z.string(),
      lifecycleState: z.string(),
      tier: z.enum(['fast', 'strong', 'deterministic']),
      activeIncidentId: z.string().nullable(),
      activeIncidentTitle: z.string().nullable(),
      inputTokens: z.number().int().nonnegative(),
      outputTokens: z.number().int().nonnegative(),
      estimatedUsd: z.number().nonnegative(),
      sandboxRuns: z.number().int().nonnegative(),
      sandboxMs: z.number().int().nonnegative(),
    }),
  ),
  liveFeed: z.array(
    z.object({
      id: z.string(),
      occurredAt: z.string(),
      category: z.enum(['adversarial', 'gateway_canary', 'iam_governance', 'pipeline']),
      tone: z.enum(['neutral', 'success', 'warning', 'danger']),
      actorLabel: z.string(),
      headline: z.string(),
      detail: z.string().nullable(),
      incidentId: z.string().nullable(),
      targetId: z.string().nullable(),
    }),
  ),
  recentOperations: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      targetId: z.string(),
      source: z.enum(['cve', 'audit', 'runtime']),
      severity: z.string().nullable(),
      status: z.string(),
      progressPct: z.number().int().min(0).max(100),
      workerSlugs: z.array(z.string()),
      openedAt: z.string(),
      updatedAt: z.string(),
    }),
  ),
});

export type TelemetryDashboardResponse = z.infer<typeof telemetryDashboardResponseSchema>;
export type TelemetryTrafficBucket = TelemetryDashboardResponse['trafficSeries']['buckets'][number];
export type TelemetryTrafficMarker = TelemetryDashboardResponse['trafficSeries']['markers'][number];
export type TelemetryWorkforceItem = TelemetryDashboardResponse['workforceTelemetry'][number];
export type TelemetryLiveFeedItem = TelemetryDashboardResponse['liveFeed'][number];
export type TelemetryRecentOperation = TelemetryDashboardResponse['recentOperations'][number];
export type TelemetryContainmentShield = TelemetryDashboardResponse['activeDefenses']['containmentShields'][number];
export type TelemetryRolloutItem = TelemetryDashboardResponse['activeDefenses']['recentRollouts'][number];
export type TelemetryAnomalyCluster = TelemetryDashboardResponse['activeDefenses']['openAnomalyClusters'][number];
export type TelemetryPendingApproval = TelemetryDashboardResponse['activeDefenses']['pendingApprovals'][number];
export type TelemetryKpiSeries = TelemetryDashboardResponse['kpiSeries'];

export interface GetTelemetryDashboardParams {
  window?: TelemetryWindow;
  targetId?: string;
}

export const telemetryApi = {
  async getDashboard(
    params: GetTelemetryDashboardParams = {},
    options?: { signal?: AbortSignal },
  ): Promise<TelemetryDashboardResponse> {
    const qs = new URLSearchParams();
    if (params.window) {
      qs.set('window', params.window);
    }
    if (params.targetId?.trim()) {
      qs.set('targetId', params.targetId.trim());
    }
    const query = qs.toString();
    const path = `${API_ENDPOINTS.security.telemetryDashboard}${query ? `?${query}` : ''}`;
    const raw = await httpClient.get<unknown>(path, { signal: options?.signal });
    return telemetryDashboardResponseSchema.parse(raw);
  },
};
