import { execFileSync } from 'node:child_process';
import type { AuditRepository } from '../core/audit/auditRepository';
import type { RequestContext } from '../core/context';
import { ConflictError } from '../core/errors';
import type { VaultCrypto } from '../core/security';
import type { Clock } from '../core/security/ports';
import { resolveContainedPath } from '../engine/guardrails/pathContainment';
import { buildSafeChildEnv, createSecretRedactor } from '../engine/guardrails/secretRedactor';
import type { IncidentService } from '../incidents/incidents.service';
import { isTerminalIncidentStatus } from '../incidents/incidents.stateMachine';
import type { IncidentPipeline } from '../incidents/pipeline/incidentPipeline';
import { decryptTargetDotEnv } from '../targets/targetEnvVault';
import { GIT_SAFE_ARGS } from '../targets/targetRegistry';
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
  syncOrgTargetsGit?: (ctx: RequestContext) => Promise<void>;
  vaultCrypto?: VaultCrypto;
  collectOrgSecrets?: (orgId: string) => Promise<string[]>;
  log?: (line: string) => void;
}

function resolveTargetHeadCommit(targetRoot: string): string {
  try {
    const sha = execFileSync('git', [...GIT_SAFE_ARGS, 'rev-parse', 'HEAD'], {
      cwd: targetRoot,
      env: buildSafeChildEnv(),
      encoding: 'utf-8',
      timeout: 5_000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return /^[0-9a-f]{7,40}$/i.test(sha) ? sha : 'HEAD';
  } catch {
    return 'HEAD';
  }
}

export function createThreatWatchdogService(deps: ThreatWatchdogDeps) {
  const inFlightOrgs = new Map<string, Promise<unknown>>();
  let activeTick: Promise<void> | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;

  async function resolveVaultedEnvOverrides(
    orgId: string,
    targetId: string,
  ): Promise<Readonly<Record<string, string>> | undefined> {
    if (!deps.vaultCrypto || !deps.targets.getEncryptedEnv) return undefined;
    try {
      const encrypted = await deps.targets.getEncryptedEnv(orgId, targetId);
      const parsed = decryptTargetDotEnv(deps.vaultCrypto, encrypted);
      return parsed ? parsed.envMap : undefined;
    } catch {
      return undefined;
    }
  }

  async function huntBulletin(
    ctx: RequestContext,
    bulletin: ThreatBulletinRecord,
    options: { trigger: 'auto' | 'manual'; targetIds?: string[] },
  ): Promise<{
    runs: ThreatHuntRunRecord[];
    newlyOpenedCount: number;
    evaluatedTargetsCount: number;
  }> {
    const allTargets = await deps.targets.listByOrg(ctx.orgId);
    const selected = options.targetIds
      ? allTargets.filter((t) => options.targetIds!.includes(t.targetId))
      : allTargets;

    const [orgIncidents, priorRuns] = await Promise.all([
      deps.incidents.list(ctx),
      deps.repo.listHuntRunsForBulletin(ctx.orgId, bulletin.id),
    ]);
    const incidentById = new Map(orgIncidents.map((inc) => [inc.id, inc]));
    const expectedTitle = `[WATCHDOG] ${bulletin.title}`.slice(0, 240);
    const expectedHypId = `watchdog-${bulletin.bulletinKey.toLowerCase().replace(/[^a-z0-9_-]/g, '-')}`.slice(0, 120);

    const findOpenIncidentForTarget = (targetId: string) => {
      for (const inc of orgIncidents) {
        if (inc.targetId !== targetId) continue;
        if (isTerminalIncidentStatus(inc.status)) continue;
        if (inc.title === expectedTitle || inc.detail?.hypothesis?.id === expectedHypId) {
          return inc;
        }
      }
      for (const prior of priorRuns) {
        if (prior.targetId !== targetId || !prior.incidentId) continue;
        const inc = incidentById.get(prior.incidentId);
        if (inc && !isTerminalIncidentStatus(inc.status)) {
          return inc;
        }
      }
      return undefined;
    };

    const runs: ThreatHuntRunRecord[] = [];
    let newlyOpenedCount = 0;
    let evaluatedTargetsCount = 0;
    const nowIso = deps.clock.now().toISOString();

    for (const target of selected) {
      let targetRoot: string;
      try {
        targetRoot = resolveContainedPath(deps.fixturesRoot, target.targetId, {
          mustExist: true,
          allowRoot: false,
        });
      } catch {
        evaluatedTargetsCount += 1;
        runs.push(
          await deps.repo.recordHuntRun({
            orgId: ctx.orgId,
            bulletinId: bulletin.id,
            targetId: target.targetId,
            headCommit: 'HEAD',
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

      const headCommit = resolveTargetHeadCommit(targetRoot);
      const existingRun = await deps.repo.findHuntRun(
        ctx.orgId,
        bulletin.id,
        target.targetId,
        headCommit,
      );

      if (existingRun) {
        if (options.trigger === 'auto') {
          runs.push(existingRun);
          continue;
        }
        if (
          existingRun.incidentId &&
          (existingRun.outcome === 'incident_opened' || existingRun.outcome === 'already_open')
        ) {
          const trackedIncident = incidentById.get(existingRun.incidentId);
          if (trackedIncident && !isTerminalIncidentStatus(trackedIncident.status)) {
            runs.push(
              await deps.repo.recordHuntRun({
                orgId: ctx.orgId,
                bulletinId: bulletin.id,
                targetId: target.targetId,
                headCommit,
                trigger: 'manual',
                prefilterMatched: true,
                prefilterReason: `Already hunted at commit ${headCommit.slice(0, 12)}`,
                outcome: 'already_open',
                incidentId: existingRun.incidentId,
                matchedFiles: existingRun.matchedFiles,
                createdAt: nowIso,
              }),
            );
            continue;
          }
        }
      }

      evaluatedTargetsCount += 1;
      const envOverrides = await resolveVaultedEnvOverrides(ctx.orgId, target.targetId);
      const prefilter = prefilterTargetForPattern(
        target,
        targetRoot,
        bulletin.patternCard,
        envOverrides ? { envOverrides } : undefined,
      );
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

      const alreadyOpenIncident = findOpenIncidentForTarget(target.targetId);
      if (alreadyOpenIncident) {
        runs.push(
          await deps.repo.recordHuntRun({
            orgId: ctx.orgId,
            bulletinId: bulletin.id,
            targetId: target.targetId,
            headCommit,
            trigger: options.trigger,
            prefilterMatched: true,
            prefilterReason: `Open incident ${alreadyOpenIncident.id} already tracks this campaign on ${target.targetId}`,
            outcome: 'already_open',
            incidentId: alreadyOpenIncident.id,
            matchedFiles: prefilter.candidateFiles,
            createdAt: nowIso,
          }),
        );
        continue;
      }

      const hypothesis = buildHypothesisFromBulletin(
        bulletin,
        prefilter.candidateFiles,
        prefilter.entrypoints,
      );
      const arbiter = await ensureCoreWorker(
        deps.workers,
        ctx,
        'arbiter',
        target.ownerPrincipalId,
        { workspaceRoot: deps.worktreesRoot },
      );
      const incident = await deps.incidents.open(ctx, {
        source: 'audit',
        workerId: arbiter.id,
        targetId: target.targetId,
        accountableHumanId: target.ownerPrincipalId,
        severity: bulletin.severity,
        title: expectedTitle,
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

      orgIncidents.push(incident);
      incidentById.set(incident.id, incident);
      newlyOpenedCount += 1;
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

    return { runs, newlyOpenedCount, evaluatedTargetsCount };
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

    if (config.gitSyncEnabled && deps.syncOrgTargetsGit) {
      await deps.syncOrgTargetsGit(ctx).catch(() => undefined);
    }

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
        const { runs, newlyOpenedCount, evaluatedTargetsCount } = await huntBulletin(
          ctx,
          bulletin,
          { trigger: 'auto' },
        );
        incidentsOpened += newlyOpenedCount;
        if (evaluatedTargetsCount > 0 || runs.length === 0) {
          bulletinsProcessed += 1;
        }
      }
    }

    const nextTickAt =
      config.enabled && !config.paused
        ? new Date(Date.parse(nowIso) + config.intervalMinutes * 60_000).toISOString()
        : null;
    await deps.repo.markTickTimestamps(ctx.orgId, nowIso, nextTickAt, ctx.actorId);

    return { osvTick, bulletinsProcessed, incidentsOpened };
  }

  return {
    async getConfig(orgId: string): Promise<WatchdogConfig & { inFlight: boolean }> {
      const cfg = await deps.repo.getOrDefaultConfig(orgId, deps.clock.now().toISOString());
      return { ...cfg, inFlight: inFlightOrgs.has(orgId) };
    },

    async updateConfig(
      ctx: RequestContext,
      patch: UpdateWatchdogConfigInput,
    ): Promise<WatchdogConfig> {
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
      if (inFlightOrgs.has(ctx.orgId)) {
        throw new ConflictError('Watchdog tick is already in progress for this organization');
      }
      const runPromise = (async () => {
        const result = await runOrgTick(ctx);
        await deps.audits.append(ctx, {
          action: 'security:watchdog:run_now',
          targetType: 'security_watchdog',
          targetId: ctx.orgId,
          outcome: 'success',
          evidence: {
            bulletinsProcessed: result.bulletinsProcessed,
            incidentsOpened: result.incidentsOpened,
            osvPolled: result.osvTick !== null,
          },
        });
        return result;
      })();
      inFlightOrgs.set(ctx.orgId, runPromise);
      try {
        return await runPromise;
      } finally {
        inFlightOrgs.delete(ctx.orgId);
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
      const orgSecrets = deps.collectOrgSecrets
        ? await deps.collectOrgSecrets(ctx.orgId).catch(() => [])
        : [];
      const redactor = createSecretRedactor(orgSecrets);

      const bulletinKey =
        preset?.bulletinKey ??
        input.bulletinKey ??
        `MANUAL-${Date.now().toString(36).toUpperCase()}`;
      const rawTitle = preset?.title ?? input.title ?? `Manual Threat Bulletin (${bulletinKey})`;
      const title = redactor.redact(rawTitle);
      const severity = preset?.severity ?? input.severity ?? 'HIGH';
      const cweId = preset?.cweId ?? input.cweId ?? 'CWE-284';
      const sourceUrl = preset?.sourceUrl ?? input.sourceUrl ?? null;
      const unredactedSummary = preset?.rawSummary ?? input.summary ?? title;
      const rawSummary = redactor.redact(unredactedSummary);
      const rawPatternCard =
        preset?.patternCard ?? distillPatternCardDeterministic({ title, summary: rawSummary, cweId });
      const patternCard = redactor.redactObject(rawPatternCard);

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

      const { runs: huntRuns, newlyOpenedCount } = await huntBulletin(ctx, bulletin, {
        trigger: 'manual',
        targetIds: input.targetIds,
      });

      await deps.audits.append(ctx, {
        action: 'security:watchdog:bulletin_submitted',
        targetType: 'threat_bulletin',
        targetId: bulletin.id,
        outcome: 'success',
        evidence: {
          bulletinKey: bulletin.bulletinKey,
          sourceKind: bulletin.sourceKind,
          targetsHunted: huntRuns.length,
          incidentsOpened: newlyOpenedCount,
        },
      });

      return { bulletin, huntRuns };
    },

    start() {
      if (timer) return;
      timer = setInterval(() => {
        if (activeTick) return;
        const p = (async () => {
          try {
            const nowIso = deps.clock.now().toISOString();
            const due = await deps.repo.listDueConfigs(nowIso);
            for (const cfg of due) {
              if (!timer) break;
              if (inFlightOrgs.has(cfg.orgId)) continue;
              const orgRun = runOrgTick({
                orgId: cfg.orgId,
                actorId: 'system:auto-watchdog',
                correlationId: `auto_watchdog_${nowIso}`,
              });
              inFlightOrgs.set(cfg.orgId, orgRun);
              try {
                await orgRun;
              } finally {
                inFlightOrgs.delete(cfg.orgId);
              }
            }
          } catch {
            deps.log?.('auto-watchdog: tick failed');
          }
        })();
        activeTick = p.finally(() => {
          activeTick = undefined;
        });
      }, 60_000);
      timer.unref();
    },

    async stop() {
      if (timer) clearInterval(timer);
      timer = undefined;
      await Promise.allSettled([
        ...(activeTick ? [activeTick] : []),
        ...[...inFlightOrgs.values()],
      ]);
    },
  };
}

export type ThreatWatchdogService = ReturnType<typeof createThreatWatchdogService>;
