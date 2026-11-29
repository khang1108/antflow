import { execFileSync } from 'node:child_process';
import type { AuditRepository } from '../../../core/audit/auditRepository';
import type { RequestContext } from '../../../core/context';
import { ConflictError } from '../../../core/errors';
import type { VaultCrypto } from '../../../core/security';
import type { Clock } from '../../../core/security/ports';
import type { AdvisorySeverity } from '../../../contracts/incident';
import { resolveContainedPath } from '../../../engine/guardrails/pathContainment';
import { buildSafeChildEnv, createSecretRedactor } from '../../../engine/guardrails/secretRedactor';
import type { IncidentService } from '../../incident/incidents.service';
import { isTerminalIncidentStatus } from '../../incident/incidents.stateMachine';
import type { IncidentPipeline } from '../../pipeline/incidentPipeline';
import { decryptTargetDotEnv } from '../../../platform/targets/targetEnvVault';
import { GIT_SAFE_ARGS } from '../../../platform/targets/targetRegistry';
import type { SecurityTargetRecord, SecurityTargetsRepository } from '../../../platform/targets/targets.repository';
import { ensureCoreWorker } from '../../../platform/workers/coreWorkers';
import type { WorkerService } from '../../../platform/workers/workers.service';
import {
  scoreStructuralTargetSensitivity,
  type ContextualTargetContext,
  type StructuralTargetSensitivityResult,
} from './contextualRisk';
import {
  CURATED_THREAT_PRESETS,
  findCuratedPreset,
  type AttackPatternCard,
  type CuratedThreatPreset,
} from './curatedBulletins';
import type { WatchdogTickResult } from './osvWatchdog.job';
import {
  buildHypothesisFromBulletin,
  distillPatternCardDeterministic,
  listCuratedPresetsForApi,
  meetsMinSeverity,
  prefilterTargetForPattern,
  type PrefilterResult,
  type SubmitThreatBulletinInput,
  type ThreatBulletinRecord,
  type ThreatHuntRunRecord,
  type UpdateWatchdogConfigInput,
  type WatchdogConfig,
} from './threatPatternEngine';
import type { WatchdogPollTrigger, WatchdogRepository } from './watchdogConfig.repository';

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
  triggerOsvPoll: (
    ctx: RequestContext,
    opts?: { trigger?: WatchdogPollTrigger; targetIds?: string[] },
  ) => Promise<WatchdogTickResult>;
  syncOrgTargetsGit?: (ctx: RequestContext) => Promise<void>;
  vaultCrypto?: VaultCrypto;
  collectOrgSecrets?: (orgId: string) => Promise<string[]>;
  resolveTargetContext?: (
    orgId: string,
    target: SecurityTargetRecord,
    targetRoot: string,
  ) => Promise<ContextualTargetContext>;
  presets?: readonly CuratedThreatPreset[];
  log?: (line: string) => void;
}

const SEVERITY_RANK: Record<AdvisorySeverity, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

