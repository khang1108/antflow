import { eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client';
import { systemOverrides } from '../../db/schema';
import { systemOverridesSchema, type SystemOverrides } from '../../contracts/system';

export interface SystemOverridesRepository {
  get(orgId: string): Promise<SystemOverrides | null>;
  put(orgId: string, overrides: SystemOverrides, updatedBy: string, nowIso: string): Promise<void>;
}

export function createSystemOverridesRepository(dbClient: DatabaseClient): SystemOverridesRepository {
  return {
    async get(orgId) {
      const row = await dbClient.db.select().from(systemOverrides).where(eq(systemOverrides.orgId, orgId)).get();
      if (!row) return null;
      try {
        const parsed = systemOverridesSchema.safeParse(JSON.parse(row.overridesJson) as unknown);
        // A corrupt document falls back to pure derivation instead of breaking every audit.
        return parsed.success ? parsed.data : null;
      } catch {
        return null;
      }
    },
    async put(orgId, overrides, updatedBy, nowIso) {
      const overridesJson = JSON.stringify(systemOverridesSchema.parse(overrides));
      await dbClient.db
        .insert(systemOverrides)
        .values({ orgId, overridesJson, updatedBy, updatedAt: nowIso })
        .onConflictDoUpdate({ target: systemOverrides.orgId, set: { overridesJson, updatedBy, updatedAt: nowIso } });
    },
  };
}
