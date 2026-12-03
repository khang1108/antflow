import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import {
  auditRuns,
  threatBulletins,
  threatHuntRuns,
  watchdogAdvisoryAssessments,
  watchdogConfigs,
  watchdogPollRuns,
} from '../../../db/schema';
import type { AdvisorySeverity } from '../../../contracts/incident';
import type { AttackPatternCard } from './curatedBulletins';
import type {
  NewThreatHuntRun,
  ThreatBulletinRecord,
  ThreatHuntOutcome,
  ThreatHuntRunRecord,
  ThreatHuntRunView,
  UpdateWatchdogConfigInput,
  WatchdogConfig,
} from './threatPatternEngine';

export type WatchdogPollTrigger = 'scheduled' | 'manual' | 'onboard' | 'resync';

export interface WatchdogPollRunRecord {
  id: string;
  orgId: string;
  trigger: WatchdogPollTrigger;
  targetIds: string[];
  packagesQueried: number;
  advisoriesFetched: number;
  actionableFound: number;
  incidentsOpened: number;
  queuedCount: number;
  filteredDevOrUncalled: number;
  skippedKnown: number;
  truncated: boolean;
  completedAt: string;
}

export type WatchdogAssessmentDisposition =
  | 'incident_opened'
  | 'already_open'
  | 'queued_by_impact'
  /** Design §6: the advisory chain runs (or ran); its result is a VEX statement. */
  | 'campaign_started'
  | 'filtered_dev_only'
  | 'filtered_uncalled'
  | 'not_affected';

export interface WatchdogAdvisoryAssessmentRecord {
  id: string;
  orgId: string;
  advisoryId: string;
  targetId: string;
  packageName: string;
  resolvedVersion: string;
  dependencyScope: 'prod' | 'dev_only';
  reachabilityTier: string;
  systemImpactLevel: AdvisorySeverity | 'NONE';
  systemImpactScore: number;
  disposition: WatchdogAssessmentDisposition;
  incidentId: string | null;
  matchedEntrypoints: string[];
  hasAuthGuard: boolean;
  structuralSignals: string[];
  rationale: string;
  assessedAt: string;
}

function safeParseStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function toPollRun(row: typeof watchdogPollRuns.$inferSelect): WatchdogPollRunRecord {
  return {
    id: row.id,
    orgId: row.orgId,
    trigger: row.trigger as WatchdogPollTrigger,
    targetIds: safeParseStringArray(row.targetIdsJson),
    packagesQueried: row.packagesQueried,
    advisoriesFetched: row.advisoriesFetched,
    actionableFound: row.actionableFound,
    incidentsOpened: row.incidentsOpened,
    queuedCount: row.queuedCount,
    filteredDevOrUncalled: row.filteredDevOrUncalled,
    skippedKnown: row.skippedKnown,
    truncated: row.truncated === 1,
    completedAt: row.completedAt,
  };
}

function toAdvisoryAssessment(
  row: typeof watchdogAdvisoryAssessments.$inferSelect,
): WatchdogAdvisoryAssessmentRecord {
  return {
    id: row.id,
    orgId: row.orgId,
    advisoryId: row.advisoryId,
    targetId: row.targetId,
    packageName: row.packageName,
    resolvedVersion: row.resolvedVersion,
    dependencyScope: row.dependencyScope as 'prod' | 'dev_only',
    reachabilityTier: row.reachabilityTier,
    systemImpactLevel: row.systemImpactLevel as AdvisorySeverity | 'NONE',
    systemImpactScore: row.systemImpactScore,
    disposition: row.disposition as WatchdogAssessmentDisposition,
    incidentId: row.incidentId ?? null,
    matchedEntrypoints: safeParseStringArray(row.matchedEntrypointsJson),
    hasAuthGuard: row.hasAuthGuard === 1,
    structuralSignals: safeParseStringArray(row.structuralSignalsJson),
    rationale: row.rationale,
    assessedAt: row.assessedAt,
  };
}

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
    auditRunId: row.auditRunId ?? null,
    matchedFiles: JSON.parse(row.matchedFilesJson) as string[],
    createdAt: row.createdAt,
  };
}

