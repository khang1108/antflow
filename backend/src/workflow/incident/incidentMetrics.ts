import { and, eq, gte, lt, sql } from 'drizzle-orm';
import type { Clock } from '../../core/security';
import type { DatabaseClient } from '../../db/client';
import { trafficEvents } from '../../db/schema';
import type { RequestContext } from '../../core/context';
import type { ContainmentRepository } from '../../shield/containment/containment.repository';
import type { RolloutsRepository } from '../../shield/rollouts/rollouts.repository';
import { incidentMetricsSchema, type IncidentMetrics } from '../../contracts/incident';
import type { IncidentService } from './incidents.service';

/** Attacks seen this long before the incident opened count as "before containment". */
const BEFORE_LOOKBACK_MS = 10 * 60 * 1000;

interface Ratio { numerator: number; denominator: number; pct: number | null }

function ratio(numerator: number, denominator: number): Ratio {
  return { numerator, denominator, pct: denominator === 0 ? null : Math.round((numerator / denominator) * 1000) / 10 };
}

function msBetween(fromIso: string, toIso: string | null): number | null {
  if (!toIso) return null;
  return Math.max(0, Date.parse(toIso) - Date.parse(fromIso));
}

/**
 * Demo metrics (spec §9.3) computed only from stored facts: incident timestamps, containment
 * actions, Trust Reports, rollouts and gateway traffic_events. `demoActor` comes from the traffic
 * generator's header and is used here for display metrics only, never for decisions.
 */
export function createIncidentMetrics(deps: {
  dbClient: DatabaseClient;
  incidents: IncidentService;
  containmentRepo: ContainmentRepository;
  rolloutsRepo: RolloutsRepository;
  clock: Clock;
}) {
  async function counts(orgId: string, targetId: string, actor: 'legit' | 'attacker', fromIso: string, toIso: string) {
    const [row] = await deps.dbClient.db
      .select({
        total: sql<number>`count(*)`,
        attackSucceeded: sql<number>`coalesce(sum(case when ${trafficEvents.attackSucceeded} = 1 then 1 else 0 end), 0)`,
        blocked: sql<number>`coalesce(sum(case when ${trafficEvents.blockedByRuleId} is not null then 1 else 0 end), 0)`,
      })
      .from(trafficEvents)
      .where(and(
        eq(trafficEvents.orgId, orgId), eq(trafficEvents.targetId, targetId), eq(trafficEvents.demoActor, actor),
        gte(trafficEvents.occurredAt, fromIso), lt(trafficEvents.occurredAt, toIso),
      ));
    return { total: Number(row?.total ?? 0), attackSucceeded: Number(row?.attackSucceeded ?? 0), blocked: Number(row?.blocked ?? 0) };
  }

  return {
    async compute(ctx: RequestContext, incidentId: string): Promise<IncidentMetrics> {
      const { incident } = await deps.incidents.get(ctx, incidentId);
      const nowIso = deps.clock.now().toISOString();
      const openedAt = incident.openedAt;

      const actions = (await deps.containmentRepo.listByIncident(ctx.orgId, incidentId))
        .filter((a) => a.activatedAt !== null)
        .sort((a, b) => (a.activatedAt! < b.activatedAt! ? -1 : 1));
      const first = actions[0];
      const containedAt = first?.activatedAt ?? null;
      const containmentEnd = first ? (first.liftedAt ?? (first.status === 'expired' ? first.expiresAt : null) ?? nowIso) : null;

      const reports = await deps.incidents.listTrustReports(ctx, incidentId);
      const verifiedFixAt = reports.filter((r) => r.verdict === 'verified').map((r) => r.createdAt).sort()[0] ?? null;
      // A fix protects production only once a human merged its Draft PR (incident resolved).
      const protectedAt = incident.status === 'resolved' ? incident.closedAt : null;

      const rollouts = await deps.rolloutsRepo.listByIncident(ctx.orgId, incidentId);
      const rolledBack = rollouts.filter((r) => r.status === 'rolled_back' && r.endedAt !== null).sort((a, b) => (a.endedAt! < b.endedAt! ? 1 : -1))[0];

      const beforeFrom = new Date(Date.parse(openedAt) - BEFORE_LOOKBACK_MS).toISOString();
      const before = await counts(ctx.orgId, incident.targetId, 'attacker', beforeFrom, containedAt ?? nowIso);
      const afterContainment = containedAt && containmentEnd
        ? await counts(ctx.orgId, incident.targetId, 'attacker', containedAt, containmentEnd)
        : { total: 0, attackSucceeded: 0, blocked: 0 };
      const rollbackAt = rolledBack?.endedAt ?? null;
      const afterRollback = rollbackAt
        ? await counts(ctx.orgId, incident.targetId, 'attacker', rollbackAt, containmentEnd && containmentEnd > rollbackAt ? containmentEnd : nowIso)
        : { total: 0, attackSucceeded: 0, blocked: 0 };
      const legit = containedAt && containmentEnd
        ? await counts(ctx.orgId, incident.targetId, 'legit', containedAt, containmentEnd)
        : { total: 0, attackSucceeded: 0, blocked: 0 };

      return incidentMetricsSchema.parse({
        incidentId,
        m1: {
          openedAt, containedAt, verifiedFixAt, protectedAt,
          toContainmentMs: msBetween(openedAt, containedAt),
          toVerifiedFixMs: msBetween(openedAt, verifiedFixAt),
          toProtectedMs: msBetween(openedAt, protectedAt),
        },
        m2: {
          attackerSuccessBefore: ratio(before.attackSucceeded, before.total),
          attackerSuccessAfterContainment: ratio(afterContainment.attackSucceeded, afterContainment.total),
          attackerSuccessAfterRollback: ratio(afterRollback.attackSucceeded, afterRollback.total),
        },
        m3: { legitBlocked: ratio(legit.blocked, legit.total) },
        m6: {
          rollbackLatencyMs: rolledBack?.rollbackLatencyMs ?? null,
          candidateRequestsBeforeRollback: rolledBack?.candidateRequestsBeforeRollback ?? null,
        },
      });
    },
  };
}

export type IncidentMetricsService = ReturnType<typeof createIncidentMetrics>;
