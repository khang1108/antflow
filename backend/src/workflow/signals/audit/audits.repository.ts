import type { AuditTrigger } from './audits.service';
import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { auditRuns } from '../../../db/schema';
import {
  auditRunStatusSchema,
  storedHypothesesSchema,
  storedIncidentIdsSchema,
  type AuditRunRecord,
  type AuditRunStatus,
} from './audits.schemas';
import type { AuditHypothesis } from '../../../contracts/incident';

function parseJson<T>(raw: string, schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } }, fallback: T): T {
  try {
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : fallback;
  } catch {
    return fallback;
  }
}

function mapRow(row: typeof auditRuns.$inferSelect): AuditRunRecord {
  const status = auditRunStatusSchema.safeParse(row.status);
  return {
    id: row.id,
    orgId: row.orgId,
    targetId: row.targetId,
    systemId: row.systemId,
    campaignId: row.campaignId,
    auditScope: row.auditScope,
    trigger: row.trigger,
    baseRef: row.baseRef,
    headCommit: row.headCommit,
    status: status.success ? status.data : 'failed',
    hypotheses: parseJson(row.hypothesesJson, storedHypothesesSchema, []),
    incidentIds: parseJson(row.incidentIdsJson, storedIncidentIdsSchema, []),
    error: row.error,
    requestedBy: row.requestedBy,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    modelId: row.modelId,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    estimatedUsd: row.estimatedUsd,
  };
}

export interface FinishAuditRunInput {
  status: Exclude<AuditRunStatus, 'running'>;
  completedAt: string;
  headCommit?: string | null;
  hypotheses?: AuditHypothesis[];
  incidentIds?: string[];
  error?: string | null;
  modelId?: string | null;
  inputTokens?: number;
  outputTokens?: number;
  estimatedUsd?: number | null;
}

/** Audit runs, always scoped by orgId. */
export function createAuditRunsRepository(client: DatabaseClient) {
  return {
    async create(input: {
      orgId: string;
      targetId: string;
      systemId?: string | null;
      auditScope: string;
      baseRef: string | null;
      requestedBy: string;
      startedAt: string;
      trigger?: AuditTrigger;
    }): Promise<AuditRunRecord> {
      const id = `audit_${randomUUID()}`;
      await client.db.insert(auditRuns).values({ id, ...input, trigger: input.trigger ?? 'manual', status: 'running' });
      const created = await this.get(input.orgId, id);
      if (!created) throw new Error('audit run insert failed');
      return created;
    },

    async get(orgId: string, id: string): Promise<AuditRunRecord | null> {
      const rows = await client.db
        .select()
        .from(auditRuns)
        .where(and(eq(auditRuns.orgId, orgId), eq(auditRuns.id, id)))
        .limit(1);
      return rows[0] ? mapRow(rows[0]) : null;
    },

    async findRunning(orgId: string, targetId: string): Promise<AuditRunRecord | null> {
      const rows = await client.db
        .select()
        .from(auditRuns)
        .where(and(eq(auditRuns.orgId, orgId), eq(auditRuns.targetId, targetId), eq(auditRuns.status, 'running')))
        .limit(1);
      return rows[0] ? mapRow(rows[0]) : null;
    },

    /** One run per system at a time (§14.6). */
    async findRunningBySystem(orgId: string, systemId: string): Promise<AuditRunRecord | null> {
      const rows = await client.db
        .select()
        .from(auditRuns)
        .where(and(eq(auditRuns.orgId, orgId), eq(auditRuns.systemId, systemId), eq(auditRuns.status, 'running')))
        .limit(1);
      return rows[0] ? mapRow(rows[0]) : null;
    },

    async list(orgId: string, options: { targetId?: string; systemId?: string; limit: number }): Promise<AuditRunRecord[]> {
      const where = and(
        eq(auditRuns.orgId, orgId),
        ...(options.targetId ? [eq(auditRuns.targetId, options.targetId)] : []),
        ...(options.systemId ? [eq(auditRuns.systemId, options.systemId)] : []),
      );
      const rows = await client.db.select().from(auditRuns).where(where).orderBy(desc(auditRuns.startedAt)).limit(options.limit);
      return rows.map(mapRow);
    },

    async setCampaign(orgId: string, id: string, campaignId: string): Promise<void> {
      await client.db
        .update(auditRuns)
        .set({ campaignId })
        .where(and(eq(auditRuns.orgId, orgId), eq(auditRuns.id, id)));
    },

    async setHeadCommit(orgId: string, id: string, headCommit: string): Promise<void> {
      await client.db
        .update(auditRuns)
        .set({ headCommit })
        .where(and(eq(auditRuns.orgId, orgId), eq(auditRuns.id, id)));
    },

    async finish(orgId: string, id: string, input: FinishAuditRunInput): Promise<void> {
      await client.db
        .update(auditRuns)
        .set({
          status: input.status,
          completedAt: input.completedAt,
          ...(input.headCommit !== undefined ? { headCommit: input.headCommit } : {}),
          ...(input.hypotheses ? { hypothesesJson: JSON.stringify(input.hypotheses) } : {}),
          ...(input.incidentIds ? { incidentIdsJson: JSON.stringify(input.incidentIds) } : {}),
          ...(input.error !== undefined ? { error: input.error } : {}),
          ...(input.modelId !== undefined ? { modelId: input.modelId } : {}),
          ...(input.inputTokens !== undefined ? { inputTokens: input.inputTokens } : {}),
          ...(input.outputTokens !== undefined ? { outputTokens: input.outputTokens } : {}),
          ...(input.estimatedUsd !== undefined ? { estimatedUsd: input.estimatedUsd } : {}),
        })
        .where(and(eq(auditRuns.orgId, orgId), eq(auditRuns.id, id)));
    },

    /** Runs left `running` by a previous process can never finish; fail them so the target unblocks. */
    async failInterrupted(completedAt: string): Promise<void> {
      await client.db
        .update(auditRuns)
        .set({ status: 'failed', completedAt, error: 'Interrupted by a backend restart' })
        .where(eq(auditRuns.status, 'running'));
    },
  };
}

export type AuditRunsRepository = ReturnType<typeof createAuditRunsRepository>;