function maxSeverity(a: AdvisorySeverity, b: AdvisorySeverity): AdvisorySeverity {
  return SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b;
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

interface TargetPrecomputed {
  targetRoot: string;
  headCommit: string;
  prefilter: PrefilterResult;
  sensitivity: StructuralTargetSensitivityResult;
  elevatedSeverity?: AdvisorySeverity;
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

  async function loadTargetContextSafe(
    orgId: string,
    target: SecurityTargetRecord,
    targetRoot: string,
  ): Promise<ContextualTargetContext | null> {
    if (!deps.resolveTargetContext) return null;
    return deps.resolveTargetContext(orgId, target, targetRoot).catch(() => null);
  }

  async function huntBulletin(
    ctx: RequestContext,
    bulletin: ThreatBulletinRecord,
    options: {
      trigger: 'auto' | 'manual';
      targetIds?: string[];
      precomputedByTarget?: Map<string, TargetPrecomputed>;
    },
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
      const precomputed = options.precomputedByTarget?.get(target.targetId);
      let targetRoot: string;
      if (precomputed) {
        targetRoot = precomputed.targetRoot;
      } else {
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
      }

      const headCommit = precomputed?.headCommit ?? resolveTargetHeadCommit(targetRoot);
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
      let prefilter: PrefilterResult;
      if (precomputed) {
        prefilter = precomputed.prefilter;
      } else {
        const [envOverrides, targetCtx] = await Promise.all([
          resolveVaultedEnvOverrides(ctx.orgId, target.targetId),
          loadTargetContextSafe(ctx.orgId, target, targetRoot),
        ]);
        prefilter = prefilterTargetForPattern(
          target,
          targetRoot,
          bulletin.patternCard,
          {
            ...(envOverrides ? { envOverrides } : {}),
            ...(targetCtx?.graph ? { graph: targetCtx.graph } : {}),
          },
        );
      }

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

      const effectiveSeverity = precomputed?.elevatedSeverity ?? bulletin.severity;
      const effectiveBulletin: ThreatBulletinRecord =
        effectiveSeverity !== bulletin.severity
          ? { ...bulletin, severity: effectiveSeverity }
          : bulletin;
      const reasonWithContext = precomputed?.elevatedSeverity
        ? `${prefilter.reason} [Contextual elevation: ${bulletin.severity} -> ${effectiveSeverity}, score=${precomputed.sensitivity.systemImpactScore}]`
        : prefilter.reason;

      const hypothesis = buildHypothesisFromBulletin(
        effectiveBulletin,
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
        severity: effectiveSeverity,
        title: expectedTitle,
      });
      await deps.incidents.patchDetail(ctx, incident.id, { hypothesis });
      await deps.incidents.emitEvent(ctx, incident.id, 'THREAT_MODEL_READY', {
        bulletinId: bulletin.id,
        bulletinKey: bulletin.bulletinKey,
        cweId: bulletin.cweId,
        severity: effectiveSeverity,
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
          prefilterReason: reasonWithContext,
          outcome: 'incident_opened',
          incidentId: incident.id,
          matchedFiles: prefilter.candidateFiles,
          createdAt: nowIso,
        }),
      );
    }

    return { runs, newlyOpenedCount, evaluatedTargetsCount };
  }

  async function runOrgTick(
    ctx: RequestContext,
    tickMode: 'scheduled' | 'manual' = 'scheduled',
  ): Promise<{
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
      osvTick = await deps
        .triggerOsvPoll(ctx, { trigger: tickMode === 'manual' ? 'manual' : 'scheduled' })
        .catch(() => null);
    }

    if (config.threatIntelEnabled) {
      const presets = deps.presets ?? CURATED_THREAT_PRESETS;
      const storedBulletins = await deps.repo.listBulletins(ctx.orgId, 100);
      const storedByKey = new Map(storedBulletins.map((b) => [b.bulletinKey, b]));
      const presetKeys = new Set(presets.map((p) => p.bulletinKey));

      interface CampaignCandidate {
        bulletinKey: string;
        sourceKind: ThreatBulletinRecord['sourceKind'];
        title: string;
        severity: AdvisorySeverity;
        cweId: string;
        sourceUrl: string | null;
        rawSummary: string;
        patternCard: AttackPatternCard;
        existingBulletin?: ThreatBulletinRecord;
      }

      const allCampaigns: CampaignCandidate[] = [
        ...presets.map((p) => ({
          bulletinKey: p.bulletinKey,
          sourceKind: p.sourceKind,
          title: p.title,
          severity: p.severity,
          cweId: p.cweId,
          sourceUrl: p.sourceUrl,
          rawSummary: p.rawSummary,
          patternCard: p.patternCard,
          existingBulletin: storedByKey.get(p.bulletinKey),
        })),
        ...storedBulletins
          .filter((b) => b.status !== 'dismissed' && !presetKeys.has(b.bulletinKey))
          .map((b) => ({
            bulletinKey: b.bulletinKey,
            sourceKind: b.sourceKind,
            title: b.title,
            severity: b.severity,
            cweId: b.cweId,
            sourceUrl: b.sourceUrl,
            rawSummary: b.rawSummary,
            patternCard: b.patternCard,
            existingBulletin: b,
          })),
      ];

      const allTargets = await deps.targets.listByOrg(ctx.orgId);

      if (allTargets.length === 0) {
        for (const camp of allCampaigns) {
          if (bulletinsProcessed >= config.maxCampaignsPerTick) break;
          if (!meetsMinSeverity(camp.severity, config.minSeverity)) continue;
          const bulletin = await deps.repo.upsertBulletin(
            ctx.orgId,
            {
              bulletinKey: camp.bulletinKey,
              sourceKind: camp.sourceKind,
              title: camp.title,
              severity: camp.severity,
              cweId: camp.cweId,
              sourceUrl: camp.sourceUrl,
              rawSummary: camp.rawSummary,
              patternCard: camp.patternCard,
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
      } else {
        // Resolve each target's workspace, HEAD commit, and CPG/APIGraph context once per tick.
        const resolvedTargets = new Map<
          string,
          {
            target: SecurityTargetRecord;
            targetRoot: string | null;
            headCommit: string;
            envOverrides: Readonly<Record<string, string>> | undefined;
            targetCtx: ContextualTargetContext | null;
          }
        >();
        for (const target of allTargets) {
          let targetRoot: string | null = null;
          try {
            targetRoot = resolveContainedPath(deps.fixturesRoot, target.targetId, {
              mustExist: true,
              allowRoot: false,
            });
          } catch {
            targetRoot = null;
          }
          const headCommit = targetRoot ? resolveTargetHeadCommit(targetRoot) : 'HEAD';
          const [envOverrides, targetCtx] = targetRoot
            ? await Promise.all([
                resolveVaultedEnvOverrides(ctx.orgId, target.targetId),
                loadTargetContextSafe(ctx.orgId, target, targetRoot),
              ])
            : [undefined, null];
          resolvedTargets.set(target.targetId, {
            target,
            targetRoot,
            headCommit,
            envOverrides,
            targetCtx,
          });
        }

        interface EvaluatedCampaign {
          camp: CampaignCandidate;
          orderIdx: number;
          hasActionableMatch: boolean;
          maxScore: number;
          effectiveSeverity: AdvisorySeverity;
          precomputedByTarget: Map<string, TargetPrecomputed>;
        }

        const eligible: EvaluatedCampaign[] = [];

        for (let orderIdx = 0; orderIdx < allCampaigns.length; orderIdx += 1) {
          const camp = allCampaigns[orderIdx]!;
          const meetsBase = meetsMinSeverity(camp.severity, config.minSeverity);
          const priorRuns = camp.existingBulletin
            ? await deps.repo.listHuntRunsForBulletin(ctx.orgId, camp.existingBulletin.id)
            : [];
          const priorByTargetCommit = new Set(
            priorRuns.map((r) => `${r.targetId}\u0000${r.headCommit}`),
          );

          const precomputedByTarget = new Map<string, TargetPrecomputed>();
          let unEvaluatedTargets = 0;
          let hasActionableMatch = false;
          let maxActionableScore = -1;
          let maxBaselineScore = 0;
          let elevatedSeverity: AdvisorySeverity | undefined;

          for (const target of allTargets) {
            const meta = resolvedTargets.get(target.targetId)!;
            if (priorByTargetCommit.has(`${target.targetId}\u0000${meta.headCommit}`)) {
              continue;
            }
            unEvaluatedTargets += 1;
            if (!meta.targetRoot) continue;

            const prefilter = prefilterTargetForPattern(
              target,
              meta.targetRoot,
              camp.patternCard,
              {
                ...(meta.envOverrides ? { envOverrides: meta.envOverrides } : {}),
                ...(meta.targetCtx?.graph ? { graph: meta.targetCtx.graph } : {}),
              },
            );
            const sensitivity = scoreStructuralTargetSensitivity({
              graph: prefilter.graph ?? meta.targetCtx?.graph,
              candidateFiles: prefilter.candidateFiles,
              entrypoints: prefilter.entrypoints,
              crossServiceTrustGapCount: meta.targetCtx?.crossServiceTrustGapCount,
              crossServiceAttackPathCount: meta.targetCtx?.crossServiceAttackPathCount,
              recentGatewayRequests: meta.targetCtx?.recentGatewayRequests,
              baseSeverity: camp.severity,
            });

            if (sensitivity.systemImpactScore > maxBaselineScore) {
              maxBaselineScore = sensitivity.systemImpactScore;
            }

            let targetElevated: AdvisorySeverity | undefined;
            if (prefilter.matched && prefilter.candidateFiles.length > 0) {
              hasActionableMatch = true;
              if (sensitivity.systemImpactScore > maxActionableScore) {
                maxActionableScore = sensitivity.systemImpactScore;
              }
              if (
                !meetsBase &&
                (sensitivity.systemImpactLevel === 'HIGH' ||
                  sensitivity.systemImpactLevel === 'CRITICAL')
              ) {
                targetElevated = sensitivity.systemImpactLevel;
                elevatedSeverity = elevatedSeverity
                  ? maxSeverity(elevatedSeverity, sensitivity.systemImpactLevel)
                  : sensitivity.systemImpactLevel;
              }
            }

            precomputedByTarget.set(target.targetId, {
              targetRoot: meta.targetRoot,
              headCommit: meta.headCommit,
              prefilter,
              sensitivity,
              ...(targetElevated ? { elevatedSeverity: targetElevated } : {}),
            });
          }

          if (unEvaluatedTargets === 0) {
            // Every target was already evaluated at its current HEAD commit: skip without charging budget.
            continue;
          }

          if (!meetsBase && !elevatedSeverity) {
            continue;
          }

          eligible.push({
            camp,
            orderIdx,
            hasActionableMatch,
            maxScore: hasActionableMatch ? maxActionableScore : maxBaselineScore,
            effectiveSeverity: elevatedSeverity ?? camp.severity,
            precomputedByTarget,
          });
        }

        // Prioritize actionable hits and rank strictly by contextual systemImpactScore DESC.
        eligible.sort((a, b) => {
          if (a.hasActionableMatch !== b.hasActionableMatch) {
            return a.hasActionableMatch ? -1 : 1;
          }
          if (b.maxScore !== a.maxScore) {
            return b.maxScore - a.maxScore;
          }
          const sevDiff =
            SEVERITY_RANK[b.effectiveSeverity] - SEVERITY_RANK[a.effectiveSeverity];
          if (sevDiff !== 0) return sevDiff;
          return a.orderIdx - b.orderIdx;
        });

        for (const item of eligible) {
          if (bulletinsProcessed >= config.maxCampaignsPerTick) break;
          const { camp } = item;
          const bulletin = await deps.repo.upsertBulletin(
            ctx.orgId,
            {
              bulletinKey: camp.bulletinKey,
              sourceKind: camp.sourceKind,
              title: camp.title,
              severity: camp.severity,
              cweId: camp.cweId,
              sourceUrl: camp.sourceUrl,
              rawSummary: camp.rawSummary,
              patternCard: camp.patternCard,
              status: 'hunted',
            },
            nowIso,
          );
          const { runs, newlyOpenedCount, evaluatedTargetsCount } = await huntBulletin(
            ctx,
            bulletin,
            { trigger: 'auto', precomputedByTarget: item.precomputedByTarget },
          );
          incidentsOpened += newlyOpenedCount;
          if (evaluatedTargetsCount > 0 || runs.length === 0) {
            bulletinsProcessed += 1;
          }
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
        const result = await runOrgTick(ctx, 'manual');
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
              const orgRun = runOrgTick(
                {
                  orgId: cfg.orgId,
                  actorId: 'system:auto-watchdog',
                  correlationId: `auto_watchdog_${nowIso}`,
                },
                'scheduled',
              );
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
