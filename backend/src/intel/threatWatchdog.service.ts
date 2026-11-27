import type { AuditRepository } from '../core/audit/auditRepository';
import type { RequestContext } from '../core/context';
import type { Clock } from '../core/security/ports';
import { resolveContainedPath } from '../engine/guardrails/pathContainment';
import type { IncidentService } from '../incidents/incidents.service';
import type { IncidentPipeline } from '../incidents/pipeline/incidentPipeline';
import type { SecurityTargetsRepository } from '../targets/targets.repository';
import { ensureCoreWorker } from '../workers/coreWorkers';
import type { WorkerService } from '../workers/workers.service';
import { CURATED_THREAT_PRESETS, findCuratedPreset } from './curatedBulletins';
import type { WatchdogTickResult } from './osvWatchdog.job';
import {
  buildHypothesisFromBulletin,
  distillPatternCardDeterministic,
  listCuratedPresetsForApi,
  meetsMinSeverity,
  prefilterTargetForPattern,
  type SubmitThreatBulletinInput,
  type ThreatBulletinRecord,
  type ThreatHuntRunRecord,
  type UpdateWatchdogConfigInput,
  type WatchdogConfig,
} from './threatPatternEngine';
import type { WatchdogRepository } from './watchdogConfig.repository';

export interface ThreatWatchdogDeps {
  repo: WatchdogRepository;
  targets: SecurityTargetsRepository;
  incidents: IncidentService;
  pipeline: IncidentPipeline;
  workers: WorkerService;
  audits: AuditRepository;
  clock: Clock;
  fixturesRoot: string;
  worktreesRoot: string;
  triggerOsvPoll: (ctx: RequestContext) => Promise<WatchdogTickResult>;
  log?: (line: string) => void;
}

