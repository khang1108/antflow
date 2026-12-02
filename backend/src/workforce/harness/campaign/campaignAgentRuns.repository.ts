import { randomUUID } from 'node:crypto';
import { and, asc, count, eq, inArray, isNotNull, isNull, sum } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { ConflictError } from '../../../core/context';
import { campaignAgentRuns } from '../../../db/schema';

/**
 * One agent run inside a campaign. The row is opened when the run starts (finishedAt null) and
 * closed exactly once when it ends, fails, is stopped, or is swept as `interrupted`.
 */
export interface CampaignAgentRun {
  id: string;
  orgId: string;
  campaignId: string;
  /** The red-lead run that spawned this sub-agent; null for red-lead, orchestrator fallback and judge runs. */
  parentRunId: string | null;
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
  /** Null while the run is still open. */
  finishedAt: string | null;
}

/** Stop reason written by the sweeps for a run that never reported its own end. */
export const INTERRUPTED_STOP_REASON = 'interrupted';

export type OpenCampaignAgentRun = Pick<
  CampaignAgentRun,
  'orgId' | 'campaignId' | 'parentRunId' | 'agent' | 'workerId' | 'modelId' | 'effort' | 'playbookId' | 'startedAt'
>;

export type CampaignAgentRunResult = Pick<
  CampaignAgentRun,
  'steps' | 'inputTokens' | 'outputTokens' | 'estimatedUsd' | 'stopReason' | 'summary'
> & { finishedAt: string };

export interface CampaignAgentRunRepository {
  open(run: OpenCampaignAgentRun): Promise<CampaignAgentRun>;
  /** Closes an open run; a run that is already closed is never overwritten (ConflictError). */
  close(orgId: string, runId: string, result: CampaignAgentRunResult): Promise<CampaignAgentRun>;
  /** Closes every open run of a campaign as `interrupted`; returns how many rows it closed. */
  closeOpenForCampaign(orgId: string, campaignId: string, finishedAt: string): Promise<number>;
  /** Startup sweep: campaign runners live in-process, so no open run survives a restart. */
  closeAllOpen(finishedAt: string): Promise<number>;
  listByCampaign(orgId: string, campaignId: string): Promise<CampaignAgentRun[]>;
  listByWorkers(orgId: string, workerIds: readonly string[]): Promise<CampaignAgentRun[]>;
  /** Plan 7.7: per (owner worker, agent, model) totals across every campaign of the org. */
  costsByAgent(orgId: string): Promise<AgentCostSummary[]>;
}

export interface AgentCostSummary {
  workerId: string;
  agent: string;
  modelId: string;
  runs: number;
  steps: number;
  inputTokens: number;
  outputTokens: number;
  /** Null when no run of this group had a price (never borrowed from another model). */
  estimatedUsd: number | null;
}

const MAX_SUMMARY_CHARS = 2_000;

type Row = typeof campaignAgentRuns.$inferSelect;

function toRun(row: Row): CampaignAgentRun {
  return {
    id: row.id,
    orgId: row.orgId,
    campaignId: row.campaignId,
    parentRunId: row.parentRunId,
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
    async open(run) {
      const row: Row = {
        id: `car_${randomUUID()}`,
        ...run,
        steps: 0,
        inputTokens: 0,
        outputTokens: 0,
        estimatedUsd: null,
        stopReason: null,
        summary: null,
        finishedAt: null,
      };
      await dbClient.db.insert(campaignAgentRuns).values(row);
      return toRun(row);
    },
    async close(orgId, runId, result) {
      const closed = await dbClient.db
        .update(campaignAgentRuns)
        .set({ ...result, summary: result.summary ? result.summary.slice(0, MAX_SUMMARY_CHARS) : null })
        .where(and(eq(campaignAgentRuns.orgId, orgId), eq(campaignAgentRuns.id, runId), isNull(campaignAgentRuns.finishedAt)))
        .returning();
      const row = closed[0];
      if (!row) throw new ConflictError(`Agent run ${runId} is not open`);
      return toRun(row);
    },
    async closeOpenForCampaign(orgId, campaignId, finishedAt) {
      const closed = await dbClient.db
        .update(campaignAgentRuns)
        .set({ finishedAt, stopReason: INTERRUPTED_STOP_REASON })
        .where(and(eq(campaignAgentRuns.orgId, orgId), eq(campaignAgentRuns.campaignId, campaignId), isNull(campaignAgentRuns.finishedAt)))
        .returning({ id: campaignAgentRuns.id });
      return closed.length;
    },
    async closeAllOpen(finishedAt) {
      const closed = await dbClient.db
        .update(campaignAgentRuns)
        .set({ finishedAt, stopReason: INTERRUPTED_STOP_REASON })
        .where(isNull(campaignAgentRuns.finishedAt))
        .returning({ id: campaignAgentRuns.id });
      return closed.length;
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
    async costsByAgent(orgId) {
      const rows = await dbClient.db
        .select({
          workerId: campaignAgentRuns.workerId,
          agent: campaignAgentRuns.agent,
          modelId: campaignAgentRuns.modelId,
          runs: count(),
          steps: sum(campaignAgentRuns.steps),
          inputTokens: sum(campaignAgentRuns.inputTokens),
          outputTokens: sum(campaignAgentRuns.outputTokens),
          estimatedUsd: sum(campaignAgentRuns.estimatedUsd),
        })
        .from(campaignAgentRuns)
        // An open run has spent nothing yet; counting it would inflate `runs` mid-campaign.
        .where(and(eq(campaignAgentRuns.orgId, orgId), isNotNull(campaignAgentRuns.finishedAt)))
        .groupBy(campaignAgentRuns.workerId, campaignAgentRuns.agent, campaignAgentRuns.modelId)
        .all();
      return rows.map((row) => ({
        workerId: row.workerId,
        agent: row.agent,
        modelId: row.modelId,
        runs: Number(row.runs),
        steps: Number(row.steps ?? 0),
        inputTokens: Number(row.inputTokens ?? 0),
        outputTokens: Number(row.outputTokens ?? 0),
        estimatedUsd: row.estimatedUsd === null ? null : Number(row.estimatedUsd),
      }));
    },
  };
}
