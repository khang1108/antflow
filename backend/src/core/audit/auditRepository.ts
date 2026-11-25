import { randomUUID } from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client';
import { auditEvents } from '../../db/schema';
import type { RequestContext } from '../context';

export interface AuditEventRecord {
  id: string;
  orgId: string;
  actorPrincipalId: string;
  workerId: string | null;
  action: string;
  targetType: string;
  targetId: string;
  outcome: string;
  correlationId: string;
  evidence: Record<string, unknown>;
  occurredAt: string;
}

export interface AppendAuditInput {
  workerId?: string | null;
  action: string;
  targetType: string;
  targetId: string;
  outcome: 'success' | 'denied' | 'error';
  evidence?: Record<string, unknown>;
}

export interface AuditRepository {
  append(ctx: RequestContext, input: AppendAuditInput): Promise<AuditEventRecord>;
  listByOrg(orgId: string, limit?: number): Promise<AuditEventRecord[]>;
}

export function createAuditRepository(client: DatabaseClient): AuditRepository {
  return {
    async append(ctx, input) {
      const record: AuditEventRecord = {
        id: `aud_${randomUUID()}`,
        orgId: ctx.orgId,
        actorPrincipalId: ctx.actorId,
        workerId: input.workerId ?? null,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId,
        outcome: input.outcome,
        correlationId: ctx.correlationId,
        evidence: input.evidence ?? {},
        occurredAt: new Date().toISOString(),
      };

      await client.db.insert(auditEvents).values({
        id: record.id,
        orgId: record.orgId,
        actorPrincipalId: record.actorPrincipalId,
        workerId: record.workerId,
        action: record.action,
        targetType: record.targetType,
        targetId: record.targetId,
        outcome: record.outcome,
        correlationId: record.correlationId,
        evidenceJson: JSON.stringify(record.evidence),
        occurredAt: record.occurredAt,
      });

      return record;
    },

    async listByOrg(orgId, limit = 100) {
      const rows = await client.db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.orgId, orgId))
        .orderBy(desc(auditEvents.occurredAt))
        .limit(limit)
        .all();

      return rows.map((row) => ({
        id: row.id,
        orgId: row.orgId,
        actorPrincipalId: row.actorPrincipalId,
        workerId: row.workerId,
        action: row.action,
        targetType: row.targetType,
        targetId: row.targetId,
        outcome: row.outcome,
        correlationId: row.correlationId,
        evidence: JSON.parse(row.evidenceJson) as Record<string, unknown>,
        occurredAt: row.occurredAt,
      }));
    },
  };
}