export function createThreatWatchdogService(deps: ThreatWatchdogDeps) {
  let inFlight = false;
  let timer: ReturnType<typeof setInterval> | undefined;

  async function huntBulletin(
    ctx: RequestContext,
    bulletin: ThreatBulletinRecord,
    options: { trigger: 'auto' | 'manual'; targetIds?: string[] },
  ): Promise<ThreatHuntRunRecord[]> {
    const allTargets = await deps.targets.listByOrg(ctx.orgId);
    const selected = options.targetIds
      ? allTargets.filter((t) => options.targetIds!.includes(t.targetId))
      : allTargets;

    const runs: ThreatHuntRunRecord[] = [];
    const nowIso = deps.clock.now().toISOString();

    for (const target of selected) {
      const headCommit = 'HEAD';
      const existingRun = await deps.repo.findHuntRun(ctx.orgId, bulletin.id, target.targetId, headCommit);
      if (existingRun && options.trigger === 'auto') {
        runs.push(existingRun);
        continue;
      }

      let targetRoot: string;
      try {
        targetRoot = resolveContainedPath(deps.fixturesRoot, target.targetId, {
          mustExist: true,
          allowRoot: false,
        });
      } catch {
        runs.push(
          await deps.repo.recordHuntRun({
            orgId: ctx.orgId,
            bulletinId: bulletin.id,
            targetId: target.targetId,
            headCommit,
            trigger: options.trigger,
            prefilterMatched: false,
            prefilterReason: `Target directory '${target.targetId}' not found`,
            outcome: 'failed',
            incidentId: null,
            matchedFiles: [],
            createdAt: nowIso,
          }),
        );
        continue;
      }

      const prefilter = prefilterTargetForPattern(target, targetRoot, bulletin.patternCard);
      if (!prefilter.matched) {
        runs.push(
          await deps.repo.recordHuntRun({
            orgId: ctx.orgId,
            bulletinId: bulletin.id,
            targetId: target.targetId,
            headCommit,
            trigger: options.trigger,
            prefilterMatched: false,
            prefilterReason: prefilter.reason,
            outcome: 'not_applicable',
            incidentId: null,
            matchedFiles: [],
            createdAt: nowIso,
          }),
        );
        continue;
      }

      if (prefilter.candidateFiles.length === 0) {
        runs.push(
          await deps.repo.recordHuntRun({
            orgId: ctx.orgId,
            bulletinId: bulletin.id,
            targetId: target.targetId,
            headCommit,
            trigger: options.trigger,
            prefilterMatched: true,
            prefilterReason: prefilter.reason,
            outcome: 'immune',
            incidentId: null,
            matchedFiles: [],
            createdAt: nowIso,
          }),
        );
        continue;
      }

      const hypothesis = buildHypothesisFromBulletin(bulletin, prefilter.candidateFiles);
      const arbiter = await ensureCoreWorker(deps.workers, ctx, 'arbiter', target.ownerPrincipalId, {
        workspaceRoot: deps.worktreesRoot,
      });
      const incident = await deps.incidents.open(ctx, {
        source: 'audit',
        workerId: arbiter.id,
        targetId: target.targetId,
        accountableHumanId: target.ownerPrincipalId,
        severity: bulletin.severity,
        title: `[WATCHDOG] ${bulletin.title}`.slice(0, 240),
      });
      await deps.incidents.patchDetail(ctx, incident.id, { hypothesis });
      await deps.incidents.emitEvent(ctx, incident.id, 'THREAT_MODEL_READY', {
        bulletinId: bulletin.id,
        bulletinKey: bulletin.bulletinKey,
        cweId: bulletin.cweId,
        severity: bulletin.severity,
        affectedFiles: prefilter.candidateFiles,
        workerId: arbiter.id,
      });
      deps.pipeline.enqueue(ctx.orgId, incident.id);

      runs.push(
        await deps.repo.recordHuntRun({
          orgId: ctx.orgId,
          bulletinId: bulletin.id,
          targetId: target.targetId,
          headCommit,
          trigger: options.trigger,
          prefilterMatched: true,
          prefilterReason: prefilter.reason,
          outcome: 'incident_opened',
          incidentId: incident.id,
          matchedFiles: prefilter.candidateFiles,
          createdAt: nowIso,
        }),
      );
    }

    return runs;
  }

  async function runOrgTick(ctx: RequestContext): Promise<{
    osvTick: WatchdogTickResult | null;
    bulletinsProcessed: number;
    incidentsOpened: number;
  }> {
    const nowIso = deps.clock.now().toISOString();
    const config = await deps.repo.getOrDefaultConfig(ctx.orgId, nowIso);
    let osvTick: WatchdogTickResult | null = null;
    let bulletinsProcessed = 0;
    let incidentsOpened = 0;

    if (config.osvEnabled) {
      osvTick = await deps.triggerOsvPoll(ctx).catch(() => null);
    }

    if (config.threatIntelEnabled) {
      for (const preset of CURATED_THREAT_PRESETS) {
        if (bulletinsProcessed >= config.maxCampaignsPerTick) break;
        if (!meetsMinSeverity(preset.severity, config.minSeverity)) continue;

        const bulletin = await deps.repo.upsertBulletin(
          ctx.orgId,
          {
            bulletinKey: preset.bulletinKey,
            sourceKind: preset.sourceKind,
            title: preset.title,
            severity: preset.severity,
            cweId: preset.cweId,
            sourceUrl: preset.sourceUrl,
            rawSummary: preset.rawSummary,
            patternCard: preset.patternCard,
            status: 'hunted',
          },
          nowIso,
        );
        const runs = await huntBulletin(ctx, bulletin, { trigger: 'auto' });
        incidentsOpened += runs.filter((r) => r.outcome === 'incident_opened').length;
        bulletinsProcessed += 1;
      }
    }

    const nextTickAt = config.enabled && !config.paused
      ? new Date(Date.parse(nowIso) + config.intervalMinutes * 60_000).toISOString()
      : null;
    await deps.repo.markTickTimestamps(ctx.orgId, nowIso, nextTickAt);

    return { osvTick, bulletinsProcessed, incidentsOpened };
  }

  return {
    async getConfig(orgId: string): Promise<WatchdogConfig & { inFlight: boolean }> {
      const cfg = await deps.repo.getOrDefaultConfig(orgId, deps.clock.now().toISOString());
      return { ...cfg, inFlight };
    },

    async updateConfig(ctx: RequestContext, patch: UpdateWatchdogConfigInput): Promise<WatchdogConfig> {
      const nowIso = deps.clock.now().toISOString();
      const updated = await deps.repo.upsertConfig(ctx.orgId, ctx.actorId, patch, nowIso);
      await deps.audits.append(ctx, {
        action: 'security:watchdog:config_updated',
        targetType: 'security_watchdog',
        targetId: ctx.orgId,
        outcome: 'success',
        evidence: { ...patch },
      });
      return updated;
    },

    async runNow(ctx: RequestContext) {
      if (inFlight) {
        return { osvTick: null, bulletinsProcessed: 0, incidentsOpened: 0, skippedInFlight: true };
      }
      inFlight = true;
      try {
        return await runOrgTick(ctx);
      } finally {
        inFlight = false;
      }
    },

    async listBulletins(orgId: string) {
      const bulletins = await deps.repo.listBulletins(orgId);
      const withRuns = await Promise.all(
        bulletins.map(async (b) => ({
          ...b,
          huntRuns: await deps.repo.listHuntRunsForBulletin(orgId, b.id),
        })),
      );
      return { bulletins: withRuns, curatedPresets: listCuratedPresetsForApi() };
    },

    async submitBulletin(ctx: RequestContext, input: SubmitThreatBulletinInput) {
      const nowIso = deps.clock.now().toISOString();
      const preset = input.presetKey ? findCuratedPreset(input.presetKey) : undefined;

      const bulletinKey =
        preset?.bulletinKey ??
        input.bulletinKey ??
        `MANUAL-${Date.now().toString(36).toUpperCase()}`;
      const title = preset?.title ?? input.title ?? `Manual Threat Bulletin (${bulletinKey})`;
      const severity = preset?.severity ?? input.severity ?? 'HIGH';
      const cweId = preset?.cweId ?? input.cweId ?? 'CWE-284';
      const sourceUrl = preset?.sourceUrl ?? input.sourceUrl ?? null;
      const rawSummary = preset?.rawSummary ?? input.summary ?? title;
      const patternCard =
        preset?.patternCard ?? distillPatternCardDeterministic({ title, summary: rawSummary, cweId });

      const bulletin = await deps.repo.upsertBulletin(
        ctx.orgId,
        {
          bulletinKey,
          sourceKind: preset ? preset.sourceKind : 'manual_bulletin',
          title,
          severity,
          cweId,
          sourceUrl,
          rawSummary,
          patternCard,
          status: 'hunted',
        },
        nowIso,
      );

      const huntRuns = await huntBulletin(ctx, bulletin, {
        trigger: 'manual',
        targetIds: input.targetIds,
      });

      return { bulletin, huntRuns };
    },

    start() {
      if (timer) return;
      timer = setInterval(() => {
        if (inFlight) return;
        void (async () => {
          inFlight = true;
          try {
            const nowIso = deps.clock.now().toISOString();
            const due = await deps.repo.listDueConfigs(nowIso);
            for (const cfg of due) {
              await runOrgTick({
                orgId: cfg.orgId,
                actorId: 'system:auto-watchdog',
                correlationId: `auto_watchdog_${nowIso}`,
              });
            }
          } catch {
            deps.log?.('auto-watchdog: tick failed');
          } finally {
            inFlight = false;
          }
        })();
      }, 60_000);
      timer.unref();
    },

    async stop() {
      if (timer) clearInterval(timer);
      timer = undefined;
    },
  };
}

export type ThreatWatchdogService = ReturnType<typeof createThreatWatchdogService>;
