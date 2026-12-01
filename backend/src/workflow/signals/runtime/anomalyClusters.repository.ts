import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { anomalyClusters } from '../../../db/schema';
import type { AnomalyCluster } from './anomalyHeuristics';

export type AnomalyClusterStatus = 'open' | 'attached' | 'triaged' | 'campaign_started' | 'incident_opened' | 'needs_human' | 'triage_unavailable';

export interface AnomalyClusterRecord {
  id: string;
  orgId: string;
  targetId: string;
  clusterKey: string;
  kind: string;
  path: string;
  status: AnomalyClusterStatus;
  eventCount: number;
  triageLabel: string | null;
  lastTriagedAt: string | null;
  incidentId: string | null;
  /** Plan 6.10: the focused campaign this cluster started, if any. */
  auditRunId: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface AnomalyClusterView extends AnomalyClusterRecord {
  evidence: Record<string, unknown>;
  triage: Record<string, unknown> | null;
}

function safeParseObject(raw: string | null): Record<string, unknown> | null {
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

function mapRow(row: typeof anomalyClusters.$inferSelect): AnomalyClusterRecord {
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
  };
}

function mapView(row: typeof anomalyClusters.$inferSelect): AnomalyClusterView {
  return {
    ...mapRow(row),
    evidence: safeParseObject(row.evidenceJson) ?? {},
    triage: safeParseObject(row.triageJson),
  };
}

/** One row per (org, cluster key); the UNIQUE constraint backs "one cluster -> at most one incident". */
export function createAnomalyClustersRepository(client: DatabaseClient) {
  async function getByKey(orgId: string, clusterKey: string): Promise<AnomalyClusterRecord | null> {
    const rows = await client.db
      .select()
      .from(anomalyClusters)
      .where(and(eq(anomalyClusters.orgId, orgId), eq(anomalyClusters.clusterKey, clusterKey)))
      .limit(1);
    return rows[0] ? mapRow(rows[0]) : null;
  }

  return {
    getByKey,

    async listByOrg(
      orgId: string,
      options: { targetId?: string; limit?: number } = {},
    ): Promise<AnomalyClusterView[]> {
      const limit = Math.min(Math.max(1, options.limit ?? 25), 100);
      const condition = options.targetId
        ? and(eq(anomalyClusters.orgId, orgId), eq(anomalyClusters.targetId, options.targetId))
        : eq(anomalyClusters.orgId, orgId);
      const rows = await client.db
        .select()
        .from(anomalyClusters)
        .where(condition)
        .orderBy(desc(anomalyClusters.lastSeenAt))
        .limit(limit);
      return rows.map(mapView);
    },

    /** Records the latest observation; triage outcome and incident link are kept. */
    async observe(orgId: string, cluster: AnomalyCluster, nowIso: string): Promise<AnomalyClusterRecord> {
      const existing = await getByKey(orgId, cluster.key);
      const evidenceJson = JSON.stringify(cluster.evidence);
      if (existing) {
        await client.db
          .update(anomalyClusters)
          .set({
            eventCount: existing.eventCount + cluster.eventCount,
            evidenceJson,
            lastSeenAt: cluster.lastSeenAt > existing.lastSeenAt ? cluster.lastSeenAt : existing.lastSeenAt,
            updatedAt: nowIso,
          })
          .where(eq(anomalyClusters.id, existing.id));
      } else {
        await client.db
          .insert(anomalyClusters)
          .values({
            id: `anom_${randomUUID()}`,
            orgId,
            targetId: cluster.targetId,
            clusterKey: cluster.key,
            kind: cluster.kind,
            path: cluster.path,
            status: 'open',
            eventCount: cluster.eventCount,
            evidenceJson,
            firstSeenAt: cluster.firstSeenAt || nowIso,
            lastSeenAt: cluster.lastSeenAt || nowIso,
            createdAt: nowIso,
            updatedAt: nowIso,
          })
          .onConflictDoNothing();
      }
      const record = await getByKey(orgId, cluster.key);
      if (!record) throw new Error(`Anomaly cluster ${cluster.key} could not be recorded`);
      return record;
    },

    async update(
      orgId: string,
      id: string,
      patch: {
        status?: AnomalyClusterStatus;
        incidentId?: string | null;
        auditRunId?: string | null;
        triageLabel?: string | null;
        triageJson?: string | null;
        lastTriagedAt?: string;
        nowIso: string;
      },
    ): Promise<void> {
      const { nowIso, ...fields } = patch;
      await client.db
        .update(anomalyClusters)
        .set({ ...fields, updatedAt: nowIso })
        .where(and(eq(anomalyClusters.orgId, orgId), eq(anomalyClusters.id, id)));
    },
  };
}

export type AnomalyClustersRepository = ReturnType<typeof createAnomalyClustersRepository>;
