import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { campaigns } from '../../../db/schema';
import { NotFoundError } from '../../../core/context';
import {
  campaignPlaybookRunSchema,
  campaignSchema,
  type Campaign,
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
  nowIso: string;
}

export interface CampaignPatch {
  status?: CampaignStatus;
  playbookRuns?: CampaignPlaybookRun[];
  budgetStepsUsed?: number;
  closedAt?: string | null;
}

export interface CampaignRepository {
  create(input: CreateCampaignInput): Promise<Campaign>;
  get(orgId: string, campaignId: string): Promise<Campaign>;
  listByTarget(orgId: string, targetId: string, limit?: number): Promise<Campaign[]>;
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

    async update(orgId, campaignId, patch, nowIso) {
      await load(orgId, campaignId);
      await client.db
        .update(campaigns)
        .set({
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...(patch.playbookRuns !== undefined ? { playbookRunsJson: JSON.stringify(patch.playbookRuns) } : {}),
          ...(patch.budgetStepsUsed !== undefined ? { budgetStepsUsed: patch.budgetStepsUsed } : {}),
          ...(patch.closedAt !== undefined ? { closedAt: patch.closedAt } : {}),
          updatedAt: nowIso,
        })
        .where(and(eq(campaigns.orgId, orgId), eq(campaigns.id, campaignId)));
      return load(orgId, campaignId);
    },
  };
}
