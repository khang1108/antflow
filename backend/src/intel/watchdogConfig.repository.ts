import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../db/client';
import { threatBulletins, threatHuntRuns, watchdogConfigs } from '../db/schema';
import type { AdvisorySeverity } from '../engine/contracts/incident';
import type { AttackPatternCard } from './curatedBulletins';
import type {
  ThreatBulletinRecord,
  ThreatHuntOutcome,
  ThreatHuntRunRecord,
  UpdateWatchdogConfigInput,
  WatchdogConfig,
} from './threatPatternEngine';

function toConfig(row: typeof watchdogConfigs.$inferSelect): WatchdogConfig {
  return {
    orgId: row.orgId,
    enabled: row.enabled === 1,
    paused: row.paused === 1,
    osvEnabled: row.osvEnabled === 1,
    threatIntelEnabled: row.threatIntelEnabled === 1,
    gitSyncEnabled: row.gitSyncEnabled === 1,
    intervalMinutes: row.intervalMinutes,
    minSeverity: row.minSeverity as AdvisorySeverity,
    maxCampaignsPerTick: row.maxCampaignsPerTick,
    lastTickAt: row.lastTickAt ?? null,
    nextTickAt: row.nextTickAt ?? null,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
  };
}

function toBulletin(row: typeof threatBulletins.$inferSelect): ThreatBulletinRecord {
  return {
    id: row.id,
    orgId: row.orgId,
    bulletinKey: row.bulletinKey,
    sourceKind: row.sourceKind as ThreatBulletinRecord['sourceKind'],
    title: row.title,
    severity: row.severity as AdvisorySeverity,
    cweId: row.cweId,
    sourceUrl: row.sourceUrl ?? null,
    rawSummary: row.rawSummary,
    patternCard: JSON.parse(row.patternCardJson) as AttackPatternCard,
    status: row.status as ThreatBulletinRecord['status'],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toHuntRun(row: typeof threatHuntRuns.$inferSelect): ThreatHuntRunRecord {
  return {
    id: row.id,
    orgId: row.orgId,
    bulletinId: row.bulletinId,
    targetId: row.targetId,
    headCommit: row.headCommit,
    trigger: row.trigger as 'auto' | 'manual',
    prefilterMatched: row.prefilterMatched === 1,
    prefilterReason: row.prefilterReason,
    outcome: row.outcome as ThreatHuntOutcome,
    incidentId: row.incidentId ?? null,
    matchedFiles: JSON.parse(row.matchedFilesJson) as string[],
    createdAt: row.createdAt,
  };
}

export function createWatchdogRepository(dbClient: DatabaseClient) {
  return {
    async getOrDefaultConfig(orgId: string, nowIso: string): Promise<WatchdogConfig> {
      const [row] = await dbClient.db
        .select()
        .from(watchdogConfigs)
        .where(eq(watchdogConfigs.orgId, orgId))
        .limit(1);
      if (row) return toConfig(row);
      return {
        orgId,
        enabled: false,
        paused: false,
        osvEnabled: true,
        threatIntelEnabled: true,
        gitSyncEnabled: false,
        intervalMinutes: 15,
        minSeverity: 'HIGH',
        maxCampaignsPerTick: 4,
        lastTickAt: null,
        nextTickAt: null,
        updatedAt: nowIso,
        updatedBy: 'system',
      };
    },

    async upsertConfig(
      orgId: string,
      actorId: string,
      patch: UpdateWatchdogConfigInput,
      nowIso: string,
    ): Promise<WatchdogConfig> {
      return dbClient.withTransaction(async () => {
        const current = await this.getOrDefaultConfig(orgId, nowIso);
        const next: WatchdogConfig = {
          ...current,
          ...patch,
          updatedAt: nowIso,
          updatedBy: actorId,
        };
        if (!next.enabled || next.paused) {
          next.nextTickAt = null;
        } else if (
          !current.enabled ||
          current.paused ||
          patch.intervalMinutes !== undefined ||
          !next.nextTickAt
        ) {
          next.nextTickAt = new Date(Date.parse(nowIso) + next.intervalMinutes * 60_000).toISOString();
        }

        const [existing] = await dbClient.db
          .select({ orgId: watchdogConfigs.orgId })
          .from(watchdogConfigs)
          .where(eq(watchdogConfigs.orgId, orgId))
          .limit(1);

        const values = {
          orgId,
          enabled: next.enabled ? 1 : 0,
          paused: next.paused ? 1 : 0,
          osvEnabled: next.osvEnabled ? 1 : 0,
          threatIntelEnabled: next.threatIntelEnabled ? 1 : 0,
          gitSyncEnabled: next.gitSyncEnabled ? 1 : 0,
          intervalMinutes: next.intervalMinutes,
          minSeverity: next.minSeverity,
          maxCampaignsPerTick: next.maxCampaignsPerTick,
          lastTickAt: next.lastTickAt,
          nextTickAt: next.nextTickAt,
          updatedAt: next.updatedAt,
          updatedBy: next.updatedBy,
        };

        if (existing) {
          await dbClient.db
            .update(watchdogConfigs)
            .set(values)
            .where(eq(watchdogConfigs.orgId, orgId));
        } else {
          await dbClient.db.insert(watchdogConfigs).values(values);
        }
        return next;
      });
    },

    async markTickTimestamps(
      orgId: string,
      lastTickAt: string,
      nextTickAt: string | null,
      actorId = 'system',
    ): Promise<void> {
      await dbClient.withTransaction(async () => {
        const [existing] = await dbClient.db
          .select({
            orgId: watchdogConfigs.orgId,
            enabled: watchdogConfigs.enabled,
            paused: watchdogConfigs.paused,
          })
          .from(watchdogConfigs)
          .where(eq(watchdogConfigs.orgId, orgId))
          .limit(1);

        if (existing) {
          const effectiveNextTickAt =
            existing.enabled === 1 && existing.paused === 0 ? nextTickAt : null;
          await dbClient.db
            .update(watchdogConfigs)
            .set({ lastTickAt, nextTickAt: effectiveNextTickAt, updatedAt: lastTickAt })
            .where(eq(watchdogConfigs.orgId, orgId));
        } else {
          const defaults = await this.getOrDefaultConfig(orgId, lastTickAt);
          await dbClient.db.insert(watchdogConfigs).values({
            orgId,
            enabled: defaults.enabled ? 1 : 0,
            paused: defaults.paused ? 1 : 0,
            osvEnabled: defaults.osvEnabled ? 1 : 0,
            threatIntelEnabled: defaults.threatIntelEnabled ? 1 : 0,
            gitSyncEnabled: defaults.gitSyncEnabled ? 1 : 0,
            intervalMinutes: defaults.intervalMinutes,
            minSeverity: defaults.minSeverity,
            maxCampaignsPerTick: defaults.maxCampaignsPerTick,
            lastTickAt,
            nextTickAt: defaults.enabled && !defaults.paused ? nextTickAt : null,
            updatedAt: lastTickAt,
            updatedBy: actorId,
          });
        }
      });
    },

    async listDueConfigs(nowIso: string): Promise<WatchdogConfig[]> {
      const rows = await dbClient.db
        .select()
        .from(watchdogConfigs)
        .where(and(eq(watchdogConfigs.enabled, 1), eq(watchdogConfigs.paused, 0)));
      return rows
        .map(toConfig)
        .filter((c) => !c.nextTickAt || c.nextTickAt <= nowIso);
    },

    async upsertBulletin(
      orgId: string,
      input: {
        bulletinKey: string;
        sourceKind: ThreatBulletinRecord['sourceKind'];
        title: string;
        severity: AdvisorySeverity;
        cweId: string;
        sourceUrl: string | null;
        rawSummary: string;
        patternCard: AttackPatternCard;
        status: ThreatBulletinRecord['status'];
      },
      nowIso: string,
    ): Promise<ThreatBulletinRecord> {
      return dbClient.withTransaction(async () => {
        const [existing] = await dbClient.db
          .select()
          .from(threatBulletins)
          .where(
            and(
              eq(threatBulletins.orgId, orgId),
              eq(threatBulletins.bulletinKey, input.bulletinKey),
            ),
          )
          .limit(1);

        if (existing) {
          await dbClient.db
            .update(threatBulletins)
            .set({
              title: input.title,
              severity: input.severity,
              cweId: input.cweId,
              sourceUrl: input.sourceUrl,
              rawSummary: input.rawSummary,
              patternCardJson: JSON.stringify(input.patternCard),
              status: input.status,
              updatedAt: nowIso,
            })
            .where(eq(threatBulletins.id, existing.id));
          const [updated] = await dbClient.db
            .select()
            .from(threatBulletins)
            .where(eq(threatBulletins.id, existing.id))
            .limit(1);
          return toBulletin(updated!);
        }

        const id = `tb_${randomUUID().slice(0, 12)}`;
        await dbClient.db.insert(threatBulletins).values({
          id,
          orgId,
          bulletinKey: input.bulletinKey,
          sourceKind: input.sourceKind,
          title: input.title,
          severity: input.severity,
          cweId: input.cweId,
          sourceUrl: input.sourceUrl,
          rawSummary: input.rawSummary,
          patternCardJson: JSON.stringify(input.patternCard),
          status: input.status,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        const [created] = await dbClient.db
          .select()
          .from(threatBulletins)
          .where(eq(threatBulletins.id, id))
          .limit(1);
        return toBulletin(created!);
      });
    },

    async listBulletins(orgId: string, limit = 50): Promise<ThreatBulletinRecord[]> {
      const rows = await dbClient.db
        .select()
        .from(threatBulletins)
        .where(eq(threatBulletins.orgId, orgId))
        .orderBy(desc(threatBulletins.createdAt))
        .limit(limit);
      return rows.map(toBulletin);
    },

    async findHuntRun(
      orgId: string,
      bulletinId: string,
      targetId: string,
      headCommit: string,
    ): Promise<ThreatHuntRunRecord | null> {
      const [row] = await dbClient.db
        .select()
        .from(threatHuntRuns)
        .where(
          and(
            eq(threatHuntRuns.orgId, orgId),
            eq(threatHuntRuns.bulletinId, bulletinId),
            eq(threatHuntRuns.targetId, targetId),
            eq(threatHuntRuns.headCommit, headCommit),
          ),
        )
        .orderBy(desc(threatHuntRuns.createdAt))
        .limit(1);
      return row ? toHuntRun(row) : null;
    },

    async recordHuntRun(input: Omit<ThreatHuntRunRecord, 'id'>): Promise<ThreatHuntRunRecord> {
      const id = `thr_${randomUUID().slice(0, 12)}`;
      await dbClient.db.insert(threatHuntRuns).values({
        id,
        orgId: input.orgId,
        bulletinId: input.bulletinId,
        targetId: input.targetId,
        headCommit: input.headCommit,
        trigger: input.trigger,
        prefilterMatched: input.prefilterMatched ? 1 : 0,
        prefilterReason: input.prefilterReason,
        outcome: input.outcome,
        incidentId: input.incidentId,
        matchedFilesJson: JSON.stringify(input.matchedFiles),
        createdAt: input.createdAt,
      });
      return { id, ...input };
    },

    async listHuntRunsForBulletin(
      orgId: string,
      bulletinId: string,
    ): Promise<ThreatHuntRunRecord[]> {
      const rows = await dbClient.db
        .select()
        .from(threatHuntRuns)
        .where(and(eq(threatHuntRuns.orgId, orgId), eq(threatHuntRuns.bulletinId, bulletinId)))
        .orderBy(desc(threatHuntRuns.createdAt));
      return rows.map(toHuntRun);
    },
  };
}

export type WatchdogRepository = ReturnType<typeof createWatchdogRepository>;
