import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { campaignAgentRuns } from '../../../db/schema';

/** One finished (or failed) agent run inside a campaign; written as soon as the run ends. */
export interface CampaignAgentRun {
  id: string;
  orgId: string;
  campaignId: string;
  agent: string;
  workerId: string;
  modelId: string;
  effort: string | null;
  playbookId: string | null;
  steps: number;
  inputTokens: number;
  outputTokens: number;
  /** Null when the model has no price in the registry (never borrowed from another model). */
  estimatedUsd: number | null;
  stopReason: string | null;
  summary: string | null;
  startedAt: string;
  finishedAt: string;
}

export type NewCampaignAgentRun = Omit<CampaignAgentRun, 'id'>;

export interface CampaignAgentRunRepository {
  record(run: NewCampaignAgentRun): Promise<CampaignAgentRun>;
  listByCampaign(orgId: string, campaignId: string): Promise<CampaignAgentRun[]>;
  listByWorkers(orgId: string, workerIds: readonly string[]): Promise<CampaignAgentRun[]>;
}

const MAX_SUMMARY_CHARS = 2_000;

type Row = typeof campaignAgentRuns.$inferSelect;

function toRun(row: Row): CampaignAgentRun {
  return {
    id: row.id,
    orgId: row.orgId,
    campaignId: row.campaignId,
    agent: row.agent,
    workerId: row.workerId,
    modelId: row.modelId,
    effort: row.effort,
    playbookId: row.playbookId,
    steps: row.steps,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    estimatedUsd: row.estimatedUsd,
    stopReason: row.stopReason,
    summary: row.summary,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
  };
}

export function createCampaignAgentRunRepository(dbClient: DatabaseClient): CampaignAgentRunRepository {
  return {
    async record(run) {
      const row: Row = {
        id: `car_${randomUUID()}`,
        ...run,
        summary: run.summary ? run.summary.slice(0, MAX_SUMMARY_CHARS) : null,
      };
      await dbClient.db.insert(campaignAgentRuns).values(row);
      return toRun(row);
    },
    async listByCampaign(orgId, campaignId) {
      const rows = await dbClient.db
        .select()
        .from(campaignAgentRuns)
        .where(and(eq(campaignAgentRuns.orgId, orgId), eq(campaignAgentRuns.campaignId, campaignId)))
        .orderBy(asc(campaignAgentRuns.startedAt))
        .all();
      return rows.map(toRun);
    },
    async listByWorkers(orgId, workerIds) {
      if (workerIds.length === 0) return [];
      const rows = await dbClient.db
        .select()
        .from(campaignAgentRuns)
        .where(and(eq(campaignAgentRuns.orgId, orgId), inArray(campaignAgentRuns.workerId, [...workerIds])))
        .all();
      return rows.map(toRun);
    },
  };
}
