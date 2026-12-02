import { and, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client';
import { targetRulesOfEngagement } from '../../db/schema';
import { DEFAULT_RULES_OF_ENGAGEMENT, rulesOfEngagementSchema, type RulesOfEngagement } from '../../contracts/rulesOfEngagement';

export interface StoredRulesOfEngagement {
  targetId: string;
  rules: RulesOfEngagement;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface RulesOfEngagementRepository {
  /** Defaults when none were set. A stored row that no longer validates also reads as defaults. */
  get(orgId: string, targetId: string): Promise<StoredRulesOfEngagement>;
  put(orgId: string, targetId: string, rules: RulesOfEngagement, actorId: string, nowIso: string): Promise<StoredRulesOfEngagement>;
}

export function createRulesOfEngagementRepository(client: DatabaseClient): RulesOfEngagementRepository {
  return {
    async get(orgId, targetId) {
      const row = await client.db
        .select()
        .from(targetRulesOfEngagement)
        .where(and(eq(targetRulesOfEngagement.orgId, orgId), eq(targetRulesOfEngagement.targetId, targetId)))
        .get();
      if (!row) return { targetId, rules: DEFAULT_RULES_OF_ENGAGEMENT, updatedBy: null, updatedAt: null };
      let parsed: ReturnType<typeof rulesOfEngagementSchema.safeParse>;
      try {
        parsed = rulesOfEngagementSchema.safeParse(JSON.parse(row.rulesJson));
      } catch {
        parsed = rulesOfEngagementSchema.safeParse(null);
      }
      return { targetId, rules: parsed.success ? parsed.data : DEFAULT_RULES_OF_ENGAGEMENT, updatedBy: row.updatedBy, updatedAt: row.updatedAt };
    },
    async put(orgId, targetId, rules, actorId, nowIso) {
      const rulesJson = JSON.stringify(rulesOfEngagementSchema.parse(rules));
      await client.db
        .insert(targetRulesOfEngagement)
        .values({ orgId, targetId, rulesJson, updatedBy: actorId, updatedAt: nowIso })
        .onConflictDoUpdate({
          target: [targetRulesOfEngagement.orgId, targetRulesOfEngagement.targetId],
          set: { rulesJson, updatedBy: actorId, updatedAt: nowIso },
        });
      return { targetId, rules, updatedBy: actorId, updatedAt: nowIso };
    },
  };
}
