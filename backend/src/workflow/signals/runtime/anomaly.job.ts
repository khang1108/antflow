import { tool } from 'ai';
import { and, desc, eq, gte, isNull, lt, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { RequestContext } from '../../../core/context';
import type { AuditRepository } from '../../../core/auditRepository';
import { NotFoundError, ValidationError } from '../../../core/errors';
import type { VaultCrypto } from '../../../core/security';
import type { Clock } from '../../../core/security/ports';
import type { DatabaseClient } from '../../../db/client';
import { anomalyClusters, detectionRules, trafficEvents } from '../../../db/schema';
import {
  buildSecurityCodeGraph,
  queryFleetKnowledgeGraph,
  querySecurityCodeGraph,
  type CodeGraphQueryMode,
} from '../../../engine/code-graph';
import {
  getSharedFleetGraphService,
  type FleetGraphService,
} from '../../../platform/fleet/fleetGraph.service';
import { gatewayRuleSchema, type ImpactCheckProbe } from '../../../contracts/incident';
import { enforceWorkerGate } from '../../../platform/workers/iamGate';
import { resolveContainedPath } from '../../../engine/guardrails/pathContainment';
import { createSecretRedactor } from '../../../engine/guardrails/secretRedactor';
import type { SecurityToolSet } from '../../../workforce/harness/tools';
import type { GatewayControl } from '../../../shield/gateway/gatewayControl';
import type { IncidentService } from '../../incident/incidents.service';
import { isTerminalIncidentStatus } from '../../incident/incidents.stateMachine';
import type { AuditFocus } from '../audit/audits.service';
import type { IncidentPipeline } from '../../pipeline/incidentPipeline';
import type { WorkerModelResolver } from '../../../integrations/llm/modelRegistry';
import { evaluateOp, readJsonPath } from '../../../shield/rollouts/rolloutProbes';
import { decryptTargetDotEnv } from '../../../platform/targets/targetEnvVault';
import type { SecurityTargetRecord, SecurityTargetsRepository } from '../../../platform/targets/targets.repository';
import type { CapabilityGrantRepository } from '../../../platform/workers/capabilityGrant.repository';
import { ensureCoreWorker, requireCoreProfile } from '../../../platform/workers/coreWorkers';
import type { WorkerService } from '../../../platform/workers/workers.service';
import {
  decideClusterAction,
  deriveRouteBehavioralHints,
  detectAnomalies,
  matchKnownSignature,
  routeShape,
  type AnomalyCluster,
  type AnomalyKind,
  type AnomalyWindow,
  type InvariantResult,
  type KnownSignature,
  type ProbeValue,
  type RouteBehavioralHints,
  type WindowEvent,
} from './anomalyHeuristics';
import { maskRequestText } from '../../../shield/gateway/requestExcerpt';
import type {
  AnomalyClusterRecord,
  AnomalyClustersRepository,
  AnomalyClusterStatus,
  AnomalyClusterView,
} from './anomalyClusters.repository';
import { resolveRouteFiles, runTriage, verdictToHypothesis, type TriageVerdict } from '../../../workforce/roles/triage-hunt-analyst/triage';

export const TRANSIENT_TRIAGE_BACKOFF_MS = 120_000;

/** Narrow ports so the decision flow (I-8) is testable without LLMs, sandboxes or the gateway. */
export interface AnomalyServiceDeps {
  repo: AnomalyClustersRepository;
  clock: Clock;
  knownSignatures(orgId: string, targetId: string): Promise<KnownSignature[]>;
  /** Null when the incident does not exist. */
  incidentStatus(ctx: RequestContext, incidentId: string): Promise<Parameters<typeof isTerminalIncidentStatus>[0] | null>;
  attach(ctx: RequestContext, incidentId: string, cluster: AnomalyCluster): Promise<void>;
  /** Null when the analyst may not or could not answer (no grant, LLM failure). */
  triage(ctx: RequestContext, record: AnomalyClusterRecord, cluster: AnomalyCluster, samples: readonly WindowEvent[]): Promise<TriageVerdict | null>;
  routeFiles(target: SecurityTargetRecord, cluster: AnomalyCluster): Promise<string[]>;
  /**
   * Plan 6.10 (design §13): a likely_attack verdict starts a focused campaign on the target's
   * system; an incident opens only if the judge confirms an exploit (then `onIncidentOpened`).
   */
  startRuntimeCampaign(
    ctx: RequestContext,
    input: { target: SecurityTargetRecord; record: AnomalyClusterRecord; cluster: AnomalyCluster; verdict: TriageVerdict; files: string[] },
  ): Promise<{ auditRunId: string }>;
  onError?: (scope: string, summary: string) => void;
  /** Plan 6.10: whether a focused campaign (audit run) is still running. Absent = assume it is. */
  campaignRunning?: (orgId: string, auditRunId: string) => Promise<boolean>;
  getById?: (orgId: string, clusterId: string) => Promise<AnomalyClusterView | null>;
  getTarget?: (orgId: string, targetId: string) => Promise<SecurityTargetRecord | null>;
  loadClusterSamples?: (orgId: string, cluster: AnomalyClusterView) => Promise<WindowEvent[]>;
}

export type ClusterOutcome =
  | 'attached'
  | 'tracked_open_incident'
  | 'tracked_rate_limited'
  | 'triage_unavailable'
  | 'triaged'
  | 'needs_human'
  | 'campaign_started'
  | 'incident_opened';

export interface ReTriageClusterResult {
  outcome: ClusterOutcome;
  incidentId: string | null;
  auditRunId?: string | null;
  cluster: AnomalyClusterView;
}

export type AnomalyRetriager = (
  ctx: RequestContext,
  clusterId: string,
) => Promise<ReTriageClusterResult>;

const sharedAnomalyRetriagers = new WeakMap<object, AnomalyRetriager>();

export function registerSharedAnomalyRetriager(
  repo: object,
  retriager: AnomalyRetriager,
): void {
  sharedAnomalyRetriagers.set(repo, retriager);
}

export function getSharedAnomalyRetriager(
  repo: object | undefined,
): AnomalyRetriager | undefined {
  return repo ? sharedAnomalyRetriagers.get(repo) : undefined;
}

function systemCtx(orgId: string, cluster: AnomalyCluster): RequestContext {
  return { orgId, actorId: 'system:anomaly-monitor', correlationId: `anomaly_${cluster.key}`.slice(0, 200) };
}

export function createAnomalyService(deps: AnomalyServiceDeps) {
  const transientRetryAfterByKey = new Map<string, number>();

  async function resolveClusterView(
    orgId: string,
    clusterId: string,
  ): Promise<AnomalyClusterView | null> {
    if (deps.getById) return deps.getById(orgId, clusterId);
    const list = await deps.repo.listByOrg(orgId, { limit: 100 });
    return list.find((c) => c.id === clusterId) ?? null;
  }

  /** likely_attack + resolvable route: one focused campaign. A refusal (e.g. a run already in progress on that system) leaves it to a human. */
  async function launchCampaign(
    ctx: RequestContext,
    input: { target: SecurityTargetRecord; record: AnomalyClusterRecord; cluster: AnomalyCluster; verdict: TriageVerdict; files: string[] },
    triageJson: string,
    nowIso: string,
  ): Promise<{ outcome: ClusterOutcome; auditRunId: string | null }> {
    try {
      const { auditRunId } = await deps.startRuntimeCampaign(ctx, input);
      await deps.repo.update(input.target.orgId, input.record.id, {
        status: 'campaign_started', triageLabel: input.verdict.label, triageJson, auditRunId, lastTriagedAt: nowIso, nowIso,
      });
      return { outcome: 'campaign_started', auditRunId };
    } catch (error) {
      deps.onError?.('anomaly.campaign', summarizeError(error));
      await deps.repo.update(input.target.orgId, input.record.id, {
        status: 'needs_human', triageLabel: input.verdict.label, triageJson, lastTriagedAt: nowIso, nowIso,
      });
      return { outcome: 'needs_human', auditRunId: null };
    }
  }

  return {
    /**
     * Flow C decision per cluster: known signature -> attach; open incident for the key -> track;
     * else triage (at most once per key per hour on success, 120s backoff on transient null);
     * `likely_attack` with a resolvable route -> one focused campaign; an incident only on judge confirmation.
     */
    async processClusters(
      target: SecurityTargetRecord,
      clusters: readonly AnomalyCluster[],
      events: readonly WindowEvent[],
    ): Promise<{ key: string; outcome: ClusterOutcome; incidentId?: string; auditRunId?: string }[]> {
      const known = await deps.knownSignatures(target.orgId, target.targetId);
      const results: { key: string; outcome: ClusterOutcome; incidentId?: string; auditRunId?: string }[] = [];
      for (const cluster of clusters) {
        const ctx = systemCtx(target.orgId, cluster);
        const now = deps.clock.now();
        const nowIso = now.toISOString();
        const nowMs = now.getTime();
        const previous = await deps.repo.getByKey(target.orgId, cluster.key);
        const status = previous?.incidentId ? await deps.incidentStatus(ctx, previous.incidentId) : null;
        const campaignRunning =
          previous?.status === 'campaign_started' && previous.auditRunId
            ? await (deps.campaignRunning?.(target.orgId, previous.auditRunId) ?? Promise.resolve(true))
            : false;
        const action = decideClusterAction({
          matchedIncidentId: matchKnownSignature(cluster, events, known),
          state: previous
            ? {
                incidentId: previous.incidentId,
                incidentOpen: status !== null && !isTerminalIncidentStatus(status),
                campaignRunning,
                lastTriagedAt: previous.lastTriagedAt,
              }
            : null,
          nowMs,
        });
        const record = await deps.repo.observe(target.orgId, cluster, nowIso);

        if (action.kind === 'attach') {
          if (record.incidentId !== action.incidentId) {
            await deps.attach(ctx, action.incidentId, cluster);
            await deps.repo.update(target.orgId, record.id, { status: 'attached', incidentId: action.incidentId, nowIso });
          }
          results.push({ key: cluster.key, outcome: 'attached', incidentId: action.incidentId });
          continue;
        }
        if (action.kind === 'track') {
          results.push({ key: cluster.key, outcome: action.reason === 'open_incident' ? 'tracked_open_incident' : 'tracked_rate_limited' });
          continue;
        }

        const retryKey = `${target.orgId}\u0000${cluster.key}`;
        const retryAfterMs = transientRetryAfterByKey.get(retryKey);
        if (retryAfterMs !== undefined && nowMs < retryAfterMs) {
          results.push({ key: cluster.key, outcome: 'tracked_rate_limited' });
          continue;
        }

        const verdict = await deps.triage(ctx, record, cluster, events.filter((e) => cluster.sampleEventIds.includes(e.id)));
        if (!verdict) {
          transientRetryAfterByKey.set(retryKey, deps.clock.now().getTime() + TRANSIENT_TRIAGE_BACKOFF_MS);
          await deps.repo.update(target.orgId, record.id, { status: 'triage_unavailable', nowIso });
          results.push({ key: cluster.key, outcome: 'triage_unavailable' });
          continue;
        }
        transientRetryAfterByKey.delete(retryKey);
        const triageJson = JSON.stringify(verdict);
        if (verdict.label !== 'likely_attack') {
          await deps.repo.update(target.orgId, record.id, {
            status: 'triaged',
            triageLabel: verdict.label,
            triageJson,
            lastTriagedAt: nowIso,
            nowIso,
          });
          results.push({ key: cluster.key, outcome: 'triaged' });
          continue;
        }
        const files = await deps.routeFiles(target, cluster);
        if (files.length === 0) {
          // No handler file to anchor a hypothesis on: a human decides, nothing is invented.
          await deps.repo.update(target.orgId, record.id, {
            status: 'needs_human',
            triageLabel: verdict.label,
            triageJson,
            lastTriagedAt: nowIso,
            nowIso,
          });
          results.push({ key: cluster.key, outcome: 'needs_human' });
          continue;
        }
        const launched = await launchCampaign(ctx, { target, record, cluster, verdict, files }, triageJson, nowIso);
        results.push({ key: cluster.key, outcome: launched.outcome, ...(launched.auditRunId ? { auditRunId: launched.auditRunId } : {}) });
      }
      return results;
    },

    async reTriageCluster(
      ctx: RequestContext,
      clusterId: string,
    ): Promise<ReTriageClusterResult> {
      const record = await resolveClusterView(ctx.orgId, clusterId);
      if (!record) {
        throw new NotFoundError(`Anomaly cluster '${clusterId}' not found`);
      }

      const existingStatus = record.incidentId
        ? await deps.incidentStatus(ctx, record.incidentId)
        : null;
      if (record.incidentId && existingStatus !== null && !isTerminalIncidentStatus(existingStatus)) {
        return {
          outcome: 'tracked_open_incident',
          incidentId: record.incidentId,
          cluster: record,
        };
      }
      if (
        record.status === 'campaign_started' &&
        record.auditRunId &&
        (await (deps.campaignRunning?.(ctx.orgId, record.auditRunId) ?? Promise.resolve(true)))
      ) {
        return { outcome: 'tracked_open_incident', incidentId: null, auditRunId: record.auditRunId, cluster: record };
      }

      const target = deps.getTarget
        ? await deps.getTarget(ctx.orgId, record.targetId)
        : ({
            orgId: ctx.orgId,
            targetId: record.targetId,
            ownerPrincipalId: ctx.actorId,
          } as SecurityTargetRecord);
      if (!target) {
        throw new NotFoundError(`Target '${record.targetId}' not found`);
      }

      const samples = deps.loadClusterSamples
        ? await deps.loadClusterSamples(ctx.orgId, record)
        : [];
      const matchingMethods = new Set(
        samples
          .filter((event) => routeShape(event.path) === record.path)
          .map((event) => event.method),
      );
      const cluster: AnomalyCluster = {
        key: record.clusterKey,
        targetId: record.targetId,
        kind: record.kind as AnomalyKind,
        path: record.path,
        method: matchingMethods.size === 1 ? [...matchingMethods][0]! : null,
        eventCount: record.eventCount,
        firstSeenAt: record.firstSeenAt,
        lastSeenAt: record.lastSeenAt,
        evidence: record.evidence as AnomalyCluster['evidence'],
        sampleEventIds: samples.map((event) => event.id),
      };

      const nowIso = deps.clock.now().toISOString();
      const retryKey = `${ctx.orgId}\u0000${record.clusterKey}`;
      const verdict = await deps.triage(ctx, record, cluster, samples);
      let outcome: ClusterOutcome;
      let incidentId: string | null = null;
      let auditRunId: string | null = null;

      if (!verdict) {
        transientRetryAfterByKey.set(
          retryKey,
          deps.clock.now().getTime() + TRANSIENT_TRIAGE_BACKOFF_MS,
        );
        await deps.repo.update(ctx.orgId, record.id, {
          status: 'triage_unavailable',
          nowIso,
        });
        outcome = 'triage_unavailable';
      } else {
        transientRetryAfterByKey.delete(retryKey);
        const triageJson = JSON.stringify(verdict);
        if (verdict.label !== 'likely_attack') {
          await deps.repo.update(ctx.orgId, record.id, {
            status: 'triaged',
            triageLabel: verdict.label,
            triageJson,
            lastTriagedAt: nowIso,
            nowIso,
          });
          outcome = 'triaged';
        } else {
          const files = await deps.routeFiles(target, cluster);
          if (files.length === 0) {
            await deps.repo.update(ctx.orgId, record.id, {
              status: 'needs_human',
              triageLabel: verdict.label,
              triageJson,
              lastTriagedAt: nowIso,
              nowIso,
            });
            outcome = 'needs_human';
          } else {
            const launched = await launchCampaign(ctx, { target, record, cluster, verdict, files }, triageJson, nowIso);
            outcome = launched.outcome;
            auditRunId = launched.auditRunId;
          }
        }
      }

      const updatedCluster = (await resolveClusterView(ctx.orgId, record.id)) ?? record;
      return { outcome, incidentId, auditRunId, cluster: updatedCluster };
    },
  };
}

export type AnomalyService = ReturnType<typeof createAnomalyService>;

// ---------------------------------------------------------------------------
// Production wiring
// ---------------------------------------------------------------------------

const WINDOW_MS = 2 * 60_000;
const BASELINE_MS = 60 * 60_000;
const MAX_WINDOW_EVENTS = 20_000;
const MAX_BASELINE_EVENTS = 500;
const GRAPH_HINTS_TTL_MS = 5 * 60_000;
const INVARIANT_TIMEOUT_MS = 3000;
const INVARIANT_MAX_CHARS = 256 * 1024;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** Plan 6.10: which playbook a focused runtime campaign starts with, by anomaly kind. */
export const RUNTIME_PLAYBOOK_BY_KIND: Record<string, string> = {
  auth_failures: 'api2-broken-auth',
  bola_enumeration: 'api1-bola',
  concurrency_race_burst: 'api6-flow-race',
  invariant_violation: 'api6-flow-race',
  schema_payload_drift: 'api3-bopla',
  trust_sequence_drift: 'cross-service-trust',
  error_spike: 'open-hunt',
};

export interface AnomalyJobDeps {
  dbClient: DatabaseClient;
  clock: Clock;
  gateway: GatewayControl;
  targets: SecurityTargetsRepository;
  repo: AnomalyClustersRepository;
  incidents: IncidentService;
  pipeline: IncidentPipeline;
  workers: WorkerService;
  capabilityGrantRepository: CapabilityGrantRepository;
  auditRepository: AuditRepository;
  resolveWorkerModel: WorkerModelResolver;
  collectOrgSecrets?: (orgId: string) => Promise<string[]>;
  vaultCrypto?: VaultCrypto;
  fleetGraphService?: FleetGraphService;
  targetsRoot: string;
  worktreesRoot: string;
  fetchImpl?: typeof fetch;
  /** Plan 6.10: starts a focused campaign (an audit run with trigger 'runtime') on the target's system. */
  startFocusedRun?: (ctx: RequestContext, input: { targetId: string; focus: AuditFocus }) => Promise<{ auditRunId: string }>;
  campaignRunning?: (orgId: string, auditRunId: string) => Promise<boolean>;
  /** Reports a swallowed failure (triage, per-target tick). Receives only a short, secret-free summary. */
  onError?: (scope: string, summary: string) => void;
}

/** Name, status and a bounded message: enough to diagnose, never a request/response payload. */
export function summarizeError(error: unknown): string {
  if (!(error instanceof Error)) return 'non-error thrown';
  const status = (error as { statusCode?: unknown }).statusCode;
  const message = error.message.replace(/\s+/g, ' ').slice(0, 200);
  return `${error.name}${typeof status === 'number' ? ` (HTTP ${status})` : ''}: ${message}`;
}

const PROBE_VALUE_MAX_CHARS = 64;

/** Scalars pass (strings PII-masked, bounded); documents are reduced to their shape. */
export function summarizeProbeValue(value: unknown): ProbeValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return maskRequestText(value).slice(0, PROBE_VALUE_MAX_CHARS);
  if (Array.isArray(value)) return `<array:${value.length}>`;
  return `<${typeof value}>`;
}

