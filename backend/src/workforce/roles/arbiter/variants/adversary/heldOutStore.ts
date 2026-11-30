import { and, asc, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../../../../db/client';
import { adversaryVariants } from '../../../../../db/schema';
import { variantScenarioSchema, type VariantScenario } from '../../../../../contracts/incident';
import type { AdversaryVariantKey } from './adversaryWriter';

/**
 * Read side of the `variant-adversary` held-out store (design §9). Only
 * `workforce/roles/arbiter/trustGate.ts` may import this module (static-import test in
 * engagementLoop.test.ts): Blue and Red never see these scenarios, their ids or their count.
 */
export async function loadAdversaryHeldOutVariants(
  client: DatabaseClient,
  key: AdversaryVariantKey,
): Promise<VariantScenario[]> {
  const rows = await client.db
    .select({ scenarioJson: adversaryVariants.scenarioJson })
    .from(adversaryVariants)
    .where(
      and(
        eq(adversaryVariants.orgId, key.orgId),
        eq(adversaryVariants.incidentId, key.incidentId),
        eq(adversaryVariants.findingKey, key.findingKey),
      ),
    )
    .orderBy(asc(adversaryVariants.createdAt))
    .all();
  return rows.flatMap((row) => {
    try {
      const parsed = variantScenarioSchema.safeParse(JSON.parse(row.scenarioJson));
      return parsed.success ? [parsed.data] : [];
    } catch {
      return [];
    }
  });
}
