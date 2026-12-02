import { randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client';
import { businessInvariants } from '../../db/schema';
import { NotFoundError } from '../../core/errors';
import { businessInvariantSchema, type BusinessInvariant } from '../../contracts/campaign';

export interface BusinessInvariantsRepository {
  create(input: { orgId: string; targetId: string; statement: string; declaredBy: string; nowIso: string }): Promise<BusinessInvariant>;
  get(orgId: string, id: string): Promise<BusinessInvariant>;
  listByTarget(orgId: string, targetId: string): Promise<BusinessInvariant[]>;
  /** A new frozen check replaces the old one and clears any earlier review. */
  setFrozenCheck(orgId: string, id: string, frozenCheck: NonNullable<BusinessInvariant['frozenCheck']>, nowIso: string): Promise<BusinessInvariant>;
  markReviewed(orgId: string, id: string, reviewedBy: string, nowIso: string): Promise<BusinessInvariant>;
  remove(orgId: string, id: string): Promise<void>;
}

type Row = typeof businessInvariants.$inferSelect;

function toInvariant(row: Row): BusinessInvariant {
  return businessInvariantSchema.parse({
    id: row.id,
    orgId: row.orgId,
    targetId: row.targetId,
    statement: row.statement,
    declaredBy: row.declaredBy,
    frozenCheck: row.frozenCheckJson ? JSON.parse(row.frozenCheckJson) : null,
    reviewedBy: row.reviewedBy,
    reviewedAt: row.reviewedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

export function createBusinessInvariantsRepository(client: DatabaseClient): BusinessInvariantsRepository {
  async function get(orgId: string, id: string): Promise<BusinessInvariant> {
    const row = await client.db
      .select()
      .from(businessInvariants)
      .where(and(eq(businessInvariants.orgId, orgId), eq(businessInvariants.id, id)))
      .get();
    if (!row) throw new NotFoundError(`Business invariant '${id}' not found`);
    return toInvariant(row);
  }

  return {
    async create(input) {
      const id = `binv_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
      await client.db.insert(businessInvariants).values({
        id,
        orgId: input.orgId,
        targetId: input.targetId,
        statement: input.statement,
        declaredBy: input.declaredBy,
        frozenCheckJson: null,
        reviewedBy: null,
        reviewedAt: null,
        createdAt: input.nowIso,
        updatedAt: input.nowIso,
      });
      return get(input.orgId, id);
    },

    get,

    async listByTarget(orgId, targetId) {
      const rows = await client.db
        .select()
        .from(businessInvariants)
        .where(and(eq(businessInvariants.orgId, orgId), eq(businessInvariants.targetId, targetId)))
        .orderBy(asc(businessInvariants.createdAt))
        .all();
      return rows.map(toInvariant);
    },

    async setFrozenCheck(orgId, id, frozenCheck, nowIso) {
      await get(orgId, id);
      await client.db
        .update(businessInvariants)
        .set({ frozenCheckJson: JSON.stringify(frozenCheck), reviewedBy: null, reviewedAt: null, updatedAt: nowIso })
        .where(and(eq(businessInvariants.orgId, orgId), eq(businessInvariants.id, id)));
      return get(orgId, id);
    },

    async markReviewed(orgId, id, reviewedBy, nowIso) {
      await client.db
        .update(businessInvariants)
        .set({ reviewedBy, reviewedAt: nowIso, updatedAt: nowIso })
        .where(and(eq(businessInvariants.orgId, orgId), eq(businessInvariants.id, id)));
      return get(orgId, id);
    },

    async remove(orgId, id) {
      await get(orgId, id);
      await client.db
        .delete(businessInvariants)
        .where(and(eq(businessInvariants.orgId, orgId), eq(businessInvariants.id, id)));
    },
  };
}
