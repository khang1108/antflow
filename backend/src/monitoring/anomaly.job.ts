import { tool } from 'ai';
import { and, desc, eq, gte, isNull, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { RequestContext } from '../core/context';
import type { AuditRepository } from '../core/audit/auditRepository';
import type { Clock } from '../core/security/ports';
import type { DatabaseClient } from '../db/client';
import { detectionRules, trafficEvents } from '../db/schema';
import { buildSecurityCodeGraph, querySecurityCodeGraph, type CodeGraphQueryMode } from '../engine/code-graph';
import { gatewayRuleSchema, type ImpactCheckProbe } from '../engine/contracts/incident';
import { enforceWorkerGate } from '../engine/guardrails/iamGate';
import { resolveContainedPath } from '../engine/guardrails/pathContainment';
import { createSecretRedactor } from '../engine/guardrails/secretRedactor';
import type { SecurityToolSet } from '../engine/runtime/tools';
import type { GatewayControl } from '../gateway/gatewayControl';
import type { IncidentService } from '../incidents/incidents.service';
import { isTerminalIncidentStatus } from '../incidents/incidents.stateMachine';
import type { IncidentPipeline } from '../incidents/pipeline/incidentPipeline';
import type { WorkerModelResolver } from '../integrations/llm/modelRegistry';
import { evaluateOp, readJsonPath } from '../rollouts/rolloutProbes';
import type { SecurityTargetRecord, SecurityTargetsRepository } from '../targets/targets.repository';
import type { CapabilityGrantRepository } from '../workers/capabilityGrant.repository';
import { ensureCoreWorker } from '../workers/coreWorkers';
import type { WorkerService } from '../workers/workers.service';
import {
  decideClusterAction,
  deriveRouteBehavioralHints,
  detectAnomalies,
  matchKnownSignature,
  type AnomalyCluster,
  type AnomalyWindow,
  type InvariantResult,
  type KnownSignature,
  type ProbeValue,
  type RouteBehavioralHints,
  type WindowEvent,
} from './anomalyHeuristics';
import { maskRequestText } from './requestExcerpt';
import type { AnomalyClusterRecord, AnomalyClustersRepository } from './anomalyClusters.repository';
import { resolveRouteFiles, runTriage, verdictToHypothesis, type TriageVerdict } from './triage';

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
  openRuntimeIncident(
    ctx: RequestContext,
    input: { target: SecurityTargetRecord; cluster: AnomalyCluster; verdict: TriageVerdict; files: string[] },
  ): Promise<string>;
}

export type ClusterOutcome =
  | 'attached'
  | 'tracked_open_incident'
  | 'tracked_rate_limited'
  | 'triage_unavailable'
  | 'triaged'
  | 'needs_human'
  | 'incident_opened';

function systemCtx(orgId: string, cluster: AnomalyCluster): RequestContext {
  return { orgId, actorId: 'system:anomaly-monitor', correlationId: `anomaly_${cluster.key}`.slice(0, 200) };
}

