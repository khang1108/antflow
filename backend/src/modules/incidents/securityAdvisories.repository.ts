import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client';
import { securityAdvisories } from '../../db/schema';
import type { RequestContext } from '../../repositories/types';
import { advisoryDigestSchema, type AdvisoryDigest } from '../security-engine/contracts/incident';
import type { OsvAdvisoryCore } from '../security-engine/intel/osv';

export type AdvisoryStatus = 'received' | 'not_affected' | 'incident_opened';

export interface SecurityAdvisoryRecord {
  id: string;
  orgId: string;
  advisoryId: string;
  aliases: string[];
  ecosystem: string;
  packageName: string;
  severity: string;
  rawPayloadJson: string;
  digest: AdvisoryDigest | null;
  status: AdvisoryStatus;
  receivedAt: string;
}

export interface SecurityAdvisoriesRepository {
  upsertReceived(
    ctx: RequestContext,
    input: { core: OsvAdvisoryCore; rawPayloadJson: string; nowIso: string },
  ): Promise<{ record: SecurityAdvisoryRecord; created: boolean }>;
  getByAdvisoryId(orgId: string, advisoryId: string): Promise<SecurityAdvisoryRecord | null>;
  listByOrg(orgId: string): Promise<SecurityAdvisoryRecord[]>;
  updateStatus(orgId: string, advisoryId: string, status: AdvisoryStatus): Promise<void>;
  setDigest(orgId: string, advisoryId: string, digest: AdvisoryDigest): Promise<void>;
}

function mapRow(row: typeof securityAdvisories.$inferSelect): SecurityAdvisoryRecord {
  return {
    id: row.id,
    orgId: row.orgId,
    advisoryId: row.advisoryId,
    aliases: JSON.parse(row.aliasesJson) as string[],
    ecosystem: row.ecosystem,
    packageName: row.packageName,
    severity: row.severity,
    rawPayloadJson: row.rawPayloadJson,
    digest: row.digestJson ? advisoryDigestSchema.parse(JSON.parse(row.digestJson)) : null,
    status: row.status as AdvisoryStatus,
    receivedAt: row.receivedAt,
  };
}

export function createSecurityAdvisoriesRepository(
  client: DatabaseClient,
): SecurityAdvisoriesRepository {
  async function get(orgId: string, advisoryId: string) {
    const row = await client.db
      .select()
      .from(securityAdvisories)
      .where(and(eq(securityAdvisories.orgId, orgId), eq(securityAdvisories.advisoryId, advisoryId)))
      .get();
    return row ? mapRow(row) : null;
  }

  return {
    async upsertReceived(ctx, input) {
      const existing = await get(ctx.orgId, input.core.advisoryId);
      if (existing) return { record: existing, created: false };

      await client.db.insert(securityAdvisories).values({
        id: `adv_${randomUUID()}`,
        orgId: ctx.orgId,
        advisoryId: input.core.advisoryId,
        aliasesJson: JSON.stringify(input.core.aliases),
        ecosystem: input.core.ecosystem,
        packageName: input.core.package,
        severity: input.core.severity,
        rawPayloadJson: input.rawPayloadJson,
        digestJson: null,
        status: 'received',
        receivedAt: input.nowIso,
        createdAt: input.nowIso,
      });
      return { record: (await get(ctx.orgId, input.core.advisoryId))!, created: true };
    },

    getByAdvisoryId: get,

    async listByOrg(orgId) {
      const rows = await client.db
        .select()
        .from(securityAdvisories)
        .where(eq(securityAdvisories.orgId, orgId))
        .orderBy(desc(securityAdvisories.receivedAt));
      return rows.map(mapRow);
    },

    async updateStatus(orgId, advisoryId, status) {
      await client.db
        .update(securityAdvisories)
        .set({ status })
        .where(and(eq(securityAdvisories.orgId, orgId), eq(securityAdvisories.advisoryId, advisoryId)));
    },

    async setDigest(orgId, advisoryId, digest) {
      await client.db
        .update(securityAdvisories)
        .set({ digestJson: JSON.stringify(digest) })
        .where(and(eq(securityAdvisories.orgId, orgId), eq(securityAdvisories.advisoryId, advisoryId)));
    },
  };
}
