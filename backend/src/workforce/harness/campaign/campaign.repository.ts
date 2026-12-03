import { randomUUID } from 'node:crypto';
import { and, desc, eq, isNull, type SQL } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { campaignAgentRuns, campaigns } from '../../../db/schema';
import { NotFoundError } from '../../../core/context';
import { INTERRUPTED_STOP_REASON } from './campaignAgentRuns.repository';
import {
  campaignPlaybookRunSchema,
  campaignSchema,
  TERMINAL_CAMPAIGN_STATUSES,
  type Campaign,
  type CampaignControl,
  type CampaignKind,
  type CampaignPlaybookRun,
  type CampaignStatus,
} from '../../../contracts/campaign';
import { z } from 'zod';
import { systemSnapshotMemberSchema, type SystemSnapshotMember } from '../../../contracts/system';

export interface CreateCampaignInput {
  orgId: string;
  targetId: string;
  /** Frozen at start (§14.11 invariant 4); a later onboarding never changes a running campaign. */
  systemId?: string;
  members?: readonly SystemSnapshotMember[];
  kind: CampaignKind;
  accountableHumanId: string;
  sessionId: string;
  applicablePlaybooks: ReadonlyArray<{ playbookId: string; playbookVersion: number; cellsGenerated: number }>;
  budgetStepsMax?: number;
  /** The signal that started this campaign (e.g. 'CVE-2025-29927'). */
  originRef?: string | null;
  nowIso: string;
}

export interface CampaignPatch {
  status?: CampaignStatus;
  playbookRuns?: CampaignPlaybookRun[];
  budgetStepsUsed?: number;
  closedAt?: string | null;
  control?: CampaignControl;
  stoppedAgents?: readonly string[];
}

export interface CampaignListFilter {
  targetId?: string;
  systemId?: string;
  kind?: CampaignKind;
  status?: CampaignStatus;
  limit?: number;
}

export interface CampaignRepository {
  create(input: CreateCampaignInput): Promise<Campaign>;
  get(orgId: string, campaignId: string): Promise<Campaign>;
  listByTarget(orgId: string, targetId: string, limit?: number): Promise<Campaign[]>;
  /** Org-wide list, newest first (plan 6.12). */
  list(orgId: string, filter?: CampaignListFilter): Promise<Campaign[]>;
  update(orgId: string, campaignId: string, patch: CampaignPatch, nowIso: string): Promise<Campaign>;
}

type CampaignRow = typeof campaigns.$inferSelect;

function toCampaign(row: CampaignRow): Campaign {
  return campaignSchema.parse({
    id: row.id,
    orgId: row.orgId,
    targetId: row.targetId,
    systemId: row.systemId,
    members: z.array(systemSnapshotMemberSchema).parse(JSON.parse(row.membersJson)),
    kind: row.kind,
    status: row.status,
    accountableHumanId: row.accountableHumanId,
    sessionId: row.sessionId,
    playbookRuns: z.array(campaignPlaybookRunSchema).parse(JSON.parse(row.playbookRunsJson)),
    budgetStepsUsed: row.budgetStepsUsed,
    budgetStepsMax: row.budgetStepsMax,
    control: row.control,
    stoppedAgents: z.array(z.string()).catch([]).parse(JSON.parse(row.stoppedAgentsJson)),
    originRef: row.originRef,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    closedAt: row.closedAt,
  });
}

export function createCampaignRepository(client: DatabaseClient): CampaignRepository {
  async function load(orgId: string, campaignId: string): Promise<Campaign> {
    const row = await client.db
      .select()
      .from(campaigns)
      .where(and(eq(campaigns.orgId, orgId), eq(campaigns.id, campaignId)))
      .get();
    if (!row) throw new NotFoundError(`Campaign '${campaignId}' not found`);
    return toCampaign(row);
  }

  return {
    async create(input) {
      const id = `camp_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
      const playbookRuns: CampaignPlaybookRun[] = input.applicablePlaybooks.map((p) => ({
        playbookId: p.playbookId,
        playbookVersion: p.playbookVersion,
        status: 'pending',
        cellsGenerated: p.cellsGenerated,
        cellsRun: 0,
        cellResults: [],
        dynamicCells: [],
        startedAt: null,
        completedAt: null,
      }));
      await client.db.insert(campaigns).values({
        id,
        orgId: input.orgId,
        targetId: input.targetId,
        systemId: input.systemId ?? null,
        membersJson: JSON.stringify(z.array(systemSnapshotMemberSchema).parse(input.members ?? [])),
        kind: input.kind,
        status: 'running',
        accountableHumanId: input.accountableHumanId,
        sessionId: input.sessionId,
        playbookRunsJson: JSON.stringify(playbookRuns),
        budgetStepsUsed: 0,
        budgetStepsMax: input.budgetStepsMax ?? 400,
        originRef: input.originRef ?? null,
        createdAt: input.nowIso,
        updatedAt: input.nowIso,
        closedAt: null,
      });
      return load(input.orgId, id);
    },

    get: load,

    async listByTarget(orgId, targetId, limit = 20) {
      const rows = await client.db
        .select()
        .from(campaigns)
        .where(and(eq(campaigns.orgId, orgId), eq(campaigns.targetId, targetId)))
        .orderBy(desc(campaigns.createdAt))
        .limit(limit)
        .all();
      return rows.map(toCampaign);
    },

    async list(orgId, filter = {}) {
      const where: SQL[] = [eq(campaigns.orgId, orgId)];
      if (filter.targetId) where.push(eq(campaigns.targetId, filter.targetId));
      if (filter.systemId) where.push(eq(campaigns.systemId, filter.systemId));
      if (filter.kind) where.push(eq(campaigns.kind, filter.kind));
      if (filter.status) where.push(eq(campaigns.status, filter.status));
      const rows = await client.db
        .select()
        .from(campaigns)
        .where(and(...where))
        .orderBy(desc(campaigns.createdAt))
        .limit(Math.min(Math.max(filter.limit ?? 50, 1), 200))
        .all();
      return rows.map(toCampaign);
    },

    async update(orgId, campaignId, patch, nowIso) {
      await load(orgId, campaignId);
      await client.withTransaction(async () => {
        await client.db
          .update(campaigns)
          .set({
            ...(patch.status !== undefined ? { status: patch.status } : {}),
            ...(patch.playbookRuns !== undefined ? { playbookRunsJson: JSON.stringify(patch.playbookRuns) } : {}),
            ...(patch.budgetStepsUsed !== undefined ? { budgetStepsUsed: patch.budgetStepsUsed } : {}),
            ...(patch.closedAt !== undefined ? { closedAt: patch.closedAt } : {}),
            ...(patch.control !== undefined ? { control: patch.control } : {}),
            ...(patch.stoppedAgents !== undefined ? { stoppedAgentsJson: JSON.stringify([...patch.stoppedAgents]) } : {}),
            updatedAt: nowIso,
          })
          .where(and(eq(campaigns.orgId, orgId), eq(campaigns.id, campaignId)));
        // Plan §3.5: a closed campaign has no running agent; a run still open never reported its end.
        if (patch.status !== undefined && TERMINAL_CAMPAIGN_STATUSES.has(patch.status)) {
          await client.db
            .update(campaignAgentRuns)
            .set({ finishedAt: nowIso, stopReason: INTERRUPTED_STOP_REASON })
            .where(and(eq(campaignAgentRuns.orgId, orgId), eq(campaignAgentRuns.campaignId, campaignId), isNull(campaignAgentRuns.finishedAt)));
        }
      });
      return load(orgId, campaignId);
    },
  };
}