export function createAnomalyService(deps: AnomalyServiceDeps) {
  return {
    /**
     * Flow C decision per cluster: known signature -> attach; open incident for the key -> track;
     * else triage (at most once per key per hour); `likely_attack` with a resolvable route -> one
     * runtime incident carrying an AuditHypothesis.
     */
    async processClusters(
      target: SecurityTargetRecord,
      clusters: readonly AnomalyCluster[],
      events: readonly WindowEvent[],
    ): Promise<{ key: string; outcome: ClusterOutcome; incidentId?: string }[]> {
      const known = await deps.knownSignatures(target.orgId, target.targetId);
      const results: { key: string; outcome: ClusterOutcome; incidentId?: string }[] = [];
      for (const cluster of clusters) {
        const ctx = systemCtx(target.orgId, cluster);
        const nowIso = deps.clock.now().toISOString();
        const previous = await deps.repo.getByKey(target.orgId, cluster.key);
        const status = previous?.incidentId ? await deps.incidentStatus(ctx, previous.incidentId) : null;
        const action = decideClusterAction({
          matchedIncidentId: matchKnownSignature(cluster, events, known),
          state: previous
            ? { incidentId: previous.incidentId, incidentOpen: status !== null && !isTerminalIncidentStatus(status), lastTriagedAt: previous.lastTriagedAt }
            : null,
          nowMs: deps.clock.now().getTime(),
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

        // Stamp the attempt first: a failing or denied analyst still counts against the hourly budget.
        await deps.repo.update(target.orgId, record.id, { lastTriagedAt: nowIso, nowIso });
        const verdict = await deps.triage(ctx, record, cluster, events.filter((e) => cluster.sampleEventIds.includes(e.id)));
        if (!verdict) {
          await deps.repo.update(target.orgId, record.id, { status: 'triage_unavailable', nowIso });
          results.push({ key: cluster.key, outcome: 'triage_unavailable' });
          continue;
        }
        const triageJson = JSON.stringify(verdict);
        if (verdict.label !== 'likely_attack') {
          await deps.repo.update(target.orgId, record.id, { status: 'triaged', triageLabel: verdict.label, triageJson, nowIso });
          results.push({ key: cluster.key, outcome: 'triaged' });
          continue;
        }
        const files = await deps.routeFiles(target, cluster);
        if (files.length === 0) {
          // No handler file to anchor a hypothesis on: a human decides, nothing is invented.
          await deps.repo.update(target.orgId, record.id, { status: 'needs_human', triageLabel: verdict.label, triageJson, nowIso });
          results.push({ key: cluster.key, outcome: 'needs_human' });
          continue;
        }
        const incidentId = await deps.openRuntimeIncident(ctx, { target, cluster, verdict, files });
        await deps.repo.update(target.orgId, record.id, {
          status: 'incident_opened',
          triageLabel: verdict.label,
          triageJson,
          incidentId,
          nowIso,
        });
        results.push({ key: cluster.key, outcome: 'incident_opened', incidentId });
      }
      return results;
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
  fixturesRoot: string;
  worktreesRoot: string;
  fetchImpl?: typeof fetch;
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

export function createAnomalyPorts(deps: AnomalyJobDeps): AnomalyServiceDeps {
  const fetchImpl = deps.fetchImpl ?? fetch;
  return {
    repo: deps.repo,
    clock: deps.clock,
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
        const resolved = await deps.resolveWorkerModel(ctx.orgId, analyst.runtimeBindingRef);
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
            description: 'Query the target security code graph (overview, attack_paths, middleware_chain, shared_state, sibling_handlers).',
            inputSchema: z.object({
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
              ]),
              filter: z.string().trim().min(1).max(200).optional(),
              limit: z.number().int().min(1).max(50).optional(),
            }),
            execute: async (input) => {
              await enforceWorkerGate(gateBaseCtx, {
                actionScope: 'workspace:files:read',
                resourceScope: `workspace:${deps.worktreesRoot.replace(/\/+$/, '')}/${target.targetId}`,
                targetType: 'security_target',
                targetId: target.targetId,
              });
              try {
                const root = resolveContainedPath(deps.fixturesRoot, target.targetId, {
                  mustExist: true,
                  allowRoot: false,
                });
                const graph = buildSecurityCodeGraph({
                  workspaceRoot: root,
                  targetId: target.targetId,
                  auditScope: 'full_service',
                });
                return redactor.redactObject(
                  querySecurityCodeGraph(graph, {
                    query: input.query as Exclude<CodeGraphQueryMode, 'dependency_reachability'>,
                    filter: input.filter,
                    limit: input.limit,
                  }),
                );
              } catch {
                return { status: 'not_available' as const };
              }
            },
          }) as SecurityToolSet['query_code_graph'],
        };
        // Cost rows are incident-scoped (cost_records.incident_id), so pre-incident triage is not costed.
        return await runTriage(resolved.model, cluster, samples, {
          callSettings: resolved.callSettings,
          tools: triageTools,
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
        const root = resolveContainedPath(deps.fixturesRoot, target.targetId, { mustExist: true, allowRoot: false });
        const graph = buildSecurityCodeGraph({ workspaceRoot: root, targetId: target.targetId, auditScope: 'full_service' });
        // The violated route first, then the writes that may have caused it.
        const routes = [{ method: cluster.method, path: cluster.path }, ...(cluster.evidence.suspectWrites ?? [])];
        return [...new Set(routes.flatMap((route) => resolveRouteFiles(graph, route.method, route.path)))].slice(0, 20);
      } catch {
        return [];
      }
    },
    async openRuntimeIncident(ctx, { target, cluster, verdict, files }) {
      const hypothesis = verdictToHypothesis(cluster, verdict, files);
      const arbiter = await ensureCoreWorker(deps.workers, ctx, 'arbiter', target.ownerPrincipalId, { workspaceRoot: deps.worktreesRoot });
      const incident = await deps.incidents.open(ctx, {
        source: 'runtime',
        workerId: arbiter.id,
        targetId: target.targetId,
        accountableHumanId: target.ownerPrincipalId,
        severity: hypothesis.severity,
        title: `[RUNTIME] ${hypothesis.title}`.slice(0, 240),
      });
      await deps.incidents.patchDetail(ctx, incident.id, { hypothesis });
      await deps.incidents.emitEvent(ctx, incident.id, 'RUNTIME_DETECTION', {
        clusterKey: cluster.key,
        kind: cluster.kind,
        path: cluster.path,
        eventCount: cluster.eventCount,
        triageLabel: verdict.label,
        rationale: verdict.rationale,
      });
      deps.pipeline.enqueue(ctx.orgId, incident.id);
      return incident.id;
    },
  };
}

type GraphHintsCache = Map<string, { expiresAtMs: number; hints: RouteBehavioralHints | undefined }>;

function loadGraphHints(
  deps: AnomalyJobDeps,
  target: SecurityTargetRecord,
  cache: GraphHintsCache,
): RouteBehavioralHints | undefined {
  const cacheKey = `${deps.fixturesRoot}\u0000${target.orgId}\u0000${target.targetId}`;
  const nowMs = deps.clock.now().getTime();
  const cached = cache.get(cacheKey);
  if (cached && nowMs < cached.expiresAtMs) {
    return cached.hints;
  }
  let hints: RouteBehavioralHints | undefined;
  try {
    const root = resolveContainedPath(deps.fixturesRoot, target.targetId, {
      mustExist: true,
      allowRoot: false,
    });
    const graph = buildSecurityCodeGraph({
      workspaceRoot: root,
      targetId: target.targetId,
      auditScope: 'full_service',
      sourceRoots: target.manifest.sourceRoots,
      envFile: target.manifest.runtime.envFile,
    });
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
  const graphHints = loadGraphHints(deps, target, graphHintsCache);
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