/** Reads one invariant probe from the stable replica (loopback only, bounded, never throws). */
async function checkInvariant(stable: string, probe: ImpactCheckProbe, fetchImpl: typeof fetch): Promise<InvariantResult> {
  try {
    const url = new URL(probe.path, stable);
    if (url.protocol !== 'http:' || !LOOPBACK_HOSTS.has(url.hostname)) return { probePath: probe.path, holds: true };
    const res = await fetchImpl(url, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(INVARIANT_TIMEOUT_MS) });
    const text = (await res.text()).slice(0, INVARIANT_MAX_CHARS);
    let parsed: unknown;
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      parsed = undefined;
    }
    const actual = readJsonPath(parsed, probe.jsonPath);
    if (evaluateOp(probe.op, actual, probe.value)) return { probePath: probe.path, holds: true };
    return {
      probePath: probe.path,
      holds: false,
      violation: {
        probePath: probe.path,
        jsonPath: probe.jsonPath,
        op: probe.op,
        expected: summarizeProbeValue(probe.value),
        actual: summarizeProbeValue(actual),
      },
    };
  } catch {
    // An unreachable replica is an availability problem (5xx spike / canary health), not a violated invariant.
    return { probePath: probe.path, holds: true };
  }
}

function safeJsonObject(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function createAnomalyPorts(deps: AnomalyJobDeps): AnomalyServiceDeps {
  const fetchImpl = deps.fetchImpl ?? fetch;
  return {
    repo: deps.repo,
    clock: deps.clock,
    async getById(orgId, clusterId) {
      const [row] = await deps.dbClient.db
        .select()
        .from(anomalyClusters)
        .where(and(eq(anomalyClusters.orgId, orgId), eq(anomalyClusters.id, clusterId)))
        .limit(1);
      if (!row) return null;
      return {
        id: row.id,
        orgId: row.orgId,
        targetId: row.targetId,
        clusterKey: row.clusterKey,
        kind: row.kind,
        path: row.path,
        status: row.status as AnomalyClusterStatus,
        eventCount: row.eventCount,
        triageLabel: row.triageLabel,
        lastTriagedAt: row.lastTriagedAt,
        incidentId: row.incidentId,
        auditRunId: row.auditRunId ?? null,
        firstSeenAt: row.firstSeenAt,
        lastSeenAt: row.lastSeenAt,
        evidence: safeJsonObject(row.evidenceJson) ?? {},
        triage: safeJsonObject(row.triageJson),
      };
    },
    async getTarget(orgId, targetId) {
      return deps.targets.getByTargetId(orgId, targetId);
    },
    async loadClusterSamples(orgId, record) {
      const rows = await deps.dbClient.db
        .select({
          id: trafficEvents.id,
          method: trafficEvents.method,
          path: trafficEvents.path,
          status: trafficEvents.status,
          blockedByRuleId: trafficEvents.blockedByRuleId,
          occurredAt: trafficEvents.occurredAt,
          requestExcerpt: trafficEvents.requestExcerpt,
        })
        .from(trafficEvents)
        .where(
          and(
            eq(trafficEvents.orgId, orgId),
            eq(trafficEvents.targetId, record.targetId),
            gte(trafficEvents.occurredAt, record.firstSeenAt),
            lte(trafficEvents.occurredAt, record.lastSeenAt),
          ),
        )
        .orderBy(desc(trafficEvents.occurredAt))
        .limit(100);
      const pathMatched = rows.filter((row) => routeShape(row.path) === record.path).slice(0, 20);
      if (record.kind !== 'invariant_violation') {
        return [...pathMatched].reverse();
      }
      const writes = rows
        .filter((row) => !['GET', 'HEAD', 'OPTIONS'].includes(row.method.toUpperCase()))
        .slice(0, 12);
      const seen = new Set(pathMatched.map((row) => row.id));
      return [...pathMatched, ...writes.filter((row) => !seen.has(row.id))].reverse();
    },
    async knownSignatures(orgId, targetId) {
      const rows = await deps.dbClient.db
        .select()
        .from(detectionRules)
        .where(and(eq(detectionRules.orgId, orgId), eq(detectionRules.targetId, targetId)));
      return rows.flatMap((row) => {
        const rule = gatewayRuleSchema.safeParse(JSON.parse(row.ruleJson) as unknown);
        return rule.success ? [{ incidentId: row.incidentId, rule: rule.data }] : [];
      });
    },
    async incidentStatus(ctx, incidentId) {
      try {
        return (await deps.incidents.get(ctx, incidentId)).incident.status;
      } catch {
        return null;
      }
    },
    async attach(ctx, incidentId, cluster) {
      await deps.incidents.emitEvent(ctx, incidentId, 'RUNTIME_DETECTION', {
        clusterKey: cluster.key,
        kind: cluster.kind,
        path: cluster.path,
        eventCount: cluster.eventCount,
        firstSeenAt: cluster.firstSeenAt,
        lastSeenAt: cluster.lastSeenAt,
        matchedKnownSignature: true,
      });
    },
    async triage(ctx, record, cluster, samples) {
      const target = await deps.targets.getByTargetId(ctx.orgId, cluster.targetId);
      if (!target) return null;
      try {
        const analyst = await ensureCoreWorker(deps.workers, ctx, 'triage-hunt-analyst', target.ownerPrincipalId, {
          workspaceRoot: deps.worktreesRoot,
        });
        const gateBaseCtx = {
          orgId: ctx.orgId,
          workerId: analyst.id,
          correlationId: ctx.correlationId,
          capabilityGrantRepository: deps.capabilityGrantRepository,
          auditRepository: deps.auditRepository,
          clock: deps.clock,
        };
        const trafficGateReq = {
          actionScope: 'monitoring:traffic:read',
          resourceScope: `monitoring:cluster:${record.id}`,
          targetType: 'anomaly_cluster',
          targetId: record.id,
        } as const;
        await enforceWorkerGate(gateBaseCtx, trafficGateReq);
        const resolved = await deps.resolveWorkerModel(
          ctx.orgId,
          analyst.runtimeBindingRef,
          requireCoreProfile('triage-hunt-analyst').defaultEffort,
        );
        const orgSecrets = deps.collectOrgSecrets ? await deps.collectOrgSecrets(ctx.orgId).catch(() => []) : [];
        const redactor = createSecretRedactor(orgSecrets);
        const triageTools: Partial<SecurityToolSet> = {
          query_traffic: tool({
            description: 'Read PII-masked and secret-redacted traffic events for this target within a time window.',
            inputSchema: z.object({
              route: z.string().trim().min(1).max(300).optional(),
              ruleId: z.string().trim().min(1).max(120).optional(),
              timeRange: z.object({
                from: z.string().datetime({ offset: true }),
                to: z.string().datetime({ offset: true }),
              }),
              limit: z.number().int().min(1).max(200).optional(),
            }),
            execute: async (input) => {
              await enforceWorkerGate(gateBaseCtx, trafficGateReq);
              const conditions = [
                eq(trafficEvents.orgId, ctx.orgId),
                eq(trafficEvents.targetId, target.targetId),
                gte(trafficEvents.occurredAt, input.timeRange.from),
                lt(trafficEvents.occurredAt, input.timeRange.to),
              ];
              if (input.route) conditions.push(eq(trafficEvents.path, input.route));
              if (input.ruleId) conditions.push(eq(trafficEvents.blockedByRuleId, input.ruleId));
              const rows = await deps.dbClient.db
                .select({
                  id: trafficEvents.id,
                  method: trafficEvents.method,
                  path: trafficEvents.path,
                  status: trafficEvents.status,
                  blockedByRuleId: trafficEvents.blockedByRuleId,
                  occurredAt: trafficEvents.occurredAt,
                  requestExcerpt: trafficEvents.requestExcerpt,
                })
                .from(trafficEvents)
                .where(and(...conditions))
                .orderBy(desc(trafficEvents.occurredAt))
                .limit(Math.min(input.limit ?? 50, 50));
              return {
                events: rows.map((row) => ({
                  ...row,
                  requestExcerpt: row.requestExcerpt ? redactor.redact(maskRequestText(row.requestExcerpt)) : null,
                })),
              };
            },
          }) as SecurityToolSet['query_traffic'],
          query_code_graph: tool({
            description:
              'Query the target security code graph (overview, attack_paths, middleware_chain, shared_state, god_nodes, blast_radius, search_symbol, symbol_skeleton, sibling_handlers, trace_call_chain, inspect_route_contract, find_shared_io, dependency_reachability) or org Fleet Knowledge Graph (fleet_overview, fleet_related_services, fleet_cve_impact, fleet_attack_paths, fleet_trust_gaps).',
            inputSchema: triageQueryCodeGraphInputSchema,
            execute: async (input) => {
              await enforceWorkerGate(gateBaseCtx, {
                actionScope: 'workspace:files:read',
                resourceScope: `workspace:${deps.worktreesRoot.replace(/\/+$/, '')}/${target.targetId}`,
                targetType: 'security_target',
                targetId: target.targetId,
              });
              try {
                const mode = input.query;
                const fleetService =
                  deps.fleetGraphService ?? getSharedFleetGraphService(deps.targets);
                if (
                  mode === 'fleet_overview' ||
                  mode === 'fleet_related_services' ||
                  mode === 'fleet_cve_impact' ||
                  mode === 'fleet_attack_paths' ||
                  mode === 'fleet_trust_gaps'
                ) {
                  if (!fleetService) {
                    return { status: 'not_available' as const };
                  }
                  const { fleet } = await fleetService.getFleetGraph(ctx.orgId);
                  if (mode === 'fleet_overview') {
                    return redactor.redactObject(
                      queryFleetKnowledgeGraph(fleet, { query: 'overview' }),
                    );
                  }
                  if (mode === 'fleet_related_services') {
                    if (typeof input.filter === 'object') {
                      throw new ValidationError("Query 'fleet_related_services' takes an optional string filter");
                    }
                    const targetOrChannel = typeof input.filter === 'string' ? input.filter : undefined;
                    return redactor.redactObject(
                      queryFleetKnowledgeGraph(fleet, {
                        query: 'related_services',
                        ...(targetOrChannel ? { targetId: targetOrChannel } : {}),
                      }),
                    );
                  }
                  if (mode === 'fleet_attack_paths') {
                    if (typeof input.filter === 'object') {
                      throw new ValidationError("Query 'fleet_attack_paths' takes an optional string filter");
                    }
                    const filterTargetId = typeof input.filter === 'string' ? input.filter : undefined;
                    return redactor.redactObject(
                      queryFleetKnowledgeGraph(fleet, {
                        query: 'cross_service_attack_paths',
                        ...(filterTargetId ? { targetId: filterTargetId } : {}),
                      }),
                    );
                  }
                  if (mode === 'fleet_trust_gaps') {
                    if (typeof input.filter === 'object') {
                      throw new ValidationError("Query 'fleet_trust_gaps' takes an optional string filter");
                    }
                    const filterTargetId = typeof input.filter === 'string' ? input.filter : undefined;
                    return redactor.redactObject(
                      queryFleetKnowledgeGraph(fleet, {
                        query: 'trust_gaps',
                        ...(filterTargetId ? { targetId: filterTargetId } : {}),
                      }),
                    );
                  }
                  if (typeof input.filter === 'string') {
                    return redactor.redactObject(
                      queryFleetKnowledgeGraph(fleet, { query: 'cve_impact', package: input.filter }),
                    );
                  }
                  if (input.filter && typeof input.filter === 'object' && 'package' in input.filter) {
                    return redactor.redactObject(
                      queryFleetKnowledgeGraph(fleet, {
                        query: 'cve_impact',
                        package: input.filter.package,
                        ...(input.filter.symbols ? { symbols: input.filter.symbols } : {}),
                      }),
                    );
                  }
                  throw new ValidationError('fleet_cve_impact requires a package string or {package, symbols}');
                }

                const graph = await buildTargetCodeGraph(deps, target);
                if (mode === 'dependency_reachability') {
                  if (
                    !input.filter ||
                    typeof input.filter !== 'object' ||
                    !('symbolsVerified' in input.filter) ||
                    typeof input.filter.symbolsVerified !== 'boolean' ||
                    !Array.isArray(input.filter.symbols)
                  ) {
                    throw new ValidationError(
                      'dependency_reachability needs filter {package, symbols, symbolsVerified}',
                    );
                  }
                  return redactor.redactObject(
                    querySecurityCodeGraph(graph, {
                      query: mode,
                      filter: {
                        package: input.filter.package,
                        symbols: input.filter.symbols,
                        symbolsVerified: input.filter.symbolsVerified,
                      },
                      limit: input.limit,
                    }),
                  );
                }

                if (mode === 'trace_call_chain') {
                  let symbolOrRoute: string | undefined;
                  let direction = input.direction;
                  let maxDepth = input.maxDepth;
                  let crossRepo = input.crossRepo;
                  if (typeof input.filter === 'string') {
                    symbolOrRoute = input.filter;
                  } else if (
                    input.filter &&
                    typeof input.filter === 'object' &&
                    'symbolOrRoute' in input.filter &&
                    typeof input.filter.symbolOrRoute === 'string'
                  ) {
                    symbolOrRoute = input.filter.symbolOrRoute;
                    if (input.filter.direction !== undefined) direction = input.filter.direction;
                    if (input.filter.maxDepth !== undefined) maxDepth = input.filter.maxDepth;
                    if (input.filter.crossRepo !== undefined) crossRepo = input.filter.crossRepo;
                  } else {
                    throw new ValidationError(
                      'trace_call_chain requires a symbolOrRoute string or {symbolOrRoute, direction?, maxDepth?, crossRepo?}',
                    );
                  }
                  const effectiveCrossRepo = crossRepo ?? true;
                  const fleet =
                    effectiveCrossRepo && fleetService
                      ? (await fleetService.getFleetGraph(ctx.orgId)).fleet
                      : undefined;
                  return redactor.redactObject(
                    querySecurityCodeGraph(
                      graph,
                      {
                        query: 'trace_call_chain',
                        filter: {
                          symbolOrRoute,
                          ...(direction ? { direction } : {}),
                          ...(maxDepth !== undefined ? { maxDepth } : {}),
                          crossRepo: effectiveCrossRepo,
                        },
                        limit: input.limit,
                      },
                      fleet ? { fleet } : undefined,
                    ),
                  );
                }

                if (mode === 'inspect_route_contract') {
                  let routeFilter: string | { route: string } | undefined;
                  if (input.filter === undefined || typeof input.filter === 'string') {
                    routeFilter = input.filter;
                  } else if ('route' in input.filter && typeof input.filter.route === 'string') {
                    routeFilter = { route: input.filter.route };
                  } else {
                    throw new ValidationError('inspect_route_contract takes an optional route string or {route}');
                  }
                  const fleet = fleetService
                    ? (await fleetService.getFleetGraph(ctx.orgId)).fleet
                    : undefined;
                  return redactor.redactObject(
                    querySecurityCodeGraph(
                      graph,
                      {
                        query: 'inspect_route_contract',
                        ...(routeFilter !== undefined ? { filter: routeFilter } : {}),
                        limit: input.limit,
                      },
                      fleet ? { fleet } : undefined,
                    ),
                  );
                }

                if (mode === 'find_shared_io') {
                  let resourceFilter: string | { resourceId: string } | undefined;
                  if (input.filter === undefined || typeof input.filter === 'string') {
                    resourceFilter = input.filter;
                  } else if ('resourceId' in input.filter && typeof input.filter.resourceId === 'string') {
                    resourceFilter = { resourceId: input.filter.resourceId };
                  } else {
                    throw new ValidationError('find_shared_io takes an optional resourceId string or {resourceId}');
                  }
                  return redactor.redactObject(
                    querySecurityCodeGraph(graph, {
                      query: 'find_shared_io',
                      ...(resourceFilter !== undefined ? { filter: resourceFilter } : {}),
                      limit: input.limit,
                    }),
                  );
                }

                if (typeof input.filter === 'object') {
                  throw new ValidationError(`Query '${mode}' takes a string filter`);
                }
                return redactor.redactObject(
                  querySecurityCodeGraph(graph, {
                    query: mode as CodeGraphQueryMode,
                    filter: input.filter,
                    limit: input.limit,
                  }),
                );
              } catch (err) {
                if (err instanceof ValidationError) throw err;
                return { status: 'not_available' as const };
              }
            },
          }) as SecurityToolSet['query_code_graph'],
        };
        // Cost rows are incident-scoped (cost_records.incident_id), so pre-incident triage is not costed.
        return await runTriage(resolved.model, cluster, samples, {
          callSettings: resolved.callSettings,
          tools: triageTools,
          redactor,
        });
      } catch (error) {
        // Denied / suspended analyst (audited by the gate), no model, or an invalid verdict:
        // no label, never a guess.
        deps.onError?.('anomaly.triage', summarizeError(error));
        return null;
      }
    },
    async routeFiles(target, cluster) {
      try {
        const graph = await buildTargetCodeGraph(deps, target);
        // The violated route first, then the writes that may have caused it.
        const routes = [{ method: cluster.method, path: cluster.path }, ...(cluster.evidence.suspectWrites ?? [])];
        return [...new Set(routes.flatMap((route) => resolveRouteFiles(graph, route.method, route.path)))].slice(0, 20);
      } catch {
        return [];
      }
    },
    onError: deps.onError,
    ...(deps.campaignRunning ? { campaignRunning: deps.campaignRunning } : {}),
    async startRuntimeCampaign(ctx, { target, record, cluster, verdict, files }) {
      if (!deps.startFocusedRun) throw new ValidationError('No campaign runner is configured for runtime anomalies');
      const hypothesis = verdictToHypothesis(cluster, verdict, files);
      const playbook = RUNTIME_PLAYBOOK_BY_KIND[cluster.kind] ?? 'open-hunt';
      const redactor = createSecretRedactor(deps.collectOrgSecrets ? await deps.collectOrgSecrets(target.orgId).catch(() => []) : []);
      const brief = redactor.redact(
        [
          `Runtime anomaly ${cluster.kind} on ${`${cluster.method ?? ''} ${cluster.path}`.trim()}: ${cluster.eventCount} event(s); triage says ${verdict.label} (${verdict.rationale}).`,
          `Hypothesis: ${hypothesis.title}. Start with playbook ${playbook} on that route; handler files: ${files.slice(0, 8).join(', ')}.`,
          'This is a focused run: test the observed route and its siblings first. Only a judge-confirmed exploit becomes an incident.',
        ].join(' '),
      );
      return deps.startFocusedRun(ctx, {
        targetId: target.targetId,
        focus: {
          brief: brief.slice(0, 2000),
          incidentSource: 'runtime',
          playbookIds: [playbook],
          routes: [{ method: cluster.method ?? '', path: cluster.path }, ...(cluster.evidence.suspectWrites ?? []).map((w) => ({ method: w.method, path: w.path }))],
          onIncidentsOpened: async (incidentIds) => {
            const nowIso = deps.clock.now().toISOString();
            await deps.repo.update(target.orgId, record.id, { status: 'incident_opened', incidentId: incidentIds[0]!, nowIso });
            for (const incidentId of incidentIds) {
              await deps.incidents.emitEvent(ctx, incidentId, 'RUNTIME_DETECTION', {
                clusterKey: cluster.key,
                kind: cluster.kind,
                path: cluster.path,
                eventCount: cluster.eventCount,
                triageLabel: verdict.label,
                rationale: verdict.rationale,
              });
            }
          },
        },
      });
    },
  };
}

const triageQueryCodeGraphInputSchema = z.object({
  query: z.enum([
    'overview',
    'attack_paths',
    'middleware_chain',
    'shared_state',
    'god_nodes',
    'blast_radius',
    'search_symbol',
    'symbol_skeleton',
    'sibling_handlers',
    'dependency_reachability',
    'trace_call_chain',
    'inspect_route_contract',
    'find_shared_io',
    'fleet_overview',
    'fleet_related_services',
    'fleet_cve_impact',
    'fleet_attack_paths',
    'fleet_trust_gaps',
  ]),
  filter: z
    .union([
      z.string().trim().min(1).max(300),
      z.object({
        package: z.string().trim().min(1).max(200),
        symbols: z.array(z.string().trim().min(1).max(200)).max(50),
        symbolsVerified: z.boolean(),
      }),
      z.object({
        package: z.string().trim().min(1).max(200),
        symbols: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
      }),
      z.object({
        symbolOrRoute: z.string().trim().min(1).max(300),
        direction: z.enum(['callees', 'callers']).optional(),
        maxDepth: z.number().int().min(1).max(6).optional(),
        crossRepo: z.boolean().optional(),
      }),
      z.object({
        route: z.string().trim().min(1).max(300),
      }),
      z.object({
        resourceId: z.string().trim().min(1).max(300),
      }),
    ])
    .optional(),
  direction: z.enum(['callees', 'callers']).optional(),
  maxDepth: z.number().int().min(1).max(6).optional(),
  crossRepo: z.boolean().optional(),
  limit: z.number().int().min(1).max(50).optional(),
});

async function resolveVaultedEnvOverrides(
  deps: Pick<AnomalyJobDeps, 'targets' | 'vaultCrypto'>,
  target: SecurityTargetRecord,
): Promise<Readonly<Record<string, string>> | undefined> {
  if (!deps.vaultCrypto || !deps.targets.getEncryptedEnv) return undefined;
  try {
    const encrypted = await deps.targets.getEncryptedEnv(target.orgId, target.targetId);
    const parsed = decryptTargetDotEnv(deps.vaultCrypto, encrypted);
    return parsed ? parsed.envMap : undefined;
  } catch {
    return undefined;
  }
}

async function buildTargetCodeGraph(
  deps: Pick<AnomalyJobDeps, 'targetsRoot' | 'targets' | 'vaultCrypto'>,
  target: SecurityTargetRecord,
) {
  const root = resolveContainedPath(deps.targetsRoot, target.targetId, {
    mustExist: true,
    allowRoot: false,
  });
  const envOverrides = await resolveVaultedEnvOverrides(deps, target);
  return buildSecurityCodeGraph({
    workspaceRoot: root,
    targetId: target.targetId,
    auditScope: 'full_service',
    sourceRoots: target.manifest.sourceRoots,
    envFile: target.manifest.runtime.envFile,
    ...(envOverrides ? { envOverrides } : {}),
  });
}

type GraphHintsCache = Map<string, { expiresAtMs: number; hints: RouteBehavioralHints | undefined }>;

async function loadGraphHints(
  deps: AnomalyJobDeps,
  target: SecurityTargetRecord,
  cache: GraphHintsCache,
): Promise<RouteBehavioralHints | undefined> {
  const cacheKey = `${deps.targetsRoot}\u0000${target.orgId}\u0000${target.targetId}`;
  const nowMs = deps.clock.now().getTime();
  const cached = cache.get(cacheKey);
  if (cached && nowMs < cached.expiresAtMs) {
    return cached.hints;
  }
  let hints: RouteBehavioralHints | undefined;
  try {
    const graph = await buildTargetCodeGraph(deps, target);
    hints = deriveRouteBehavioralHints(graph);
  } catch {
    hints = undefined;
  }
  cache.set(cacheKey, { expiresAtMs: nowMs + GRAPH_HINTS_TTL_MS, hints });
  return hints;
}

/** Loads one detection window (plus its baseline and best-effort CPG route hints) for a target from traffic_events. */
async function loadWindow(
  deps: AnomalyJobDeps,
  target: SecurityTargetRecord,
  fromIso: string,
  toIso: string,
  graphHintsCache: GraphHintsCache,
): Promise<AnomalyWindow> {
  const scope = and(eq(trafficEvents.orgId, target.orgId), eq(trafficEvents.targetId, target.targetId));
  const rows = await deps.dbClient.db
    .select({
      id: trafficEvents.id,
      method: trafficEvents.method,
      path: trafficEvents.path,
      status: trafficEvents.status,
      blockedByRuleId: trafficEvents.blockedByRuleId,
      occurredAt: trafficEvents.occurredAt,
      requestExcerpt: trafficEvents.requestExcerpt,
    })
    .from(trafficEvents)
    .where(and(scope, gte(trafficEvents.occurredAt, fromIso), lt(trafficEvents.occurredAt, toIso)))
    .limit(MAX_WINDOW_EVENTS);
  const baselineFrom = new Date(Date.parse(fromIso) - BASELINE_MS).toISOString();
  const [baseline] = await deps.dbClient.db
    .select({
      requests: sql<number>`count(*)`,
      errors: sql<number>`coalesce(sum(case when ${trafficEvents.status} >= 500 then 1 else 0 end), 0)`,
    })
    .from(trafficEvents)
    .where(and(scope, gte(trafficEvents.occurredAt, baselineFrom), lt(trafficEvents.occurredAt, fromIso)));
  const recentBaselineRows = await deps.dbClient.db
    .select({
      id: trafficEvents.id,
      method: trafficEvents.method,
      path: trafficEvents.path,
      status: trafficEvents.status,
      blockedByRuleId: trafficEvents.blockedByRuleId,
      occurredAt: trafficEvents.occurredAt,
      requestExcerpt: trafficEvents.requestExcerpt,
    })
    .from(trafficEvents)
    .where(
      and(
        scope,
        gte(trafficEvents.occurredAt, baselineFrom),
        lt(trafficEvents.occurredAt, fromIso),
        gte(trafficEvents.status, 200),
        lt(trafficEvents.status, 300),
        isNull(trafficEvents.blockedByRuleId),
      ),
    )
    .orderBy(desc(trafficEvents.occurredAt))
    .limit(MAX_BASELINE_EVENTS);
  const baselineEvents = [...recentBaselineRows].reverse();
  const graphHints = await loadGraphHints(deps, target, graphHintsCache);
  const stable = deps.gateway.status(target.orgId, target.targetId)?.stable;
  const invariants = stable
    ? await Promise.all(target.manifest.invariantProbes.map((probe) => checkInvariant(stable, probe, deps.fetchImpl ?? fetch)))
    : [];
  return {
    targetId: target.targetId,
    events: rows,
    baseline: { requests: Number(baseline?.requests ?? 0), errors5xx: Number(baseline?.errors ?? 0) },
    invariants,
    baselineEvents,
    ...(graphHints ? { graphHints } : {}),
  };
}

/** Flow C ticker: off unless ANTFLOW_ANOMALY=1. Non-overlapping windows, one tick at a time. */
export function createAnomalyJob(deps: AnomalyJobDeps, intervalMs = WINDOW_MS) {
  const service = createAnomalyService(createAnomalyPorts(deps));
  const lastTick = new Map<string, string>();
  const graphHintsCache: GraphHintsCache = new Map();
  let timer: ReturnType<typeof setInterval> | undefined;
  let running: Promise<void> | undefined;

  async function tick() {
    if (running) return running;
    running = (async () => {
      const toIso = deps.clock.now().toISOString();
      for (const route of deps.gateway.listRoutes()) {
        const key = `${route.orgId}\u0000${route.targetId}`;
        const fromIso = lastTick.get(key) ?? new Date(Date.parse(toIso) - intervalMs).toISOString();
        lastTick.set(key, toIso);
        try {
          const target = await deps.targets.getByTargetId(route.orgId, route.targetId);
          if (!target) continue;
          const window = await loadWindow(deps, target, fromIso, toIso, graphHintsCache);
          const clusters = detectAnomalies(window);
          if (clusters.length > 0) await service.processClusters(target, clusters, window.events);
        } catch (error) {
          // One target's failure never stops monitoring of the others; retried next window.
          deps.onError?.('anomaly.tick', summarizeError(error));
        }
      }
    })();
    try {
      await running;
    } finally {
      running = undefined;
    }
  }

  return {
    tick,
    reTriageCluster: service.reTriageCluster,
    start() {
      if (timer) return;
      timer = setInterval(() => void tick().catch(() => undefined), intervalMs);
      timer.unref();
    },
    async stop() {
      if (timer) clearInterval(timer);
      timer = undefined;
      await running?.catch(() => undefined);
    },
  };
}
