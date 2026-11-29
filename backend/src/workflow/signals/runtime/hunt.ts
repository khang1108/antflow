import { and, asc, eq, gte, isNull, ne, or } from 'drizzle-orm';
import type { AuditRepository } from '../../../core/audit/auditRepository';
import type { RequestContext } from '../../../core/context';
import type { Clock } from '../../../core/security/ports';
import type { DatabaseClient } from '../../../db/client';
import { trafficEvents } from '../../../db/schema';
import type { GatewayRule } from '../../../contracts/incident';
import { enforceWorkerGate } from '../../../platform/workers/iamGate';
import { compileRules, matchRules } from '../../../shield/gateway/ruleEngine';
import type { IncidentService, NotificationOutboxWriter } from '../../incident/incidents.service';
import type { CapabilityGrantRepository } from '../../../platform/workers/capabilityGrant.repository';
import { ensureCoreWorker } from '../../../platform/workers/coreWorkers';
import type { WorkerService } from '../../../platform/workers/workers.service';
import { parseRequestExcerpt } from '../../../shield/gateway/requestExcerpt';

/** Upper bound on stored events one hunt replays (traffic_events are short-lived anyway). */
export const HUNT_MAX_EVENTS = 50_000;
/** Look-back when the caller gives none: the whole retention window in practice. */
export const HUNT_DEFAULT_LOOKBACK_MS = 30 * 24 * 60 * 60_000;

export interface StoredTrafficEvent {
  method: string;
  path: string;
  occurredAt: string;
  requestExcerpt: string | null;
}

export interface HuntResult {
  status: 'clean' | 'hits_found';
  matchCount: number;
  scannedCount: number;
  /** Events without a usable excerpt (older rows, or excerpt dropped): counted, never guessed. */
  unscannableCount: number;
  firstSeenAt: string | null;
  lastSeenAt: string | null;
  /** At least one hit happened before the advisory was published (spec §3.4). */
  seenBeforeDisclosure: boolean;
}

/**
 * Deterministic hunt: the exact matcher the gateway uses (compileRules + matchRules), applied to
 * the redacted excerpt each stored event carries. Header matchers cannot match (headers are not
 * stored), so a header-only rule reports clean rather than inventing hits.
 */
export function huntStoredEvents(
  rule: GatewayRule,
  events: readonly StoredTrafficEvent[],
  publishedAt?: string | null,
): HuntResult {
  const compiled = compileRules([rule]);
  const disclosure = publishedAt ? Date.parse(publishedAt) : Number.NaN;
  let matchCount = 0;
  let scannedCount = 0;
  let unscannableCount = 0;
  let first: string | null = null;
  let last: string | null = null;
  let seenBeforeDisclosure = false;
  for (const event of events) {
    const excerpt = parseRequestExcerpt(event.requestExcerpt);
    if (!excerpt) {
      unscannableCount += 1;
      continue;
    }
    scannedCount += 1;
    const view = {
      method: event.method,
      path: event.path,
      query: excerpt.query,
      headers: {},
      body: Buffer.from(excerpt.body),
    };
    if (!matchRules(compiled, view)) continue;
    matchCount += 1;
    if (first === null || event.occurredAt < first) first = event.occurredAt;
    if (last === null || event.occurredAt > last) last = event.occurredAt;
    if (Number.isFinite(disclosure) && Date.parse(event.occurredAt) < disclosure) seenBeforeDisclosure = true;
  }
  return {
    status: matchCount > 0 ? 'hits_found' : 'clean',
    matchCount,
    scannedCount,
    unscannableCount,
    firstSeenAt: first,
    lastSeenAt: last,
    seenBeforeDisclosure,
  };
}

export interface HuntServiceDeps {
  dbClient: DatabaseClient;
  incidents: IncidentService;
  workers: WorkerService;
  capabilityGrantRepository: CapabilityGrantRepository;
  auditRepository: AuditRepository;
  clock: Clock;
  worktreesRoot: string;
  outbox?: NotificationOutboxWriter;
}

export interface RunHuntInput {
  incidentId: string;
  rule: GatewayRule;
  sinceIso?: string;
}

/**
 * Triage & Hunt Analyst: replays an approved containment rule over the target's stored traffic,
 * under its own identity (monitoring:traffic:read), and records the hunt summary on the incident.
 * Events the rule itself already blocked are not "prior exploitation" and are skipped.
 */
export function createHuntService(deps: HuntServiceDeps) {
  return {
    async runHunt(ctx: RequestContext, input: RunHuntInput): Promise<HuntResult> {
      const { incident } = await deps.incidents.get(ctx, input.incidentId);
      const analyst = await ensureCoreWorker(deps.workers, ctx, 'triage-hunt-analyst', incident.accountableHumanId, {
        workspaceRoot: deps.worktreesRoot,
      });
      await enforceWorkerGate(
        {
          orgId: ctx.orgId,
          workerId: analyst.id,
          correlationId: ctx.correlationId,
          capabilityGrantRepository: deps.capabilityGrantRepository,
          auditRepository: deps.auditRepository,
          clock: deps.clock,
        },
        {
          actionScope: 'monitoring:traffic:read',
          resourceScope: `monitoring:target:${incident.id}`,
          targetType: 'incident',
          targetId: incident.id,
        },
      );

      const sinceIso = input.sinceIso ?? new Date(deps.clock.now().getTime() - HUNT_DEFAULT_LOOKBACK_MS).toISOString();
      const events = await deps.dbClient.db
        .select({
          method: trafficEvents.method,
          path: trafficEvents.path,
          occurredAt: trafficEvents.occurredAt,
          requestExcerpt: trafficEvents.requestExcerpt,
        })
        .from(trafficEvents)
        .where(
          and(
            eq(trafficEvents.orgId, ctx.orgId),
            eq(trafficEvents.targetId, incident.targetId),
            gte(trafficEvents.occurredAt, sinceIso),
            or(isNull(trafficEvents.blockedByRuleId), ne(trafficEvents.blockedByRuleId, input.rule.id)),
          ),
        )
        .orderBy(asc(trafficEvents.occurredAt))
        .limit(HUNT_MAX_EVENTS);

      const publishedAt = incident.detail.digest?.publishedAt ?? null;
      const result = huntStoredEvents(input.rule, events, publishedAt);

      await deps.incidents.patchDetail(ctx, incident.id, {
        huntSummary: {
          status: result.status,
          matchCount: result.matchCount,
          firstSeenAt: result.firstSeenAt,
          lastSeenAt: result.lastSeenAt,
        },
      });
      await deps.incidents.emitEvent(ctx, incident.id, 'HUNT_COMPLETED', {
        workerId: analyst.id,
        ruleId: input.rule.id,
        sinceIso,
        ...result,
      });
      if (result.seenBeforeDisclosure && deps.outbox) {
        await deps.outbox.enqueue(ctx, {
          incidentId: incident.id,
          targetId: incident.targetId,
          eventKind: 'hunt_hit_before_disclosure',
          dedupeKey: input.rule.id,
          severity: incident.severity ?? 'HIGH',
          title: incident.title,
          summary:
            `Signs of prior exploitation: ${result.matchCount} request(s) matched ${input.rule.path}, ` +
            `first seen ${result.firstSeenAt} — before the advisory was published.`,
        });
      }
      return result;
    },
  };
}

export type HuntService = ReturnType<typeof createHuntService>;
