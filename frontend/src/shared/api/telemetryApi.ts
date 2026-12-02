import { z } from 'zod';
import { kpisSchema } from './telemetry/kpiSchema';
import { httpClient } from '@/shared/auth/authClient';
import { API_ENDPOINTS } from '@/shared/config/endpoints';
import { activeDefensesSchema } from './telemetry/defensesSchema';

export const agentTeamSchema = z.enum(['red', 'blue', 'arbiter', 'intel']);
export type AgentTeam = z.infer<typeof agentTeamSchema>;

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
  kpis: kpisSchema,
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
      inconclusive: z.number().int().nonnegative().default(0),
      escalatedOrFailed: z.number().int().nonnegative(),
    }),
  }),
  activeDefenses: activeDefensesSchema,
  teamTelemetry: z.array(
    z.object({
      team: agentTeamSchema,
      label: z.string(),
      openRuns: z.number().int().nonnegative(),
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
      teams: z.array(agentTeamSchema),
      openedAt: z.string(),
      updatedAt: z.string(),
    }),
  ),
});

export type TelemetryDashboardResponse = z.infer<typeof telemetryDashboardResponseSchema>;
export type TelemetryTrafficBucket = TelemetryDashboardResponse['trafficSeries']['buckets'][number];
export type TelemetryTrafficMarker = TelemetryDashboardResponse['trafficSeries']['markers'][number];
export type TelemetryTeamItem = TelemetryDashboardResponse['teamTelemetry'][number];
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
