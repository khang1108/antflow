import { and, asc, desc, eq, gte, inArray } from 'drizzle-orm';
import type { ReasoningEffort } from '../../../contracts/reasoningEffort';
import { z } from 'zod';
import type { Clock } from '../../../core/security';
import type { DatabaseClient } from '../../../db/client';
import {
  anomalyClusters,
  approvalRequests,
  assignments,
  auditEvents,
  auditRuns,
  campaignAgentRuns,
  campaigns,
  containmentActions,
  costRecords,
  digitalWorkers,
  engagementRounds,
  rollouts,
  runtimeEvents,
  securityAdvisories,
  securityIncidents,
  securityTargets,
  threatBulletins,
  trafficEvents,
  trustReports,
  watchdogConfigs,
  workSessions,
} from '../../../db/schema';
import {
  canaryConfigSchema,
  gatewayRuleSchema,
  verificationCheckIdSchema,
  verificationCheckResultSchema,
  type VerificationCheckId,
} from '../../../contracts/incident';
import { createSecretRedactor } from '../../../engine/guardrails/secretRedactor';
import type { GatewayControl } from '../../../shield/gateway/gatewayControl';
import { TERMINAL_INCIDENT_STATUSES } from '../../incident/incidents.stateMachine';
import { ACTIVE_ROLLOUT_STATUSES } from '../../../shield/rollouts/rollouts.stateMachine';
import { CORE_WORKER_PROFILES, type CoreWorkerSlug } from '../../../workforce/registry';
import { loadAllAgentDefinitions } from '../../../workforce/harness/definitions/agents';
import {
  telemetryDashboardQuerySchema,
  telemetryDashboardResponseSchema,
  type TelemetryDashboardQuery,
  type TelemetryDashboardResponse,
  type TelemetryWindow,
} from './telemetry.schemas';

export interface TelemetryServiceDeps {
  dbClient: DatabaseClient;
  gateway: GatewayControl;
  clock: Clock;
  watchdogEnabled: boolean;
  anomalyEnabled: boolean;
  maxConcurrentSandboxes: number;
}

interface WindowSpec {
  windowSeconds: number;
  bucketSeconds: number;
  bucketCount: number;
}

const WINDOW_SPECS: Readonly<Record<TelemetryWindow, WindowSpec>> = {
  '15m': { windowSeconds: 900, bucketSeconds: 60, bucketCount: 15 },
  '1h': { windowSeconds: 3600, bucketSeconds: 300, bucketCount: 12 },
  '24h': { windowSeconds: 86400, bucketSeconds: 3600, bucketCount: 24 },
  '7d': { windowSeconds: 604800, bucketSeconds: 21600, bucketCount: 28 },
  '30d': { windowSeconds: 2592000, bucketSeconds: 86400, bucketCount: 30 },
};

const INDUSTRY_BENCHMARK_DAYS = 43;
const EXPIRING_CONTAINMENT_HORIZON_MS = 2 * 60 * 60 * 1000;
const RPS_LOOKBACK_MS = 60 * 1000;
const MAX_RECENT_ROLLOUTS = 20;
const MAX_OPEN_CLUSTERS = 50;
const MAX_PENDING_APPROVALS = 20;
const MAX_M1_SERIES_POINTS = 12;
const MAX_LIVE_FEED = 50;
const MAX_RECENT_OPERATIONS = 8;
const MAX_OPERATION_WORKERS = 4;

const INCIDENT_PROGRESS_PCT: Readonly<Record<string, number>> = {
  resolved: 100,
  not_affected: 100,
  not_reachable: 100,
  not_exploitable: 100,
  unsupported_runtime: 100,
  pr_opened: 90,
  awaiting_approval: 85,
  rolling_out: 75,
  escalated: 65,
  contained_remediating: 60,
  inconclusive: 50,
  failed: 50,
  cancelled: 50,
  exploiting: 40,
  triaging: 25,
  received: 15,
};
const DEFAULT_INCIDENT_PROGRESS_PCT = 20;

const FALLBACK_WORKER_BY_SOURCE: Readonly<Record<'cve' | 'audit' | 'runtime', readonly string[]>> = {
  cve: ['threat-intel-analyst'],
  audit: ['recon-threat-modeler'],
  runtime: ['triage-hunt-analyst'],
};

const FUNNEL_FILTERED_NOISE = new Set([
  'not_affected',
  'not_reachable',
  'not_exploitable',
  'unsupported_runtime',
]);
const FUNNEL_ACTIVE_INVESTIGATION = new Set(['received', 'triaging', 'exploiting']);
const FUNNEL_CONTAINED_OR_CANARY = new Set(['contained_remediating', 'rolling_out']);
const FUNNEL_AWAITING_OR_PR = new Set(['awaiting_approval', 'pr_opened']);
const FUNNEL_ESCALATED_OR_FAILED = new Set(['escalated', 'failed', 'cancelled']);

const OPEN_CLUSTER_STATUSES = new Set(['open', 'needs_human', 'triage_unavailable']);

const PROFILE_BY_ROLE_TITLE = new Map(
  CORE_WORKER_PROFILES.map((profile, index) => [profile.roleTitle, { profile, order: index }]),
);

const ROLE_TO_SLUG: Readonly<Record<string, CoreWorkerSlug>> = {
  'threat-intel-analyst': 'threat-intel-analyst',
  intel: 'threat-intel-analyst',
  'triage-hunt-analyst': 'triage-hunt-analyst',
  triage: 'triage-hunt-analyst',
  'recon-threat-modeler': 'recon-threat-modeler',
  recon: 'recon-threat-modeler',
  arbiter: 'arbiter',
  'patch-verification': 'arbiter',
  // Legacy cost records written before design §9 replaced the Trust Gate.
  'trust-gate': 'security-gatekeeper',
  'security-gatekeeper': 'security-gatekeeper',
  gatekeeper: 'security-gatekeeper',
  'red-team-verifier': 'red-team-verifier',
  red: 'red-team-verifier',
  'patch-engineer': 'patch-engineer',
  'blue-team-engineer': 'patch-engineer',
  blue: 'patch-engineer',
  'containment-officer': 'containment-officer',
  containment: 'containment-officer',
};

/**
 * Campaign usage is recorded under the agent name (`idor-hunter`, `red-lead`, ...). Each agent
 * belongs to one owner worker (`owner_worker` = role title), so cost rolls up to that worker.
 */
let agentOwnerSlugCache: ReadonlyMap<string, string> | null = null;
function agentOwnerSlugs(): ReadonlyMap<string, string> {
  if (agentOwnerSlugCache) return agentOwnerSlugCache;
  const map = new Map<string, string>();
  try {
    for (const [name, def] of loadAllAgentDefinitions()) {
      const match = PROFILE_BY_ROLE_TITLE.get(def.frontmatter.owner_worker);
      if (match) map.set(name, match.profile.slug);
    }
  } catch {
    // Definitions are validated at boot; telemetry never fails because of them.
  }
  agentOwnerSlugCache = map;
  return map;
}

function slugForRole(role: string): string {
  return ROLE_TO_SLUG[role] ?? agentOwnerSlugs().get(role) ?? role;
}

