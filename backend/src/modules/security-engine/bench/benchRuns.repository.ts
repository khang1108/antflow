import { and, desc, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { benchRuns as table } from '../../../db/schema';
import { benchRunSchema, type BenchRun } from '../contracts/incident';

/** Completed Bad Patch Bench runs, always scoped by orgId. */
export interface BenchRunsRepository {
  insert(orgId: string, run: BenchRun): Promise<void>;
  /** Newest completed run for the org (optionally for one target), or null. */
  latest(orgId: string, targetId?: string): Promise<BenchRun | null>;
}

export function createBenchRunsRepository(client: DatabaseClient): BenchRunsRepository {
  return {
    async insert(orgId, rawRun) {
      const run = benchRunSchema.parse(rawRun);
      await client.db.insert(table).values({
        id: run.id,
        orgId,
        targetId: run.targetId,
        badCaught: run.gate.badCaught,
        badTotal: run.gate.badTotal,
        falseRejects: run.gate.falseRejects,
        goodTotal: run.gate.goodTotal,
        baselineBadCaught: run.baseline.badCaught,
        resultJson: JSON.stringify(run),
        startedAt: run.startedAt,
        completedAt: run.completedAt,
      });
    },

    async latest(orgId, targetId) {
      const row = await client.db
        .select()
        .from(table)
        .where(and(eq(table.orgId, orgId), targetId ? eq(table.targetId, targetId) : undefined))
        .orderBy(desc(table.completedAt), desc(table.id))
        .get();
      return row ? benchRunSchema.parse(JSON.parse(row.resultJson) as unknown) : null;
    },
  };
}
