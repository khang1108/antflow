import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../../../../../db/client';
import { adversaryVariants } from '../../../../../db/schema';
import { variantScenarioSchema, type VariantScenario } from '../../../../../contracts/incident';

/** Per finding: enough to catch an overfitted patch, small enough to keep G3 sandbox time bounded. */
export const MAX_ADVERSARY_VARIANTS = 6;

export interface AdversaryVariantKey {
  orgId: string;
  incidentId: string;
  findingKey: string;
}

/**
 * Write side of the `variant-adversary` store. Deliberately exposes no read of the scenarios:
 * only `heldOutStore.ts` (imported by the Trust Gate alone) can load them back.
 */
export async function countAdversaryVariants(client: DatabaseClient, key: AdversaryVariantKey): Promise<number> {
  const row = await client.db
    .select({ count: sql<number>`count(*)` })
    .from(adversaryVariants)
    .where(
      and(
        eq(adversaryVariants.orgId, key.orgId),
        eq(adversaryVariants.incidentId, key.incidentId),
        eq(adversaryVariants.findingKey, key.findingKey),
      ),
    )
    .get();
  return Number(row?.count ?? 0);
}

/** Stores up to MAX_ADVERSARY_VARIANTS schema-valid scenarios; returns how many were kept. */
export async function saveAdversaryVariants(
  client: DatabaseClient,
  key: AdversaryVariantKey,
  input: { scenarios: readonly unknown[]; workerId: string; nowIso: string },
): Promise<number> {
  const valid: VariantScenario[] = [];
  const seenIds = new Set<string>();
  for (const raw of input.scenarios) {
    const parsed = variantScenarioSchema.safeParse(raw);
    if (!parsed.success || seenIds.has(parsed.data.id)) continue;
    seenIds.add(parsed.data.id);
    valid.push(parsed.data);
    if (valid.length >= MAX_ADVERSARY_VARIANTS) break;
  }
  for (const scenario of valid) {
    await client.db
      .insert(adversaryVariants)
      .values({
        id: `advv_${randomUUID()}`,
        orgId: key.orgId,
        incidentId: key.incidentId,
        findingKey: key.findingKey,
        // Ids are re-prefixed so they never collide with (or reveal) Red's public variant ids.
        scenarioJson: JSON.stringify({ ...scenario, id: `held-adv-${scenario.id}`.slice(0, 120) }),
        createdByWorkerId: input.workerId,
        createdAt: input.nowIso,
      })
      .run();
  }
  return valid.length;
}