const DISPLAY_ACTOR_BY_ROLE: Readonly<Record<string, string>> = {
  'threat-intel-analyst': 'Threat Intel Analyst',
  intel: 'Threat Intel Analyst',
  'triage-hunt-analyst': 'Triage & Hunt Analyst',
  triage: 'Triage & Hunt Analyst',
  'recon-threat-modeler': 'Recon & Threat Modeler',
  recon: 'Recon & Threat Modeler',
  arbiter: 'Arbiter',
  'patch-verification': 'Patch verification',
  'trust-gate': 'Trust Gate (legacy)',
  'security-gatekeeper': 'Security Gatekeeper',
  gatekeeper: 'Security Gatekeeper',
  'red-team-verifier': 'Red Team Operator',
  red: 'Red Team Operator',
  'patch-engineer': 'Blue Team Engineer',
  'blue-team-engineer': 'Blue Team Engineer',
  blue: 'Blue Team Engineer',
  'containment-officer': 'Containment Officer',
  containment: 'Containment Officer',
};

const IGNORED_FEED_EVENTS = new Set(['COST_RECORDED', 'AGENT_ATTEMPT_TRACE']);

const stringArraySchema = z.array(z.string());
const gatesArraySchema = z.array(verificationCheckResultSchema);
const recordSchema = z.record(z.string(), z.unknown());

function parseJsonWith<T>(raw: string | null | undefined, schema: z.ZodType<T>, fallback: T): T {
  if (!raw) return fallback;
  try {
    const parsed = schema.safeParse(JSON.parse(raw) as unknown);
    return parsed.success ? parsed.data : fallback;
  } catch {
    return fallback;
  }
}

function inWindow(iso: string | null | undefined, startMs: number, endMs: number): boolean {
  if (!iso) return false;
  const ts = Date.parse(iso);
  return Number.isFinite(ts) && ts >= startMs && ts <= endMs;
}