function parseIncidentIds(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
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

    async recordHuntRun(newRun: NewThreatHuntRun): Promise<ThreatHuntRunRecord> {
      const input: Omit<ThreatHuntRunRecord, 'id'> = { ...newRun, auditRunId: newRun.auditRunId ?? null };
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
        auditRunId: input.auditRunId,
        matchedFilesJson: JSON.stringify(input.matchedFiles),
        createdAt: input.createdAt,
      });
      return { id, ...input };
    },

    async listHuntRunsForBulletin(
      orgId: string,
      bulletinId: string,
    ): Promise<ThreatHuntRunView[]> {
      const rows = await dbClient.db
        .select()
        .from(threatHuntRuns)
        .where(and(eq(threatHuntRuns.orgId, orgId), eq(threatHuntRuns.bulletinId, bulletinId)))
        .orderBy(desc(threatHuntRuns.createdAt));
      const runs = rows.map(toHuntRun);
      // Two queries, not a join: the client maps rows by column name, so same-named columns of two
      // tables would collide. The audit runs are read within the same org only.
      const auditRunIds = [...new Set(runs.map((r) => r.auditRunId).filter((id): id is string => id !== null))];
      const auditRows =
        auditRunIds.length === 0
          ? []
          : await dbClient.db
              .select({ id: auditRuns.id, campaignId: auditRuns.campaignId, status: auditRuns.status, incidentIdsJson: auditRuns.incidentIdsJson })
              .from(auditRuns)
              .where(and(eq(auditRuns.orgId, orgId), inArray(auditRuns.id, auditRunIds)));
      const byId = new Map(auditRows.map((row) => [row.id, row]));
      return runs.map((run) => {
        const audit = run.auditRunId ? byId.get(run.auditRunId) : undefined;
        return {
          ...run,
          campaign: audit
            ? { auditRunId: audit.id, campaignId: audit.campaignId ?? null, status: audit.status, incidentIds: parseIncidentIds(audit.incidentIdsJson) }
            : null,
        };
      });
    },

    async recordPollRun(input: Omit<WatchdogPollRunRecord, 'id'>): Promise<WatchdogPollRunRecord> {
      const id = `wpr_${randomUUID().slice(0, 12)}`;
      await dbClient.db.insert(watchdogPollRuns).values({
        id,
        orgId: input.orgId,
        trigger: input.trigger,
        targetIdsJson: JSON.stringify(input.targetIds),
        packagesQueried: input.packagesQueried,
        advisoriesFetched: input.advisoriesFetched,
        actionableFound: input.actionableFound,
        incidentsOpened: input.incidentsOpened,
        queuedCount: input.queuedCount,
        filteredDevOrUncalled: input.filteredDevOrUncalled,
        skippedKnown: input.skippedKnown,
        truncated: input.truncated ? 1 : 0,
        completedAt: input.completedAt,
      });
      return { id, ...input };
    },

    async listPollRuns(orgId: string, limit = 15): Promise<WatchdogPollRunRecord[]> {
      const boundedLimit = Math.min(Math.max(1, limit), 100);
      const rows = await dbClient.db
        .select()
        .from(watchdogPollRuns)
        .where(eq(watchdogPollRuns.orgId, orgId))
        .orderBy(desc(watchdogPollRuns.completedAt), sql`rowid DESC`)
        .limit(boundedLimit);
      return rows.map(toPollRun);
    },

    async getLatestPollRun(orgId: string): Promise<WatchdogPollRunRecord | null> {
      const runs = await this.listPollRuns(orgId, 1);
      return runs[0] ?? null;
    },

    getLatestPollRunSync(orgId?: string): WatchdogPollRunRecord | null {
      const stmt = orgId
        ? dbClient.raw.prepare(
            `SELECT id, org_id, trigger, target_ids_json, packages_queried, advisories_fetched,
                    actionable_found, incidents_opened, queued_count, filtered_dev_or_uncalled,
                    skipped_known, truncated, completed_at
             FROM watchdog_poll_runs
             WHERE org_id = ?
             ORDER BY completed_at DESC, rowid DESC
             LIMIT 1`,
          )
        : dbClient.raw.prepare(
            `SELECT id, org_id, trigger, target_ids_json, packages_queried, advisories_fetched,
                    actionable_found, incidents_opened, queued_count, filtered_dev_or_uncalled,
                    skipped_known, truncated, completed_at
             FROM watchdog_poll_runs
             ORDER BY completed_at DESC, rowid DESC
             LIMIT 1`,
          );
      const row = (orgId ? stmt.get(orgId) : stmt.get()) as
        | {
            id: string;
            org_id: string;
            trigger: string;
            target_ids_json: string;
            packages_queried: number;
            advisories_fetched: number;
            actionable_found: number;
            incidents_opened: number;
            queued_count: number;
            filtered_dev_or_uncalled: number;
            skipped_known: number;
            truncated: number;
            completed_at: string;
          }
        | undefined;
      if (!row) return null;
      return {
        id: row.id,
        orgId: row.org_id,
        trigger: row.trigger as WatchdogPollTrigger,
        targetIds: safeParseStringArray(row.target_ids_json),
        packagesQueried: row.packages_queried,
        advisoriesFetched: row.advisories_fetched,
        actionableFound: row.actionable_found,
        incidentsOpened: row.incidents_opened,
        queuedCount: row.queued_count,
        filteredDevOrUncalled: row.filtered_dev_or_uncalled,
        skippedKnown: row.skipped_known,
        truncated: row.truncated === 1,
        completedAt: row.completed_at,
      };
    },

    async upsertAdvisoryAssessment(
      input: Omit<WatchdogAdvisoryAssessmentRecord, 'id'>,
    ): Promise<WatchdogAdvisoryAssessmentRecord> {
      return dbClient.withTransaction(async () => {
        const [existing] = await dbClient.db
          .select()
          .from(watchdogAdvisoryAssessments)
          .where(
            and(
              eq(watchdogAdvisoryAssessments.orgId, input.orgId),
              eq(watchdogAdvisoryAssessments.advisoryId, input.advisoryId),
              eq(watchdogAdvisoryAssessments.targetId, input.targetId),
            ),
          )
          .limit(1);

        const values = {
          packageName: input.packageName,
          resolvedVersion: input.resolvedVersion,
          dependencyScope: input.dependencyScope,
          reachabilityTier: input.reachabilityTier,
          systemImpactLevel: input.systemImpactLevel,
          systemImpactScore: input.systemImpactScore,
          disposition: input.disposition,
          incidentId: input.incidentId,
          matchedEntrypointsJson: JSON.stringify(input.matchedEntrypoints),
          hasAuthGuard: input.hasAuthGuard ? 1 : 0,
          structuralSignalsJson: JSON.stringify(input.structuralSignals),
          rationale: input.rationale,
          assessedAt: input.assessedAt,
        };

        if (existing) {
          await dbClient.db
            .update(watchdogAdvisoryAssessments)
            .set(values)
            .where(eq(watchdogAdvisoryAssessments.id, existing.id));
          const [updated] = await dbClient.db
            .select()
            .from(watchdogAdvisoryAssessments)
            .where(eq(watchdogAdvisoryAssessments.id, existing.id))
            .limit(1);
          return toAdvisoryAssessment(updated!);
        }

        const id = `waa_${randomUUID().slice(0, 12)}`;
        await dbClient.db.insert(watchdogAdvisoryAssessments).values({
          id,
          orgId: input.orgId,
          advisoryId: input.advisoryId,
          targetId: input.targetId,
          ...values,
        });
        const [created] = await dbClient.db
          .select()
          .from(watchdogAdvisoryAssessments)
          .where(eq(watchdogAdvisoryAssessments.id, id))
          .limit(1);
        return toAdvisoryAssessment(created!);
      });
    },

    async listAdvisoryAssessments(
      orgId: string,
      options: {
        advisoryId?: string;
        targetId?: string;
        disposition?: WatchdogAssessmentDisposition;
        limit?: number;
      } = {},
    ): Promise<WatchdogAdvisoryAssessmentRecord[]> {
      const conditions = [eq(watchdogAdvisoryAssessments.orgId, orgId)];
      if (options.advisoryId) {
        conditions.push(eq(watchdogAdvisoryAssessments.advisoryId, options.advisoryId));
      }
      if (options.targetId) {
        conditions.push(eq(watchdogAdvisoryAssessments.targetId, options.targetId));
      }
      if (options.disposition) {
        conditions.push(eq(watchdogAdvisoryAssessments.disposition, options.disposition));
      }
      const boundedLimit = Math.min(Math.max(1, options.limit ?? 200), 1000);
      const rows = await dbClient.db
        .select()
        .from(watchdogAdvisoryAssessments)
        .where(and(...conditions))
        .orderBy(
          desc(watchdogAdvisoryAssessments.systemImpactScore),
          desc(watchdogAdvisoryAssessments.assessedAt),
        )
        .limit(boundedLimit);
      return rows.map(toAdvisoryAssessment);
    },

    async listAssessmentsByAdvisoryIds(
      orgId: string,
      advisoryIds: readonly string[],
    ): Promise<Map<string, WatchdogAdvisoryAssessmentRecord[]>> {
      const grouped = new Map<string, WatchdogAdvisoryAssessmentRecord[]>();
      if (advisoryIds.length === 0) return grouped;
      const rows = await dbClient.db
        .select()
        .from(watchdogAdvisoryAssessments)
        .where(
          and(
            eq(watchdogAdvisoryAssessments.orgId, orgId),
            inArray(watchdogAdvisoryAssessments.advisoryId, [...advisoryIds]),
          ),
        )
        .orderBy(
          desc(watchdogAdvisoryAssessments.systemImpactScore),
          desc(watchdogAdvisoryAssessments.assessedAt),
        );
      for (const row of rows) {
        const record = toAdvisoryAssessment(row);
        const list = grouped.get(record.advisoryId) ?? [];
        list.push(record);
        grouped.set(record.advisoryId, list);
      }
      return grouped;
    },

    async listQueuedAssessments(
      orgId: string,
      targetIds?: readonly string[],
    ): Promise<WatchdogAdvisoryAssessmentRecord[]> {
      const conditions = [
        eq(watchdogAdvisoryAssessments.orgId, orgId),
        eq(watchdogAdvisoryAssessments.disposition, 'queued_by_impact'),
      ];
      if (targetIds && targetIds.length > 0) {
        conditions.push(inArray(watchdogAdvisoryAssessments.targetId, [...targetIds]));
      }
      const rows = await dbClient.db
        .select()
        .from(watchdogAdvisoryAssessments)
        .where(and(...conditions))
        .orderBy(
          desc(watchdogAdvisoryAssessments.systemImpactScore),
          asc(watchdogAdvisoryAssessments.assessedAt),
        );
      return rows.map(toAdvisoryAssessment);
    },

    async countQueuedAssessments(orgId: string): Promise<number> {
      const [row] = await dbClient.db
        .select({ count: sql<number>`count(*)` })
        .from(watchdogAdvisoryAssessments)
        .where(
          and(
            eq(watchdogAdvisoryAssessments.orgId, orgId),
            eq(watchdogAdvisoryAssessments.disposition, 'queued_by_impact'),
          ),
        );
      return Number(row?.count ?? 0);
    },
  };
}

export type WatchdogRepository = ReturnType<typeof createWatchdogRepository>;
