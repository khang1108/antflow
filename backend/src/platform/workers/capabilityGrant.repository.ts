import { randomUUID } from 'node:crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client';
import { workerCapabilityGrants } from '../../db/schema';
import { NotFoundError, type RequestContext } from '../../core/context';

export type GrantEffect = 'allow' | 'require_approval' | 'deny';

export interface CapabilityGrantRecord {
  id: string;
  orgId: string;
  workerId: string;
  effect: GrantEffect;
  resourceScope: string;
  actionScope: string;
  conditions: Record<string, unknown>;
  issuerPrincipalId: string;
  policyVersion: string;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface CreateCapabilityGrantInput {
  effect: GrantEffect;
  resourceScope: string;
  actionScope: string;
  conditions?: Record<string, unknown>;
  policyVersion: string;
  expiresAt?: string | null;
}

export interface CapabilityGrantRepository {
  listByWorker(orgId: string, workerId: string): Promise<CapabilityGrantRecord[]>;
  listActiveByWorker(
    orgId: string,
    workerId: string,
    nowIso: string,
  ): Promise<CapabilityGrantRecord[]>;
  /**
   * Returns all non-revoked, non-expired grants INCLUDING explicit 'deny' entries so
   * evaluateWorkerGrantDecision() can enforce hard_deny > explicit deny > require_approval > allow.
   */
  listEffectiveByWorker(
    orgId: string,
    workerId: string,
    nowIso: string,
  ): Promise<CapabilityGrantRecord[]>;
  getById(orgId: string, grantId: string): Promise<CapabilityGrantRecord | null>;
  createMany(
    ctx: RequestContext,
    workerId: string,
    grants: CreateCapabilityGrantInput[],
  ): Promise<CapabilityGrantRecord[]>;
  revoke(
    ctx: RequestContext,
    input: { workerId: string; grantId: string; revokedAt: string },
  ): Promise<CapabilityGrantRecord>;
}

function mapGrantRow(
  row: typeof workerCapabilityGrants.$inferSelect,
): CapabilityGrantRecord {
  return {
    id: row.id,
    orgId: row.orgId,
    workerId: row.workerId,
    effect: row.effect as GrantEffect,
    resourceScope: row.resourceScope,
    actionScope: row.actionScope,
    conditions: JSON.parse(row.conditionsJson || '{}') as Record<string, unknown>,
    issuerPrincipalId: row.issuerPrincipalId,
    policyVersion: row.policyVersion,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt,
    createdAt: row.createdAt,
  };
}

export function createCapabilityGrantRepository(
  client: DatabaseClient,
): CapabilityGrantRepository {
  return {
    async listByWorker(orgId, workerId) {
      const rows = await client.db
        .select()
        .from(workerCapabilityGrants)
        .where(
          and(
            eq(workerCapabilityGrants.orgId, orgId),
            eq(workerCapabilityGrants.workerId, workerId),
          ),
        )
        .orderBy(desc(workerCapabilityGrants.createdAt))
        .all();
      return rows.map(mapGrantRow);
    },

    async listActiveByWorker(orgId, workerId, nowIso) {
      const rows = await client.db
        .select()
        .from(workerCapabilityGrants)
        .where(
          and(
            eq(workerCapabilityGrants.orgId, orgId),
            eq(workerCapabilityGrants.workerId, workerId),
            isNull(workerCapabilityGrants.revokedAt),
          ),
        )
        .orderBy(desc(workerCapabilityGrants.createdAt))
        .all();

      return rows
        .map(mapGrantRow)
        .filter(
          (row) =>
            row.effect !== 'deny' && (!row.expiresAt || row.expiresAt > nowIso),
        );
    },

    async listEffectiveByWorker(orgId, workerId, nowIso) {
      const rows = await client.db
        .select()
        .from(workerCapabilityGrants)
        .where(
          and(
            eq(workerCapabilityGrants.orgId, orgId),
            eq(workerCapabilityGrants.workerId, workerId),
            isNull(workerCapabilityGrants.revokedAt),
          ),
        )
        .orderBy(desc(workerCapabilityGrants.createdAt))
        .all();

      return rows
        .map(mapGrantRow)
        .filter((row) => !row.expiresAt || row.expiresAt > nowIso);
    },

    async getById(orgId, grantId) {
      const row = await client.db
        .select()
        .from(workerCapabilityGrants)
        .where(
          and(
            eq(workerCapabilityGrants.orgId, orgId),
            eq(workerCapabilityGrants.id, grantId),
          ),
        )
        .get();
      return row ? mapGrantRow(row) : null;
    },

    async createMany(ctx, workerId, grants) {
      if (grants.length === 0) return [];
      const now = new Date().toISOString();
      const records: CapabilityGrantRecord[] = grants.map((grant) => ({
        id: `grn_${randomUUID()}`,
        orgId: ctx.orgId,
        workerId,
        effect: grant.effect,
        resourceScope: grant.resourceScope,
        actionScope: grant.actionScope,
        conditions: grant.conditions ?? {},
        issuerPrincipalId: ctx.actorId,
        policyVersion: grant.policyVersion,
        expiresAt: grant.expiresAt ?? null,
        revokedAt: null,
        createdAt: now,
      }));

      await client.db.insert(workerCapabilityGrants).values(
        records.map((r) => ({
          id: r.id,
          orgId: r.orgId,
          workerId: r.workerId,
          effect: r.effect,
          resourceScope: r.resourceScope,
          actionScope: r.actionScope,
          conditionsJson: JSON.stringify(r.conditions),
          issuerPrincipalId: r.issuerPrincipalId,
          policyVersion: r.policyVersion,
          expiresAt: r.expiresAt,
          revokedAt: r.revokedAt,
          createdAt: r.createdAt,
        })),
      );
      return records;
    },

    async revoke(ctx, input) {
      const existing = await client.db
        .select()
        .from(workerCapabilityGrants)
        .where(
          and(
            eq(workerCapabilityGrants.orgId, ctx.orgId),
            eq(workerCapabilityGrants.workerId, input.workerId),
            eq(workerCapabilityGrants.id, input.grantId),
          ),
        )
        .get();

      if (!existing) {
        throw new NotFoundError(
          `Capability grant ${input.grantId} not found for worker ${input.workerId}`,
        );
      }

      if (existing.revokedAt) {
        return mapGrantRow(existing);
      }

      await client.db
        .update(workerCapabilityGrants)
        .set({ revokedAt: input.revokedAt })
        .where(
          and(
            eq(workerCapabilityGrants.orgId, ctx.orgId),
            eq(workerCapabilityGrants.workerId, input.workerId),
            eq(workerCapabilityGrants.id, input.grantId),
          ),
        );

      return {
        ...mapGrantRow(existing),
        revokedAt: input.revokedAt,
      };
    },
  };
}