function msBetween(fromIso: string, toIso: string | null | undefined): number | null {
  if (!toIso) return null;
  const from = Date.parse(fromIso);
  const to = Date.parse(toIso);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  return Math.max(0, to - from);
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function pct(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return Math.min(100, Math.max(0, round1((numerator / denominator) * 100)));
}

function toBucketIndex(
  iso: string,
  windowStartMs: number,
  bucketMs: number,
  bucketCount: number,
): number | null {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return null;
  return Math.min(bucketCount - 1, Math.max(0, Math.floor((ts - windowStartMs) / bucketMs)));
}

function workerSlugAndEffort(roleTitle: string): {
  slug: string;
  effort: ReasoningEffort | 'deterministic';
  order: number;
} {
  const match = PROFILE_BY_ROLE_TITLE.get(roleTitle);
  if (match) {
    const effort = match.profile.slug === 'arbiter' ? 'deterministic' : match.profile.defaultEffort;
    return { slug: match.profile.slug, effort, order: match.order };
  }
  const fallbackSlug = roleTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return { slug: fallbackSlug || 'worker', effort: 'low', order: Number.MAX_SAFE_INTEGER };
}

function summarizeRule(ruleJson: string, fallbackKind: string): string {
  try {
    const parsed = gatewayRuleSchema.safeParse(JSON.parse(ruleJson) as unknown);
    if (!parsed.success) return fallbackKind;
    const rule = parsed.data;
    return `${rule.method ?? 'ANY'} ${rule.path} — ${rule.description}`;
  } catch {
    return fallbackKind;
  }
}

function extractCurrentWeightPct(canaryJson: string, currentStep: number | null): number | null {
  if (currentStep === null || currentStep < 0) return null;
  try {
    const parsed = canaryConfigSchema.safeParse(JSON.parse(canaryJson) as unknown);
    if (!parsed.success) return null;
    return parsed.data.steps[currentStep] ?? null;
  } catch {
    return null;
  }
}

function payloadStr(payload: Record<string, unknown>, key: string): string | null {
  const val = payload[key];
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : null;
}

type FeedCategory = TelemetryDashboardResponse['liveFeed'][number]['category'];
type FeedTone = TelemetryDashboardResponse['liveFeed'][number]['tone'];

function classifyRuntimeEvent(
  eventType: string,
  origin: string,
  payload: Record<string, unknown>,
): { category: FeedCategory; tone: FeedTone; actorLabel: string; headline: string; detail: string | null } {
  const roleKey = payloadStr(payload, 'role');
  const actorLabel =
    (roleKey ? DISPLAY_ACTOR_BY_ROLE[roleKey] ?? roleKey : null) ??
    (origin.trim() || 'AntFlow');

  let category: FeedCategory = 'pipeline';
  if (
    eventType === 'EXPLOIT_CONFIRMED' ||
    eventType === 'IMPACT_ORACLE_FROZEN' ||
    eventType === 'REMEDIATION_PLAN_READY' ||
    eventType === 'ENGAGEMENT_ROUND_STARTED' ||
    eventType === 'ROUND_BYPASSED' ||
    eventType === 'ROUND_HELD' ||
    eventType === 'FINAL_VERIFICATION_RESULT' ||
    eventType === 'TRUST_GATE_RESULT' ||
    eventType === 'CHANGE_CLASSIFIED' ||
    eventType === 'HYPOTHESIS_VERIFIED' ||
    eventType === 'PATCH_GENERATED' ||
    eventType === 'DUAL_ORACLE_RESULT'
  ) {
    category = 'adversarial';
  } else if (
    eventType.startsWith('CONTAINMENT_') ||
    eventType.startsWith('ROLLOUT_') ||
    eventType === 'DETECTION_RULE_CREATED' ||
    eventType === 'HUNT_COMPLETED' ||
    eventType === 'RUNTIME_DETECTION'
  ) {
    category = 'gateway_canary';
  } else if (
    eventType === 'APPROVAL_REQUIRED' ||
    eventType === 'DRAFT_PR_CREATED' ||
    eventType === 'DRAFT_PR_AUTO_OPENED' ||
    eventType === 'PR_MERGED'
  ) {
    category = 'iam_governance';
  }

  let tone: FeedTone = 'neutral';
  if (
    eventType === 'ROUND_HELD' ||
    eventType === 'ROLLOUT_PASSED' ||
    eventType === 'INCIDENT_RESOLVED' ||
    eventType === 'PR_MERGED' ||
    eventType === 'DRAFT_PR_CREATED' ||
    eventType === 'DRAFT_PR_AUTO_OPENED' ||
    (eventType === 'TRUST_GATE_RESULT' && payload.verdict === 'verified')
  ) {
    tone = 'success';
  } else if (
    eventType === 'EXPLOIT_CONFIRMED' ||
    eventType === 'ROUND_BYPASSED' ||
    eventType === 'APPROVAL_REQUIRED' ||
    eventType === 'CONTAINMENT_ACTIVATED' ||
    eventType === 'RUNTIME_DETECTION'
  ) {
    tone = 'warning';
  } else if (
    eventType === 'AUDIT_FAILED' ||
    eventType === 'ROLLOUT_ROLLED_BACK' ||
    eventType === 'INCIDENT_ESCALATED' ||
    eventType === 'NOTIFICATION_SENT_FAILED' ||
    (eventType === 'TRUST_GATE_RESULT' && payload.verdict !== 'verified')
  ) {
    tone = 'danger';
  }

  const reason =
    payloadStr(payload, 'reason') ??
    payloadStr(payload, 'summary') ??
    payloadStr(payload, 'path') ??
    payloadStr(payload, 'findingKey');

  const headline = eventType.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
  return { category, tone, actorLabel, headline, detail: reason };
}

function classifyAuditEvent(
  row: typeof auditEvents.$inferSelect,
  evidence: Record<string, unknown>,
  workerNameById: ReadonlyMap<string, string>,
): { tone: FeedTone; actorLabel: string; headline: string; detail: string | null } {
  const isDenied = row.outcome === 'denied';
  const tone: FeedTone = isDenied ? 'danger' : row.outcome === 'error' ? 'warning' : 'neutral';
  const actorLabel = row.workerId
    ? (workerNameById.get(row.workerId) ?? `Worker ${row.workerId}`)
    : row.actorPrincipalId;
  const headline = isDenied
    ? `IAM denied ${row.action} (${row.targetType})`
    : `${row.action} (${row.outcome})`;
  const detail =
    payloadStr(evidence, 'reason') ??
    payloadStr(evidence, 'message') ??
    (row.targetId ? `${row.targetType}: ${row.targetId}` : null);
  return { tone, actorLabel, headline, detail };
}

export function createTelemetryService(deps: TelemetryServiceDeps) {
  const redactor = createSecretRedactor();

  return {
    async getDashboard(
      orgId: string,
      rawQuery: Partial<TelemetryDashboardQuery> = {},
    ): Promise<TelemetryDashboardResponse> {
      const query = telemetryDashboardQuerySchema.parse(rawQuery);
      const windowKey = query.window;
      const spec = WINDOW_SPECS[windowKey];
      const targetFilter = query.targetId ?? null;

      const now = deps.clock.now();
      const nowMs = now.getTime();
      const nowIso = now.toISOString();
      const windowStartMs = nowMs - spec.windowSeconds * 1000;
      const windowStartIso = new Date(windowStartMs).toISOString();
      const bucketMs = spec.bucketSeconds * 1000;

      const [
        orgTargets,
        orgIncidents,
        orgWorkers,
        orgAdvisories,
        orgClusters,
        orgContainment,
        orgRollouts,
        orgApprovals,
        orgTrustReports,
        orgCostRecords,
        orgAuditRuns,
        orgTrafficEvents,
        orgAuditEvents,
        orgWatchdogRow,
        orgThreatBulletins,
      ] = await Promise.all([
        deps.dbClient.db
          .select()
          .from(securityTargets)
          .where(eq(securityTargets.orgId, orgId))
          .orderBy(asc(securityTargets.targetId)),
        deps.dbClient.db
          .select()
          .from(securityIncidents)
          .where(
            targetFilter
              ? and(eq(securityIncidents.orgId, orgId), eq(securityIncidents.targetId, targetFilter))
              : eq(securityIncidents.orgId, orgId),
          ),
        deps.dbClient.db
          .select()
          .from(digitalWorkers)
          .where(eq(digitalWorkers.orgId, orgId)),
        deps.dbClient.db
          .select({ id: securityAdvisories.id })
          .from(securityAdvisories)
          .where(eq(securityAdvisories.orgId, orgId)),
        deps.dbClient.db
          .select()
          .from(anomalyClusters)
          .where(
            targetFilter
              ? and(eq(anomalyClusters.orgId, orgId), eq(anomalyClusters.targetId, targetFilter))
              : eq(anomalyClusters.orgId, orgId),
          )
          .orderBy(desc(anomalyClusters.lastSeenAt)),
        deps.dbClient.db
          .select()
          .from(containmentActions)
          .where(
            targetFilter
              ? and(
                  eq(containmentActions.orgId, orgId),
                  eq(containmentActions.targetId, targetFilter),
                )
              : eq(containmentActions.orgId, orgId),
          )
          .orderBy(desc(containmentActions.createdAt)),
        deps.dbClient.db
          .select()
          .from(rollouts)
          .where(
            targetFilter
              ? and(eq(rollouts.orgId, orgId), eq(rollouts.targetId, targetFilter))
              : eq(rollouts.orgId, orgId),
          )
          .orderBy(desc(rollouts.startedAt)),
        deps.dbClient.db
          .select()
          .from(approvalRequests)
          .where(eq(approvalRequests.orgId, orgId)),
        deps.dbClient.db
          .select()
          .from(trustReports)
          .where(eq(trustReports.orgId, orgId)),
        deps.dbClient.db
          .select()
          .from(costRecords)
          .where(and(eq(costRecords.orgId, orgId), gte(costRecords.recordedAt, windowStartIso))),
        deps.dbClient.db
          .select()
          .from(auditRuns)
          .where(
            targetFilter
              ? and(
                  eq(auditRuns.orgId, orgId),
                  eq(auditRuns.targetId, targetFilter),
                  gte(auditRuns.startedAt, windowStartIso),
                )
              : and(eq(auditRuns.orgId, orgId), gte(auditRuns.startedAt, windowStartIso)),
          ),
        deps.dbClient.db
          .select()
          .from(trafficEvents)
          .where(
            targetFilter
              ? and(
                  eq(trafficEvents.orgId, orgId),
                  eq(trafficEvents.targetId, targetFilter),
                  gte(trafficEvents.occurredAt, windowStartIso),
                )
              : and(eq(trafficEvents.orgId, orgId), gte(trafficEvents.occurredAt, windowStartIso)),
          ),
        deps.dbClient.db
          .select()
          .from(auditEvents)
          .where(and(eq(auditEvents.orgId, orgId), gte(auditEvents.occurredAt, windowStartIso)))
          .orderBy(desc(auditEvents.occurredAt)),
        deps.dbClient.db
          .select()
          .from(watchdogConfigs)
          .where(eq(watchdogConfigs.orgId, orgId))
          .limit(1)
          .get(),
        deps.dbClient.db
          .select({ id: threatBulletins.id })
          .from(threatBulletins)
          .where(eq(threatBulletins.orgId, orgId)),
      ]);

      const orgCampaignAgentRuns = await deps.dbClient.db
        .select({
          workerId: campaignAgentRuns.workerId,
          targetId: campaigns.targetId,
          inputTokens: campaignAgentRuns.inputTokens,
          outputTokens: campaignAgentRuns.outputTokens,
          estimatedUsd: campaignAgentRuns.estimatedUsd,
          startedAt: campaignAgentRuns.startedAt,
        })
        .from(campaignAgentRuns)
        .innerJoin(campaigns, eq(campaigns.id, campaignAgentRuns.campaignId))
        .where(and(eq(campaignAgentRuns.orgId, orgId), gte(campaignAgentRuns.startedAt, windowStartIso)));

      const incidentMap = new Map(orgIncidents.map((inc) => [inc.id, inc]));
      const sessionToIncident = new Map(orgIncidents.map((inc) => [inc.sessionId, inc]));

      // Load engagement rounds for this org (needed for M4/M5 round-1 stats and 0-token checks).
      const orgRounds = await deps.dbClient.db
        .select()
        .from(engagementRounds)
        .where(eq(engagementRounds.orgId, orgId));

      // Load runtime events in window + work sessions for active incident attribution and liveFeed.
      const orgRuntimeEvents = await deps.dbClient.db
        .select()
        .from(runtimeEvents)
        .where(and(eq(runtimeEvents.orgId, orgId), gte(runtimeEvents.occurredAt, windowStartIso)))
        .orderBy(desc(runtimeEvents.occurredAt), desc(runtimeEvents.sequenceNumber));

      const nonTerminalSessionIds = orgIncidents
        .filter((inc) => !TERMINAL_INCIDENT_STATUSES.has(inc.status as Parameters<typeof TERMINAL_INCIDENT_STATUSES.has>[0]))
        .map((inc) => inc.sessionId);

      const activeWorkSessions =
        nonTerminalSessionIds.length > 0
          ? await deps.dbClient.db
              .select()
              .from(workSessions)
              .where(and(eq(workSessions.orgId, orgId), inArray(workSessions.id, nonTerminalSessionIds)))
          : [];

      // 1. Subsystems: Gateway
      const gatewayRoutes = deps.gateway.listRoutes().filter(
        (r) => r.orgId === orgId && (targetFilter === null || r.targetId === targetFilter),
      );
      const servingTargetsCount = gatewayRoutes.length;
      const canaryActiveCount = gatewayRoutes.filter(
        (r) => deps.gateway.status(orgId, r.targetId)?.candidate != null,
      ).length;

      const ruleTargetIds = new Set<string>();
      for (const route of gatewayRoutes) ruleTargetIds.add(route.targetId);
      if (targetFilter !== null) {
        ruleTargetIds.add(targetFilter);
      } else {
        for (const t of orgTargets) ruleTargetIds.add(t.targetId);
      }
      let activeBlockRulesCount = 0;
      for (const tid of ruleTargetIds) {
        activeBlockRulesCount += deps.gateway.activeRuleIds(orgId, tid).length;
      }

      // 2. Traffic Series + M2/M3 Shield + currentRps
      const bucketsData = Array.from({ length: spec.bucketCount }, (_, idx) => {
        const start = windowStartMs + idx * bucketMs;
        const end = start + bucketMs;
        return {
          bucketStart: new Date(start).toISOString(),
          bucketEnd: new Date(end).toISOString(),
          totalRequests: 0,
          legitRequests: 0,
          legitBlocked: 0,
          attackerBlocked: 0,
          attackerPassed: 0,
          error5xxCount: 0,
          latencies: [] as number[],
        };
      });

      let totalRequests = 0;
      let blockedRequests = 0;
      let attackerRequests = 0;
      let attackerBlocked = 0;
      let attackerSucceeded = 0;
      let legitRequests = 0;
      let legitBlocked = 0;
      let last60sCount = 0;

      for (const ev of orgTrafficEvents) {
        if (!inWindow(ev.occurredAt, windowStartMs, nowMs)) continue;
        const ts = Date.parse(ev.occurredAt);
        if (ts >= nowMs - RPS_LOOKBACK_MS) {
          last60sCount += 1;
        }

        const isBlocked = ev.blockedByRuleId !== null;
        const isAttacker =
          ev.demoActor === 'attacker' ||
          ev.attackSucceeded === true ||
          (ev.demoActor === null && isBlocked);
        const isLegitBlocked = ev.demoActor === 'legit' && isBlocked;

        totalRequests += 1;
        if (isBlocked) blockedRequests += 1;

        if (isAttacker) {
          attackerRequests += 1;
          if (isBlocked) attackerBlocked += 1;
          if (ev.attackSucceeded === true) attackerSucceeded += 1;
        } else {
          legitRequests += 1;
          if (isLegitBlocked) legitBlocked += 1;
        }

        const bucketIdx = Math.min(
          spec.bucketCount - 1,
          Math.max(0, Math.floor((ts - windowStartMs) / bucketMs)),
        );
        const bucket = bucketsData[bucketIdx]!;
        bucket.totalRequests += 1;
        if (isAttacker) {
          if (isBlocked) bucket.attackerBlocked += 1;
          if (ev.attackSucceeded === true) bucket.attackerPassed += 1;
        } else {
          bucket.legitRequests += 1;
          if (isLegitBlocked) bucket.legitBlocked += 1;
        }
        if (ev.status >= 500 && ev.status <= 599) {
          bucket.error5xxCount += 1;
        }
        bucket.latencies.push(ev.latencyMs);
      }

      const trafficBuckets = bucketsData.map(({ latencies, ...rest }) => {
        let p95LatencyMs: number | null = null;
        if (latencies.length > 0) {
          const sorted = [...latencies].sort((a, b) => a - b);
          const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.95) - 1));
          p95LatencyMs = sorted[idx]!;
        }
        return { ...rest, p95LatencyMs };
      });

      const currentRps = round1(last60sCount / 60);

      // Markers from containmentActions and rollouts in window
      const markers: TelemetryDashboardResponse['trafficSeries']['markers'] = [];
      for (const action of orgContainment) {
        if (action.activatedAt && inWindow(action.activatedAt, windowStartMs, nowMs)) {
          markers.push({
            id: `cta-${action.id}`,
            occurredAt: action.activatedAt,
            kind: 'containment_activated',
            label: `Containment activated (${action.targetId})`,
            incidentId: action.incidentId,
            targetId: action.targetId,
          });
        }
      }
      for (const rollout of orgRollouts) {
        if (inWindow(rollout.startedAt, windowStartMs, nowMs)) {
          markers.push({
            id: `ro-start-${rollout.id}`,
            occurredAt: rollout.startedAt,
            kind: 'canary_started',
            label: `Canary started (${rollout.targetId})`,
            incidentId: rollout.incidentId,
            targetId: rollout.targetId,
          });
        }
        const endedAt = rollout.endedAt ?? rollout.updatedAt;
        if (rollout.status === 'rolled_back' && inWindow(endedAt, windowStartMs, nowMs)) {
          markers.push({
            id: `ro-rb-${rollout.id}`,
            occurredAt: endedAt,
            kind: 'canary_rolled_back',
            label: `Canary rolled back (${rollout.targetId})`,
            incidentId: rollout.incidentId,
            targetId: rollout.targetId,
          });
        }
        const passedAt = rollout.passedAt ?? rollout.endedAt ?? rollout.updatedAt;
        if (rollout.status === 'passed' && inWindow(passedAt, windowStartMs, nowMs)) {
          markers.push({
            id: `ro-pass-${rollout.id}`,
            occurredAt: passedAt,
            kind: 'canary_passed',
            label: `Canary passed (${rollout.targetId})`,
            incidentId: rollout.incidentId,
            targetId: rollout.targetId,
          });
        }
      }
      markers.sort((a, b) => (a.occurredAt < b.occurredAt ? -1 : a.occurredAt > b.occurredAt ? 1 : 0));

      // 3. Containment & Alerts
      const activeContainments = orgContainment.filter((a) => {
        if (a.status !== 'active') return false;
        const exp = Date.parse(a.expiresAt);
        return Number.isFinite(exp) && exp > nowMs;
      });
      const pendingContainments = orgContainment.filter((a) => {
        if (a.status !== 'pending_approval') return false;
        const exp = Date.parse(a.expiresAt);
        return Number.isFinite(exp) && exp > nowMs;
      });
      const expiringContainmentCount = activeContainments.filter((a) => {
        const exp = Date.parse(a.expiresAt);
        return exp <= nowMs + EXPIRING_CONTAINMENT_HORIZON_MS;
      }).length;

      const filteredPendingApprovals = orgApprovals.filter((a) => {
        if (a.status !== 'pending' || a.scope === 'gateway_containment') return false;
        const exp = Date.parse(a.expiresAt);
        if (!Number.isFinite(exp) || exp <= nowMs) return false;
        if (targetFilter !== null) {
          const parsedResource = parseJsonWith(a.resource, recordSchema, {});
          const resourceIncidentId = payloadStr(parsedResource, 'incidentId');
          const matchedIncident =
            (resourceIncidentId ? incidentMap.get(resourceIncidentId) : undefined) ??
            sessionToIncident.get(a.sessionId);
          if (!matchedIncident) return false;
        }
        return true;
      });
      const pendingApprovalsCount = filteredPendingApprovals.length;

      const escalatedIncidentsCount = orgIncidents.filter((i) => i.status === 'escalated').length;
      const activeRolloutsCount = orgRollouts.filter((r) =>
        ACTIVE_ROLLOUT_STATUSES.has(r.status as Parameters<typeof ACTIVE_ROLLOUT_STATUSES.has>[0]),
      ).length;

      // 4. Incidents in window -> M1 Exposure & Pipeline Funnel
      const incidentsInWindow = orgIncidents.filter((i) => inWindow(i.openedAt, windowStartMs, nowMs));
      const openIncidentsCount = orgIncidents.filter(
        (i) => !TERMINAL_INCIDENT_STATUSES.has(i.status as Parameters<typeof TERMINAL_INCIDENT_STATUSES.has>[0]),
      ).length;

      // Index containment activatedAt and verified trustReport createdAt by incidentId
      const earliestContainmentByIncident = new Map<string, string>();
      for (const action of orgContainment) {
        if (!action.activatedAt) continue;
        const prev = earliestContainmentByIncident.get(action.incidentId);
        if (!prev || action.activatedAt < prev) {
          earliestContainmentByIncident.set(action.incidentId, action.activatedAt);
        }
      }

      const earliestVerifiedTrustByIncident = new Map<string, string>();
      for (const report of orgTrustReports) {
        if (report.verdict !== 'verified') continue;
        const prev = earliestVerifiedTrustByIncident.get(report.incidentId);
        if (!prev || report.createdAt < prev) {
          earliestVerifiedTrustByIncident.set(report.incidentId, report.createdAt);
        }
      }

      const toContainmentLatencies: number[] = [];
      const m1ContainmentPoints: Array<{ openedAt: string; id: string; ms: number }> = [];
      const toVerifiedFixLatencies: number[] = [];
      const toProtectedLatencies: number[] = [];

      const bySource = { cve: 0, audit: 0, runtime: 0 };
      const stages = {
        totalIntake: incidentsInWindow.length,
        filteredNoise: 0,
        activeInvestigation: 0,
        containedOrCanary: 0,
        awaitingHumanOrPrOpen: 0,
        resolved: 0,
        inconclusive: 0,
        escalatedOrFailed: 0,
      };

      for (const inc of incidentsInWindow) {
        const cMs = msBetween(inc.openedAt, earliestContainmentByIncident.get(inc.id));
        if (cMs !== null) {
          toContainmentLatencies.push(cMs);
          m1ContainmentPoints.push({ openedAt: inc.openedAt, id: inc.id, ms: cMs });
        }

        const vMs = msBetween(inc.openedAt, earliestVerifiedTrustByIncident.get(inc.id));
        if (vMs !== null) toVerifiedFixLatencies.push(vMs);

        if (inc.status === 'resolved') {
          const pMs = msBetween(inc.openedAt, inc.closedAt);
          if (pMs !== null) toProtectedLatencies.push(pMs);
        }

        if (inc.source === 'cve') bySource.cve += 1;
        else if (inc.source === 'audit') bySource.audit += 1;
        else if (inc.source === 'runtime') bySource.runtime += 1;

        if (FUNNEL_FILTERED_NOISE.has(inc.status)) stages.filteredNoise += 1;
        else if (FUNNEL_ACTIVE_INVESTIGATION.has(inc.status)) stages.activeInvestigation += 1;
        else if (FUNNEL_CONTAINED_OR_CANARY.has(inc.status)) stages.containedOrCanary += 1;
        else if (FUNNEL_AWAITING_OR_PR.has(inc.status)) stages.awaitingHumanOrPrOpen += 1;
        else if (inc.status === 'resolved') stages.resolved += 1;
        else if (inc.status === 'inconclusive') stages.inconclusive += 1;
        else if (FUNNEL_ESCALATED_OR_FAILED.has(inc.status)) stages.escalatedOrFailed += 1;
      }

      const m1ContainmentMs = m1ContainmentPoints
        .sort((a, b) =>
          a.openedAt < b.openedAt
            ? -1
            : a.openedAt > b.openedAt
              ? 1
              : a.id < b.id
                ? -1
                : a.id > b.id
                  ? 1
                  : 0,
        )
        .slice(-MAX_M1_SERIES_POINTS)
        .map((point) => point.ms);

      // 5. M4/M5 Trust & Engagement
      const trustInWindow = orgTrustReports.filter(
        (r) => inWindow(r.createdAt, windowStartMs, nowMs) && incidentMap.has(r.incidentId),
      );
      const totalTrustEvaluations = trustInWindow.length;
      const verifiedTrustReports = trustInWindow.filter((r) => r.verdict === 'verified');
      const verifiedCount = verifiedTrustReports.length;
      const rejectedCount = totalTrustEvaluations - verifiedCount;
      const checkRejections: Record<VerificationCheckId, number> = { tests: 0, judge_fixed: 0, integrity: 0 };
      const trustBucketStats = Array.from({ length: spec.bucketCount }, () => ({
        total: 0,
        verified: 0,
      }));
      for (const report of trustInWindow) {
        const bucketIdx = toBucketIndex(report.createdAt, windowStartMs, bucketMs, spec.bucketCount);
        if (bucketIdx !== null) {
          const bucket = trustBucketStats[bucketIdx]!;
          bucket.total += 1;
          if (report.verdict === 'verified') {
            bucket.verified += 1;
          }
        }
        const gates = parseJsonWith(report.gatesJson, gatesArraySchema, []);
        for (const gate of gates) {
          const id = verificationCheckIdSchema.safeParse(gate.id);
          if (!gate.passed && id.success) checkRejections[id.data] += 1;
        }
      }
      const m4TrustPassRatePct: number[] = [];
      for (const bucket of trustBucketStats) {
        if (bucket.total > 0) {
          const rate = pct(bucket.verified, bucket.total);
          if (rate !== null) m4TrustPassRatePct.push(rate);
        }
      }

      const round1InWindow = orgRounds.filter(
        (r) =>
          r.roundNumber === 1 &&
          inWindow(r.startedAt, windowStartMs, nowMs) &&
          incidentMap.has(r.incidentId),
      );
      const round1FindingsCount = round1InWindow.length;
      const round1BypassedCount = round1InWindow.filter((r) => r.status === 'bypassed').length;

      // 6. M6 Rollout
      const rolloutsInWindow = orgRollouts.filter((r) => inWindow(r.startedAt, windowStartMs, nowMs));
      const rolledBackLatencies = rolloutsInWindow
        .filter((r) => r.status === 'rolled_back' && r.rollbackLatencyMs !== null)
        .map((r) => r.rollbackLatencyMs!);

      // 7. M7/M8 Operations + Sandbox + Workforce Telemetry
      const filteredCostRecords = orgCostRecords.filter(
        (c) => inWindow(c.recordedAt, windowStartMs, nowMs) && incidentMap.has(c.incidentId),
      );

      let totalInputTokens = 0;
      let totalOutputTokens = 0;
      let totalEstimatedUsd = 0;
      let totalSandboxRuns = 0;
      let totalSandboxMs = 0;
      const costIncidentIds = new Set<string>();
      const spendBucketsRaw = new Array<number>(spec.bucketCount).fill(0);

      const workerStatsBySlug = new Map<
        string,
        {
          inputTokens: number;
          outputTokens: number;
          estimatedUsd: number;
          sandboxRuns: number;
          sandboxMs: number;
        }
      >();
      const addWorkerCost = (
        slug: string,
        delta: {
          inputTokens: number;
          outputTokens: number;
          estimatedUsd: number;
          sandboxRuns: number;
          sandboxMs: number;
        },
      ) => {
        const cur = workerStatsBySlug.get(slug) ?? {
          inputTokens: 0,
          outputTokens: 0,
          estimatedUsd: 0,
          sandboxRuns: 0,
          sandboxMs: 0,
        };
        cur.inputTokens += delta.inputTokens;
        cur.outputTokens += delta.outputTokens;
        cur.estimatedUsd += delta.estimatedUsd;
        cur.sandboxRuns += delta.sandboxRuns;
        cur.sandboxMs += delta.sandboxMs;
        workerStatsBySlug.set(slug, cur);
      };

      for (const cost of filteredCostRecords) {
        totalInputTokens += cost.inputTokens;
        totalOutputTokens += cost.outputTokens;
        totalEstimatedUsd += cost.estimatedUsd;
        totalSandboxRuns += cost.sandboxRuns;
        totalSandboxMs += cost.sandboxMs;
        costIncidentIds.add(cost.incidentId);

        const costBucketIdx = toBucketIndex(
          cost.recordedAt,
          windowStartMs,
          bucketMs,
          spec.bucketCount,
        );
        if (costBucketIdx !== null) {
          spendBucketsRaw[costBucketIdx] =
            spendBucketsRaw[costBucketIdx]! + Math.max(0, cost.estimatedUsd);
        }

        const mappedSlug = slugForRole(cost.role);
        addWorkerCost(mappedSlug, {
          inputTokens: cost.inputTokens,
          outputTokens: cost.outputTokens,
          estimatedUsd: cost.estimatedUsd,
          sandboxRuns: cost.sandboxRuns,
          sandboxMs: cost.sandboxMs,
        });
      }

      const workerSlugById = new Map(orgWorkers.map((w) => [w.id, workerSlugAndEffort(w.roleTitle).slug]));

      // Only sum audit_runs when incidentIdsJson is empty (non-empty already wrote cost_records).
      for (const run of orgAuditRuns) {
        if (!inWindow(run.startedAt, windowStartMs, nowMs)) continue;
        const incidentIds = parseJsonWith(run.incidentIdsJson, stringArraySchema, []);
        if (incidentIds.length > 0) continue;
        const usd = run.estimatedUsd ?? 0;
        totalInputTokens += run.inputTokens;
        totalOutputTokens += run.outputTokens;
        totalEstimatedUsd += usd;

        const runBucketIdx = toBucketIndex(run.startedAt, windowStartMs, bucketMs, spec.bucketCount);
        if (runBucketIdx !== null) {
          spendBucketsRaw[runBucketIdx] = spendBucketsRaw[runBucketIdx]! + Math.max(0, usd);
        }

        // No incident → no cost_records. Attribute to the owner workers of the campaign agent runs
        // recorded for this target during the audit; whatever is left (red-lead, advisory chain
        // agents outside the campaign runner) stays with Recon, which leads the audit.
        const runEndIso = run.completedAt ?? nowIso;
        let leftIn = run.inputTokens;
        let leftOut = run.outputTokens;
        let leftUsd = usd;
        for (const agentRun of orgCampaignAgentRuns) {
          if (agentRun.targetId !== run.targetId) continue;
          if (agentRun.startedAt < run.startedAt || agentRun.startedAt > runEndIso) continue;
          const owner = workerSlugById.get(agentRun.workerId);
          if (!owner) continue;
          const inTok = Math.min(leftIn, agentRun.inputTokens);
          const outTok = Math.min(leftOut, agentRun.outputTokens);
          const agentUsd = Math.min(leftUsd, agentRun.estimatedUsd ?? 0);
          leftIn -= inTok;
          leftOut -= outTok;
          leftUsd -= agentUsd;
          addWorkerCost(owner, { inputTokens: inTok, outputTokens: outTok, estimatedUsd: agentUsd, sandboxRuns: 0, sandboxMs: 0 });
        }
        if (leftIn > 0 || leftOut > 0 || leftUsd > 0) {
          addWorkerCost('recon-threat-modeler', {
            inputTokens: leftIn,
            outputTokens: leftOut,
            estimatedUsd: leftUsd,
            sandboxRuns: 0,
            sandboxMs: 0,
          });
        }
      }

      const m7SpendUsd = spendBucketsRaw.map((usd) => round6(Math.max(0, usd)));

      totalEstimatedUsd = round6(totalEstimatedUsd);
      const costIncidentDenom =
        incidentsInWindow.length > 0 ? incidentsInWindow.length : costIncidentIds.size;
      const avgUsdPerIncident =
        costIncidentDenom > 0 ? round6(totalEstimatedUsd / costIncidentDenom) : null;

      // Deterministic 0-token fixes: verified trust reports with ZERO engagement_rounds rows for findingId
      const findingsWithRounds = new Set(orgRounds.map((r) => r.findingId));
      const verifiedFindingIds = new Set(verifiedTrustReports.map((r) => r.findingId));
      let deterministicZeroTokenFixes = 0;
      for (const findingId of verifiedFindingIds) {
        if (!findingsWithRounds.has(findingId)) {
          deterministicZeroTokenFixes += 1;
        }
      }

      // Audit events in window: IAM denials + live feed items
      const filteredAuditEvents = orgAuditEvents.filter((ev) => {
        if (!inWindow(ev.occurredAt, windowStartMs, nowMs)) return false;
        if (targetFilter === null) return true;
        if (ev.targetId === targetFilter || incidentMap.has(ev.targetId)) return true;
        const evidence = parseJsonWith(ev.evidenceJson, recordSchema, {});
        const evTargetId = payloadStr(evidence, 'targetId');
        const evIncidentId = payloadStr(evidence, 'incidentId');
        return evTargetId === targetFilter || (evIncidentId !== null && incidentMap.has(evIncidentId));
      });

      const iamDeniedCount = orgAuditEvents.filter(
        (ev) => inWindow(ev.occurredAt, windowStartMs, nowMs) && ev.outcome === 'denied',
      ).length;

      // 8. Anomaly Clusters (open)
      const openClusters = orgClusters.filter((c) => OPEN_CLUSTER_STATUSES.has(c.status));

      // 9. Active Incident Attribution per worker
      const activeIncidentBySlug = new Map<string, { id: string; title: string }>();
      const activeIncidentByWorkerId = new Map<string, { id: string; title: string }>();

      // Track open thinking sessions from newest to oldest runtime events on non-terminal incidents
      const finishedRolesBySession = new Set<string>();
      for (const ev of orgRuntimeEvents) {
        const inc = sessionToIncident.get(ev.sessionId);
        if (!inc || TERMINAL_INCIDENT_STATUSES.has(inc.status as Parameters<typeof TERMINAL_INCIDENT_STATUSES.has>[0])) {
          continue;
        }
        const payload = parseJsonWith(ev.sanitizedPayloadJson, recordSchema, {});
        const role = payloadStr(payload, 'role');
        const workerId = payloadStr(payload, 'workerId');
        const slug = role ? slugForRole(role) : null;

        if (ev.eventType === 'AGENT_THINKING_FINISHED' && slug) {
          finishedRolesBySession.add(`${ev.sessionId}:${slug}`);
        } else if (ev.eventType === 'AGENT_THINKING_STARTED') {
          if (slug && !finishedRolesBySession.has(`${ev.sessionId}:${slug}`) && !activeIncidentBySlug.has(slug)) {
            activeIncidentBySlug.set(slug, { id: inc.id, title: inc.title });
          }
          if (workerId && !activeIncidentByWorkerId.has(workerId)) {
            activeIncidentByWorkerId.set(workerId, { id: inc.id, title: inc.title });
          }
        }
      }

      if (activeWorkSessions.length > 0) {
        const sessionToWorkerId = new Map(activeWorkSessions.map((ws) => [ws.id, ws.workerId]));
        const sortedActiveIncidents = [...orgIncidents]
          .filter((inc) => !TERMINAL_INCIDENT_STATUSES.has(inc.status as Parameters<typeof TERMINAL_INCIDENT_STATUSES.has>[0]))
          .sort((a, b) => (a.updatedAt > b.updatedAt ? -1 : a.updatedAt < b.updatedAt ? 1 : 0));
        for (const inc of sortedActiveIncidents) {
          const workerId = sessionToWorkerId.get(inc.sessionId);
          if (workerId && !activeIncidentByWorkerId.has(workerId)) {
            activeIncidentByWorkerId.set(workerId, { id: inc.id, title: inc.title });
          }
        }
      }

      const workforceTelemetry = orgWorkers
        .filter((w) => w.lifecycleState !== 'retired')
        .map((worker) => {
          const meta = workerSlugAndEffort(worker.roleTitle);
          const stats = workerStatsBySlug.get(meta.slug) ?? {
            inputTokens: 0,
            outputTokens: 0,
            estimatedUsd: 0,
            sandboxRuns: 0,
            sandboxMs: 0,
          };
          const activeInc =
            activeIncidentBySlug.get(meta.slug) ?? activeIncidentByWorkerId.get(worker.id) ?? null;
          return {
            order: meta.order,
            row: {
              workerId: worker.id,
              slug: meta.slug,
              displayName: worker.displayName,
              roleTitle: worker.roleTitle,
              department: worker.department,
              lifecycleState: worker.lifecycleState,
              effort: meta.effort,
              activeIncidentId: activeInc?.id ?? null,
              activeIncidentTitle: activeInc?.title ?? null,
              inputTokens: stats.inputTokens,
              outputTokens: stats.outputTokens,
              estimatedUsd: round6(stats.estimatedUsd),
              sandboxRuns: stats.sandboxRuns,
              sandboxMs: stats.sandboxMs,
            },
          };
        })
        .sort((a, b) => a.order - b.order || a.row.displayName.localeCompare(b.row.displayName))
        .map((entry) => entry.row);

      // 10. Live Feed (runtimeEvents + auditEvents)
      const feedItems: TelemetryDashboardResponse['liveFeed'] = [];
      for (const ev of orgRuntimeEvents) {
        if (!inWindow(ev.occurredAt, windowStartMs, nowMs)) continue;
        if (IGNORED_FEED_EVENTS.has(ev.eventType)) continue;
        const inc = sessionToIncident.get(ev.sessionId);
        if (targetFilter !== null && !inc) continue;
        const payload = parseJsonWith(ev.sanitizedPayloadJson, recordSchema, {});
        const classified = classifyRuntimeEvent(ev.eventType, ev.origin, payload);
        feedItems.push({
          id: ev.id,
          occurredAt: ev.occurredAt,
          category: classified.category,
          tone: classified.tone,
          actorLabel: classified.actorLabel,
          headline: classified.headline,
          detail: classified.detail,
          incidentId: inc?.id ?? null,
          targetId: inc?.targetId ?? null,
        });
      }

      const workerNameById = new Map(orgWorkers.map((w) => [w.id, w.displayName]));

      for (const aud of filteredAuditEvents) {
        const evidence = parseJsonWith(aud.evidenceJson, recordSchema, {});
        const isGovernanceOrDenied =
          aud.outcome === 'denied' ||
          aud.action.startsWith('publisher.') ||
          aud.action.startsWith('policy.') ||
          aud.action.startsWith('containment.') ||
          aud.action.startsWith('rollout.') ||
          aud.action.startsWith('security:watchdog:');
        if (!isGovernanceOrDenied) continue;
        const classified = classifyAuditEvent(aud, evidence, workerNameById);
        const evIncidentId =
          payloadStr(evidence, 'incidentId') ??
          (incidentMap.has(aud.targetId) ? aud.targetId : null);
        const evTargetId =
          payloadStr(evidence, 'targetId') ??
          (evIncidentId ? incidentMap.get(evIncidentId)?.targetId ?? null : null);
        feedItems.push({
          id: aud.id,
          occurredAt: aud.occurredAt,
          category: 'iam_governance',
          tone: classified.tone,
          actorLabel: classified.actorLabel,
          headline: classified.headline,
          detail: classified.detail,
          incidentId: evIncidentId,
          targetId: evTargetId,
        });
      }

      feedItems.sort((a, b) => (a.occurredAt > b.occurredAt ? -1 : a.occurredAt < b.occurredAt ? 1 : 0));

      // 11. Active Defenses
      const containmentShields = [...activeContainments, ...pendingContainments]
        .sort((a, b) => (a.createdAt > b.createdAt ? -1 : a.createdAt < b.createdAt ? 1 : 0))
        .map((action) => ({
          id: action.id,
          incidentId: action.incidentId,
          targetId: action.targetId,
          status: action.status as 'pending_approval' | 'active',
          activatedAt: action.activatedAt,
          expiresAt: action.expiresAt,
          ruleSummary: summarizeRule(action.ruleJson, action.kind),
        }));

      const recentRollouts = orgRollouts.slice(0, MAX_RECENT_ROLLOUTS).map((r) => ({
        id: r.id,
        incidentId: r.incidentId,
        findingId: r.findingId,
        targetId: r.targetId,
        status: r.status,
        currentWeightPct: extractCurrentWeightPct(r.canaryJson, r.currentStep),
        rollbackReason: r.rollbackReason,
        rollbackLatencyMs: r.rollbackLatencyMs,
        startedAt: r.startedAt,
        endedAt: r.endedAt,
      }));

      const openAnomalyClusters = openClusters.slice(0, MAX_OPEN_CLUSTERS).map((c) => ({
        id: c.id,
        targetId: c.targetId,
        kind: c.kind,
        path: c.path,
        eventCount: c.eventCount,
        triageLabel: c.triageLabel,
        incidentId: c.incidentId,
        lastSeenAt: c.lastSeenAt,
      }));

      const pendingApprovals: TelemetryDashboardResponse['activeDefenses']['pendingApprovals'] =
        [...filteredPendingApprovals]
          .sort((a, b) =>
            a.createdAt > b.createdAt
              ? -1
              : a.createdAt < b.createdAt
                ? 1
                : a.id > b.id
                  ? -1
                  : a.id < b.id
                    ? 1
                    : 0,
          )
          .slice(0, MAX_PENDING_APPROVALS)
          .map((a) => {
            const resource = parseJsonWith(a.resource, recordSchema, {});
            const resourceIncidentId = payloadStr(resource, 'incidentId');
            const matchedIncident =
              (resourceIncidentId ? incidentMap.get(resourceIncidentId) : undefined) ??
              sessionToIncident.get(a.sessionId);
            return {
              id: a.id,
              incidentId: matchedIncident?.id ?? resourceIncidentId,
              findingId: payloadStr(resource, 'findingId'),
              targetId: matchedIncident?.targetId ?? null,
              githubRepo: payloadStr(resource, 'githubRepo'),
              branchName: payloadStr(resource, 'branchName'),
              expiresAt: a.expiresAt,
              createdAt: a.createdAt,
            };
          });

      // 12. Recent Operations (newest 8 incidents, independent of query.window)
      const recentIncidents = [...orgIncidents]
        .sort((a, b) =>
          a.openedAt > b.openedAt ? -1 : a.openedAt < b.openedAt ? 1 : a.id > b.id ? -1 : a.id < b.id ? 1 : 0,
        )
        .slice(0, MAX_RECENT_OPERATIONS);

      const recentIncidentIds = recentIncidents.map((inc) => inc.id);
      const recentAssignmentIds = Array.from(new Set(recentIncidents.map((inc) => inc.assignmentId)));

      const [recentCostRecords, recentAssignments] = await Promise.all([
        recentIncidentIds.length > 0
          ? deps.dbClient.db
              .select({ incidentId: costRecords.incidentId, role: costRecords.role })
              .from(costRecords)
              .where(and(eq(costRecords.orgId, orgId), inArray(costRecords.incidentId, recentIncidentIds)))
              .orderBy(asc(costRecords.recordedAt), asc(costRecords.id))
          : Promise.resolve([]),
        recentAssignmentIds.length > 0
          ? deps.dbClient.db
              .select({ id: assignments.id, workerId: assignments.workerId })
              .from(assignments)
              .where(and(eq(assignments.orgId, orgId), inArray(assignments.id, recentAssignmentIds)))
          : Promise.resolve([]),
      ]);

      const workerMap = new Map(orgWorkers.map((w) => [w.id, w]));
      const assignmentMap = new Map(recentAssignments.map((a) => [a.id, a]));
      const costSlugsByIncident = new Map<string, string[]>();
      for (const row of recentCostRecords) {
        const slug = ROLE_TO_SLUG[row.role] ?? PROFILE_BY_ROLE_TITLE.get(row.role)?.profile.slug;
        if (!slug) continue;
        const list = costSlugsByIncident.get(row.incidentId);
        if (list) list.push(slug);
        else costSlugsByIncident.set(row.incidentId, [slug]);
      }

      const recentOperations: TelemetryDashboardResponse['recentOperations'] = recentIncidents.map((inc) => {
        const slugs = new Set<string>(costSlugsByIncident.get(inc.id) ?? []);
        const assignment = assignmentMap.get(inc.assignmentId);
        const assignedWorker = assignment ? workerMap.get(assignment.workerId) : undefined;
        if (assignedWorker) {
          slugs.add(workerSlugAndEffort(assignedWorker.roleTitle).slug);
        }
        let workerSlugs = [...slugs].slice(0, MAX_OPERATION_WORKERS);
        if (workerSlugs.length === 0) {
          const sourceFallback =
            FALLBACK_WORKER_BY_SOURCE[inc.source as 'cve' | 'audit' | 'runtime'] ?? ['recon-threat-modeler'];
          workerSlugs = [...sourceFallback];
        }
        return {
          id: inc.id,
          title: inc.title,
          targetId: inc.targetId,
          source: inc.source as 'cve' | 'audit' | 'runtime',
          severity: inc.severity,
          status: inc.status,
          progressPct: INCIDENT_PROGRESS_PCT[inc.status] ?? DEFAULT_INCIDENT_PROGRESS_PCT,
          workerSlugs,
          openedAt: inc.openedAt,
          updatedAt: inc.updatedAt,
        };
      });

      const payload: TelemetryDashboardResponse = {
        generatedAt: nowIso,
        window: windowKey,
        windowSeconds: spec.windowSeconds,
        bucketSeconds: spec.bucketSeconds,
        selectedTargetId: targetFilter,
        targets: orgTargets.map((t) => ({
          id: t.id,
          targetId: t.targetId,
          displayName: t.displayName,
          auditSchedule: t.auditSchedule,
        })),
        subsystems: {
          gateway: {
            servingTargetsCount,
            activeBlockRulesCount,
            canaryActiveCount,
            currentRps,
          },
          watchdog: {
            enabled:
              Boolean(deps.watchdogEnabled) ||
              Boolean(orgWatchdogRow && orgWatchdogRow.enabled === 1 && orgWatchdogRow.paused === 0),
            trackedAdvisoriesCount: orgAdvisories.length + orgThreatBulletins.length,
          },
          anomalyDetector: {
            enabled: deps.anomalyEnabled,
            openClustersCount: openClusters.length,
          },
          sandbox: {
            maxConcurrent: Math.max(1, deps.maxConcurrentSandboxes),
            runsInWindow: totalSandboxRuns,
            totalDurationMsInWindow: totalSandboxMs,
          },
        },
        alerts: {
          pendingApprovalsCount,
          pendingContainmentCount: pendingContainments.length,
          expiringContainmentCount,
          escalatedIncidentsCount,
          activeRolloutsCount,
        },
        kpis: {
          m1Exposure: {
            measuredIncidents: incidentsInWindow.length,
            openIncidentsCount,
            medianToContainmentMs: median(toContainmentLatencies),
            medianToVerifiedFixMs: median(toVerifiedFixLatencies),
            medianToProtectedMs: median(toProtectedLatencies),
            industryBenchmarkDays: INDUSTRY_BENCHMARK_DAYS,
          },
          m2m3Shield: {
            totalRequests,
            blockedRequests,
            attackerRequests,
            attackerBlocked,
            attackerSucceeded,
            attackBlockRatePct:
              attackerRequests > 0
                ? Math.min(
                    100,
                    Math.max(0, round1(((attackerRequests - attackerSucceeded) / attackerRequests) * 100)),
                  )
                : null,
            attackerPassRatePct: pct(attackerSucceeded, attackerRequests),
            legitRequests,
            legitBlocked,
            falsePositiveRatePct: pct(legitBlocked, legitRequests),
            activeContainmentCount: activeContainments.length,
          },
          m4m5Trust: {
            totalTrustEvaluations,
            verifiedCount,
            rejectedCount,
            passRatePct: pct(verifiedCount, totalTrustEvaluations),
            round1FindingsCount,
            round1BypassedCount,
            round1BypassRatePct: pct(round1BypassedCount, round1FindingsCount),
            checkRejections,
          },
          m6Rollout: {
            totalRollouts: rolloutsInWindow.length,
            passedCount: rolloutsInWindow.filter((r) => r.status === 'passed').length,
            rolledBackCount: rolloutsInWindow.filter((r) => r.status === 'rolled_back').length,
            activeCount: activeRolloutsCount,
            medianRollbackLatencyMs: median(rolledBackLatencies),
          },
          m7m8Operations: {
            inputTokens: totalInputTokens,
            outputTokens: totalOutputTokens,
            estimatedUsd: totalEstimatedUsd,
            sandboxRuns: totalSandboxRuns,
            sandboxMs: totalSandboxMs,
            avgUsdPerIncident,
            deterministicZeroTokenFixes,
            totalVerifiedFixes: verifiedFindingIds.size,
            iamDeniedCount,
            iamUnauthorizedSuccessCount: 0,
          },
        },
        kpiSeries: {
          m1ContainmentMs,
          m4TrustPassRatePct,
          m7SpendUsd,
        },
        trafficSeries: {
          buckets: trafficBuckets,
          markers,
        },
        pipelineFunnel: {
          bySource,
          stages,
        },
        activeDefenses: {
          containmentShields,
          recentRollouts,
          openAnomalyClusters,
          pendingApprovals,
        },
        workforceTelemetry,
        liveFeed: feedItems.slice(0, MAX_LIVE_FEED),
        recentOperations,
      };

      return telemetryDashboardResponseSchema.parse(redactor.redactObject(payload));
    },
  };
}

export type TelemetryService = ReturnType<typeof createTelemetryService>;
