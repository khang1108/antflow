import { and, desc, eq, gte, isNotNull, sql } from 'drizzle-orm';
import type { Clock } from '../../../core/security';
import type { DatabaseClient } from '../../../db/client';
import { trafficEvents } from '../../../db/schema';
import type { GatewayControl } from '../../../shield/gateway/gatewayControl';
import { trafficEventSchema, type TrafficEvent } from '../../../contracts/incident';

export interface TrafficSummary {
  targetId: string;
  windowSeconds: number;
  requests: number;
  rps: number;
  blocked: number;
  blockedPct: number | null;
  attacker: { requests: number; succeeded: number };
  legit: { requests: number; blocked: number };
  activeRuleIds: string[];
  /** Whether the gateway routes this target, and the staging canary split; upstream URLs stay server-side. */
  route: { serving: boolean; canaryActive: boolean; candidateWeightPct: number };
}

/**
 * Read-only view over the Shield Gateway's traffic_events (already PII-masked at write time) for the
 * Signal Sources page. Counts only; request bodies and headers are never stored.
 */
export function createTrafficMonitor(deps: { dbClient: DatabaseClient; gateway: GatewayControl; clock: Clock }) {
  return {
    async summary(orgId: string, targetId: string, windowSeconds = 60): Promise<TrafficSummary> {
      const fromIso = new Date(deps.clock.now().getTime() - windowSeconds * 1000).toISOString();
      const [row] = await deps.dbClient.db
        .select({
          total: sql<number>`count(*)`,
          blocked: sql<number>`coalesce(sum(case when ${trafficEvents.blockedByRuleId} is not null then 1 else 0 end), 0)`,
          attacker: sql<number>`coalesce(sum(case when ${trafficEvents.demoActor} = 'attacker' then 1 else 0 end), 0)`,
          attackerOk: sql<number>`coalesce(sum(case when ${trafficEvents.attackSucceeded} = 1 then 1 else 0 end), 0)`,
          legit: sql<number>`coalesce(sum(case when ${trafficEvents.demoActor} = 'legit' then 1 else 0 end), 0)`,
          legitBlocked: sql<number>`coalesce(sum(case when ${trafficEvents.demoActor} = 'legit' and ${trafficEvents.blockedByRuleId} is not null then 1 else 0 end), 0)`,
        })
        .from(trafficEvents)
        .where(and(eq(trafficEvents.orgId, orgId), eq(trafficEvents.targetId, targetId), gte(trafficEvents.occurredAt, fromIso)));
      const total = Number(row?.total ?? 0);
      const blocked = Number(row?.blocked ?? 0);
      return {
        targetId,
        windowSeconds,
        requests: total,
        rps: Math.round((total / windowSeconds) * 10) / 10,
        blocked,
        blockedPct: total === 0 ? null : Math.round((blocked / total) * 1000) / 10,
        attacker: { requests: Number(row?.attacker ?? 0), succeeded: Number(row?.attackerOk ?? 0) },
        legit: { requests: Number(row?.legit ?? 0), blocked: Number(row?.legitBlocked ?? 0) },
        activeRuleIds: deps.gateway.activeRuleIds(orgId, targetId),
        route: (() => {
          const status = deps.gateway.status(orgId, targetId);
          return { serving: status !== null, canaryActive: status?.candidate != null, candidateWeightPct: status?.weightPct ?? 0 };
        })(),
      };
    },

    /** Most recent requests the gateway blocked (detections), newest first. */
    async detections(orgId: string, targetId: string | undefined, limit = 20): Promise<TrafficEvent[]> {
      const rows = await deps.dbClient.db
        .select()
        .from(trafficEvents)
        .where(and(eq(trafficEvents.orgId, orgId), isNotNull(trafficEvents.blockedByRuleId), ...(targetId ? [eq(trafficEvents.targetId, targetId)] : [])))
        .orderBy(desc(trafficEvents.occurredAt))
        .limit(limit);
      return rows.map((r) => trafficEventSchema.parse({
        id: r.id, orgId: r.orgId, targetId: r.targetId, variant: r.variant, method: r.method, path: r.path,
        status: r.status, latencyMs: r.latencyMs, blockedByRuleId: r.blockedByRuleId, demoActor: r.demoActor,
        attackSucceeded: r.attackSucceeded, occurredAt: r.occurredAt,
      }));
    },
  };
}

export type TrafficMonitor = ReturnType<typeof createTrafficMonitor>;
