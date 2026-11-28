import { z } from 'zod';
import {
  containmentActionSchema,
  containmentDeploymentInputSchema,
  containmentRenewalInputSchema,
  detectionRuleSchema,
  incidentMetricsSchema,
  rolloutSchema,
  trafficEventSchema,
  type ContainmentAction,
  type DetectionRule,
  type IncidentMetrics,
  type Rollout,
  type TrafficEvent,
} from '@contracts/index';
import { httpClient } from '@/shared/auth/authClient';

const containmentViewSchema = z.object({ actions: z.array(containmentActionSchema), detectionRules: z.array(detectionRuleSchema) });
const actionResponseSchema = z.object({ action: containmentActionSchema });
const rolloutsResponseSchema = z.object({ rollouts: z.array(rolloutSchema) });
const rolloutResponseSchema = z.object({ rollout: rolloutSchema });
const metricsResponseSchema = z.object({ metrics: incidentMetricsSchema });

export const trafficSummarySchema = z.object({
  targetId: z.string(),
  windowSeconds: z.number(),
  requests: z.number(),
  rps: z.number(),
  blocked: z.number(),
  blockedPct: z.number().nullable(),
  attacker: z.object({ requests: z.number(), succeeded: z.number() }),
  legit: z.object({ requests: z.number(), blocked: z.number() }),
  activeRuleIds: z.array(z.string()),
  route: z.object({ serving: z.boolean(), canaryActive: z.boolean(), candidateWeightPct: z.number() }),
});
export type TrafficSummary = z.infer<typeof trafficSummarySchema>;

export const anomalyClusterSchema = z.object({
  id: z.string(),
  orgId: z.string(),
  targetId: z.string(),
  clusterKey: z.string(),
  kind: z.string(),
  path: z.string(),
  status: z.string(),
  eventCount: z.number().int().nonnegative(),
  triageLabel: z.string().nullable(),
  lastTriagedAt: z.string().nullable(),
  incidentId: z.string().nullable(),
  firstSeenAt: z.string(),
  lastSeenAt: z.string(),
  evidence: z.record(z.string(), z.unknown()).default({}),
  triage: z.record(z.string(), z.unknown()).nullable().default(null),
});
export type AnomalyClusterDto = z.infer<typeof anomalyClusterSchema>;

export const retriageAnomalyResponseSchema = z.object({
  outcome: z.string(),
  incidentId: z.string().nullable(),
  cluster: anomalyClusterSchema,
});
export type RetriageAnomalyResponse = z.infer<typeof retriageAnomalyResponseSchema>;

export function extractAnomalyTriageRationale(
  triage: Record<string, unknown> | null | undefined,
): string | null {
  if (!triage) return null;
  if (typeof triage.rationale === 'string' && triage.rationale.trim().length > 0) {
    return triage.rationale.trim();
  }
  if (typeof triage.summary === 'string' && triage.summary.trim().length > 0) {
    return triage.summary.trim();
  }
  return null;
}

const enc = encodeURIComponent;

/** Shield Gateway surface: containment (level 1), staging canary rollouts, demo metrics, monitoring. */
export const shieldApi = {
  async getContainment(incidentId: string): Promise<{ actions: ContainmentAction[]; detectionRules: DetectionRule[] }> {
    return containmentViewSchema.parse(await httpClient.get<unknown>(`/security/incidents/${enc(incidentId)}/containment`));
  },
  async listPendingContainment(): Promise<ContainmentAction[]> {
    return z.object({ actions: z.array(containmentActionSchema) }).parse(await httpClient.get<unknown>('/security/containment/pending')).actions;
  },
  async decideContainment(actionId: string, decision: 'approved' | 'rejected', note?: string): Promise<ContainmentAction> {
    const raw = await httpClient.post<unknown>(`/security/containment/${enc(actionId)}/decision`, note ? { decision, note } : { decision });
    return actionResponseSchema.parse(raw).action;
  },
  async liftContainment(actionId: string, reason: string, emergency = false): Promise<ContainmentAction> {
    return actionResponseSchema.parse(await httpClient.post<unknown>(`/security/containment/${enc(actionId)}/lift`, { reason, emergency })).action;
  },
  async renewContainment(actionId: string, input: z.input<typeof containmentRenewalInputSchema>): Promise<ContainmentAction> {
    return actionResponseSchema.parse(await httpClient.post<unknown>(`/security/containment/${enc(actionId)}/renew`, containmentRenewalInputSchema.parse(input))).action;
  },
  async confirmDeployment(actionId: string, input: z.input<typeof containmentDeploymentInputSchema>): Promise<ContainmentAction> {
    return actionResponseSchema.parse(await httpClient.post<unknown>(`/security/containment/${enc(actionId)}/deployment`, containmentDeploymentInputSchema.parse(input))).action;
  },
  async listRollouts(incidentId: string): Promise<Rollout[]> {
    return rolloutsResponseSchema.parse(await httpClient.get<unknown>(`/security/incidents/${enc(incidentId)}/rollouts`)).rollouts;
  },
  async abortRollout(rolloutId: string, reason: string): Promise<Rollout> {
    return rolloutResponseSchema.parse(await httpClient.post<unknown>(`/security/rollouts/${enc(rolloutId)}/abort`, { reason })).rollout;
  },
  async rollbackRollout(rolloutId: string, reason: string): Promise<Rollout> {
    return rolloutResponseSchema.parse(await httpClient.post<unknown>(`/security/rollouts/${enc(rolloutId)}/rollback`, { reason })).rollout;
  },
  async getMetrics(incidentId: string): Promise<IncidentMetrics> {
    return metricsResponseSchema.parse(await httpClient.get<unknown>(`/security/incidents/${enc(incidentId)}/metrics`)).metrics;
  },
  async getTraffic(targetId: string, windowSeconds = 60): Promise<TrafficSummary> {
    const raw = await httpClient.get<unknown>(`/security/monitoring/traffic?targetId=${enc(targetId)}&windowSeconds=${windowSeconds}`);
    return z.object({ traffic: trafficSummarySchema }).parse(raw).traffic;
  },
  async getDetections(targetId?: string, limit = 20): Promise<TrafficEvent[]> {
    const qs = new URLSearchParams({ limit: String(limit), ...(targetId ? { targetId } : {}) });
    return z.object({ detections: z.array(trafficEventSchema) }).parse(await httpClient.get<unknown>(`/security/monitoring/detections?${qs}`)).detections;
  },
  async getAnomalies(targetId?: string, limit = 10): Promise<AnomalyClusterDto[]> {
    const qs = new URLSearchParams({ limit: String(limit), ...(targetId ? { targetId } : {}) });
    return z.object({ clusters: z.array(anomalyClusterSchema) }).parse(await httpClient.get<unknown>(`/security/monitoring/anomalies?${qs}`)).clusters;
  },
  async retriageAnomaly(id: string): Promise<RetriageAnomalyResponse> {
    const raw = await httpClient.post<unknown>(
      `/security/monitoring/anomalies/${enc(id)}/retriage`,
      {},
    );
    return retriageAnomalyResponseSchema.parse(raw);
  },
  async runCanaryScenario(name: string, targetId: string): Promise<{ incidentId: string; findingId: string }> {
    const raw = await httpClient.post<unknown>(`/security/demo/canary-scenarios/${enc(name)}/run`, { targetId });
    return z.object({ incidentId: z.string(), findingId: z.string() }).parse(raw);
  },
};
