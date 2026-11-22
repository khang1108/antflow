import { randomUUID } from 'node:crypto';
import { and, desc, eq, gt, lte } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client';
import { remediationPolicies as table } from '../../db/schema';
import { remediationPolicySchema, type RemediationPolicy } from '../security-engine/contracts/incident';
import type { RequestContext } from '../../repositories/types';

function map(row: typeof table.$inferSelect): RemediationPolicy {
  return remediationPolicySchema.parse({ ...row, requiredChecks: JSON.parse(row.requiredChecksJson) as unknown });
}
export function createPoliciesRepository(client: DatabaseClient) {
  return {
    async create(ctx: RequestContext, input: Pick<RemediationPolicy, 'targetId' | 'githubRepo' | 'expiresAt' | 'requiredChecks'>, nowIso: string) {
      const row = { id: `pol_${randomUUID()}`, orgId: ctx.orgId, ...input,
        allowedAction: 'open_draft_pr', branchPrefix: 'antflow/fix-', requiredChecksJson: JSON.stringify(input.requiredChecks),
        status: 'active', signedBy: ctx.actorId, signedAt: nowIso, createdAt: nowIso, updatedAt: nowIso };
      await client.db.insert(table).values(row);
      return map({ ...row, revokedAt: null, revokedBy: null });
    },
    async findById(orgId: string, id: string) {
      const row = await client.db.select().from(table).where(and(eq(table.orgId, orgId), eq(table.id, id))).get();
      return row ? map(row) : null;
    },
    async listByOrg(orgId: string, filters: { targetId?: string; status?: string } = {}) {
      const rows = await client.db.select().from(table).where(and(eq(table.orgId, orgId),
        filters.targetId ? eq(table.targetId, filters.targetId) : undefined,
        filters.status ? eq(table.status, filters.status) : undefined)).orderBy(desc(table.signedAt), desc(table.id));
      return rows.map(map);
    },
    async findActiveForRepo(orgId: string, targetId: string, githubRepo: string, nowIso: string) {
      const row = await client.db.select().from(table).where(and(eq(table.orgId, orgId), eq(table.targetId, targetId),
        eq(table.githubRepo, githubRepo), eq(table.status, 'active'), gt(table.expiresAt, nowIso)))
        .orderBy(desc(table.signedAt), desc(table.id)).get();
      return row ? map(row) : null;
    },
    /** Marks active policies past their expiry as `expired`; returns the ids that changed. */
    async expireStale(orgId: string, nowIso: string) {
      const stale = and(eq(table.orgId, orgId), eq(table.status, 'active'), lte(table.expiresAt, nowIso));
      const rows = await client.db.select({ id: table.id }).from(table).where(stale);
      if (rows.length) await client.db.update(table).set({ status: 'expired', updatedAt: nowIso }).where(stale);
      return rows.map(row => row.id);
    },
    async revoke(ctx: RequestContext, id: string, nowIso: string) {
      await client.db.update(table).set({ status: 'revoked', revokedAt: nowIso, revokedBy: ctx.actorId, updatedAt: nowIso })
        .where(and(eq(table.orgId, ctx.orgId), eq(table.id, id), eq(table.status, 'active')));
    },
  };
}
export type PoliciesRepository = ReturnType<typeof createPoliciesRepository>;
