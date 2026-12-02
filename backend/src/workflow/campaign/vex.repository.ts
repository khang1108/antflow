import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { ConflictError, NotFoundError } from '../../core/errors';
import type { DatabaseClient } from '../../db/client';
import { vexStatements } from '../../db/schema';
import { vexStatementSchema, type VexEvidenceStep, type VexStatement, type VexStatus } from '../../contracts/vex';

export interface UpsertVexStatementInput {
  orgId: string;
  targetId: string;
  advisoryId: string;
  aliases: readonly string[];
  package: string;
  status: VexStatus;
  evidence: readonly VexEvidenceStep[];
  campaignId: string | null;
  incidentId: string | null;
  nowIso: string;
}

export interface VexRepository {
  /** One statement per target and advisory: a new chain result replaces the old one and its review. */
  upsert(input: UpsertVexStatementInput): Promise<VexStatement>;
  get(orgId: string, id: string): Promise<VexStatement>;
  list(orgId: string, filter?: { targetId?: string; advisoryId?: string }): Promise<VexStatement[]>;
  review(orgId: string, id: string, input: { reviewedBy: string; note: string | null; nowIso: string }): Promise<VexStatement>;
}

type Row = typeof vexStatements.$inferSelect;

function toStatement(row: Row): VexStatement {
  return vexStatementSchema.parse({
    id: row.id,
    targetId: row.targetId,
    advisoryId: row.advisoryId,
    aliases: JSON.parse(row.aliasesJson) as unknown,
    package: row.package,
    status: row.status,
    evidence: JSON.parse(row.evidenceJson) as unknown,
    campaignId: row.campaignId,
    incidentId: row.incidentId,
    reviewedBy: row.reviewedBy,
    reviewedAt: row.reviewedAt,
    reviewNote: row.reviewNote,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

export function createVexRepository(client: DatabaseClient): VexRepository {
  const { db } = client;

  async function get(orgId: string, id: string): Promise<VexStatement> {
    const row = await db.select().from(vexStatements).where(and(eq(vexStatements.orgId, orgId), eq(vexStatements.id, id))).get();
    if (!row) throw new NotFoundError(`VEX statement '${id}' not found`);
    return toStatement(row);
  }

  return {
    async upsert(input) {
      const values = {
        aliasesJson: JSON.stringify(input.aliases),
        package: input.package,
        status: input.status,
        evidenceJson: JSON.stringify(input.evidence),
        campaignId: input.campaignId,
        incidentId: input.incidentId,
        reviewedBy: null,
        reviewedAt: null,
        reviewNote: null,
        updatedAt: input.nowIso,
      };
      const existing = await db
        .select({ id: vexStatements.id })
        .from(vexStatements)
        .where(
          and(eq(vexStatements.orgId, input.orgId), eq(vexStatements.targetId, input.targetId), eq(vexStatements.advisoryId, input.advisoryId)),
        )
        .get();
      if (existing) {
        await db.update(vexStatements).set(values).where(eq(vexStatements.id, existing.id)).run();
        return get(input.orgId, existing.id);
      }
      const id = `vex_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
      await db
        .insert(vexStatements)
        .values({ id, orgId: input.orgId, targetId: input.targetId, advisoryId: input.advisoryId, createdAt: input.nowIso, ...values })
        .run();
      return get(input.orgId, id);
    },

    get,

    async list(orgId, filter = {}) {
      const conditions = [eq(vexStatements.orgId, orgId)];
      if (filter.targetId) conditions.push(eq(vexStatements.targetId, filter.targetId));
      if (filter.advisoryId) conditions.push(eq(vexStatements.advisoryId, filter.advisoryId));
      const rows = await db
        .select()
        .from(vexStatements)
        .where(and(...conditions))
        .orderBy(desc(vexStatements.updatedAt))
        .limit(500)
        .all();
      return rows.map(toStatement);
    },

    async review(orgId, id, input) {
      const current = await get(orgId, id);
      // Review signs off a negative claim; an open question or an incident has nothing to sign.
      if (current.status === 'exploitable' || current.status === 'under_investigation') {
        throw new ConflictError(`A '${current.status}' VEX statement is not reviewed; only a negative chain result is`);
      }
      await db
        .update(vexStatements)
        .set({ reviewedBy: input.reviewedBy, reviewedAt: input.nowIso, reviewNote: input.note })
        .where(and(eq(vexStatements.orgId, orgId), eq(vexStatements.id, id)))
        .run();
      return get(orgId, id);
    },
  };
}
