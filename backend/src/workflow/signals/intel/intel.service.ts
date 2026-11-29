import { resolveContainedPath } from '../../../engine/guardrails/pathContainment';
import type { Clock } from '../../../core/security/ports';
import type { RequestContext } from '../../../core/context';
import type { IncidentPipeline } from '../../pipeline/incidentPipeline';
import type { IncidentService } from '../../incident/incidents.service';
import { isTerminalIncidentStatus } from '../../incident/incidents.stateMachine';
import type { SecurityAdvisoriesRepository, SecurityAdvisoryRecord } from './advisories.repository';
import type { SecurityTargetRecord, SecurityTargetsRepository } from '../../../platform/targets/targets.repository';
import { AppError, ValidationError } from '../../../core/errors';
import type { WorkerService } from '../../../platform/workers/workers.service';
import { ensureCoreWorker } from '../../../platform/workers/coreWorkers';
import {
  assessContextualAdvisoryImpact,
  type ContextualTargetContext,
  type SystemImpactLevel,
} from './contextualRisk';
import { assessExposure } from './exposure';
import { parseOsvAdvisory } from './osv';
import type {
  WatchdogAdvisoryAssessmentRecord,
  WatchdogAssessmentDisposition,
  WatchdogRepository,
} from './watchdogConfig.repository';

export type TargetImportOutcome =
  | { targetId: string; outcome: 'not_affected'; reason: string }
  | { targetId: string; outcome: 'incident_opened'; incidentId: string; resolvedVersion: string }
  | { targetId: string; outcome: 'already_open'; incidentId: string }
  | { targetId: string; outcome: 'error'; reason: string };

export interface AdvisoryImportResult {
  advisory: Omit<SecurityAdvisoryRecord, 'rawPayloadJson'>;
  createdNew: boolean;
  results: TargetImportOutcome[];
}

export interface AdvisoryTargetAssessmentDto {
  targetId: string;
  packageName: string;
  resolvedVersion: string;
  dependencyScope: 'prod' | 'dev_only';
  reachabilityTier: string;
  systemImpactLevel: SystemImpactLevel;
  systemImpactScore: number;
  disposition: WatchdogAssessmentDisposition;
  incidentId: string | null;
  matchedEntrypoints: string[];
  hasAuthGuard: boolean;
  structuralSignals: string[];
  rationale: string;
}

export interface EnrichedAdvisorySummary extends Omit<SecurityAdvisoryRecord, 'rawPayloadJson'> {
  summary: string;
  fixedVersions: string[];
  cvss: number | null;
  maxSystemImpactLevel: SystemImpactLevel | null;
  maxSystemImpactScore: number | null;
  assessments: AdvisoryTargetAssessmentDto[];
}

export interface ImportAdvisoryOptions {
  targetIds?: string[];
  allowUnscoredFallback?: boolean;
  skipContextualAssessment?: boolean;
}

export interface IntelService {
  importAdvisory(
    ctx: RequestContext,
    rawAdvisory: unknown,
    options?: ImportAdvisoryOptions,
  ): Promise<AdvisoryImportResult>;
  listAdvisories(ctx: RequestContext): Promise<EnrichedAdvisorySummary[]>;
}

export interface IntelServiceDeps {
  advisories: SecurityAdvisoriesRepository;
  targets: SecurityTargetsRepository;
  incidents: IncidentService;
  pipeline: IncidentPipeline;
  clock: Clock;
  fixturesRoot: string;
  workers: WorkerService;
  /** Root of per-finding worktrees; core workers' workspace grants are limited to it. */
  worktreesRoot: string;
  watchdogRepo?: Pick<WatchdogRepository, 'upsertAdvisoryAssessment' | 'listAssessmentsByAdvisoryIds'>;
  resolveTargetContext?: (
    orgId: string,
    target: SecurityTargetRecord,
    targetRoot: string,
  ) => Promise<ContextualTargetContext>;
}

const SYSTEM_IMPACT_RANK: Record<SystemImpactLevel, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
  NONE: 0,
};

function publicView(record: SecurityAdvisoryRecord): Omit<SecurityAdvisoryRecord, 'rawPayloadJson'> {
  const { rawPayloadJson: _raw, ...rest } = record;
  return rest;
}

function toAssessmentDto(record: WatchdogAdvisoryAssessmentRecord): AdvisoryTargetAssessmentDto {
  return {
    targetId: record.targetId,
    packageName: record.packageName,
    resolvedVersion: record.resolvedVersion,
    dependencyScope: record.dependencyScope,
    reachabilityTier: record.reachabilityTier,
    systemImpactLevel: record.systemImpactLevel,
    systemImpactScore: record.systemImpactScore,
    disposition: record.disposition,
    incidentId: record.incidentId,
    matchedEntrypoints: record.matchedEntrypoints,
    hasAuthGuard: record.hasAuthGuard,
    structuralSignals: record.structuralSignals,
    rationale: record.rationale,
  };
}

function extractAdvisoryMeta(record: SecurityAdvisoryRecord): {
  summary: string;
  fixedVersions: string[];
  cvss: number | null;
} {
  if (record.rawPayloadJson) {
    try {
      const parsed = parseOsvAdvisory(JSON.parse(record.rawPayloadJson) as unknown, {
        fallbackSeverity: 'MEDIUM',
      });
      return {
        summary: parsed.summary,
        fixedVersions: [...new Set(parsed.affectedPackages.flatMap((p) => p.fixedVersions))],
        cvss: parsed.cvss ?? null,
      };
    } catch {
      // Fall back to stored digest or advisoryId when legacy rows lack raw OSV JSON.
    }
  }
  return {
    summary: record.digest?.summary ?? record.advisoryId,
    fixedVersions: [],
    cvss: null,
  };
}

export function createIntelService(deps: IntelServiceDeps): IntelService {
  const {
    advisories,
    targets,
    incidents,
    pipeline,
    clock,
    fixturesRoot,
    workers,
    worktreesRoot,
    watchdogRepo,
    resolveTargetContext,
  } = deps;

  async function recordContextualAssessment(input: {
    ctx: RequestContext;
    core: ReturnType<typeof parseOsvAdvisory>;
    exposure: Extract<ReturnType<typeof assessExposure>, { affected: true }>;
    target: SecurityTargetRecord;
    targetRoot: string;
    disposition: WatchdogAssessmentDisposition;
    incidentId: string | null;
    nowIso: string;
  }): Promise<void> {
    if (!watchdogRepo) return;
    const targetCtx: ContextualTargetContext = resolveTargetContext
      ? await resolveTargetContext(input.ctx.orgId, input.target, input.targetRoot).catch(() => ({
          targetId: input.target.targetId,
          targetRoot: input.targetRoot,
          manifest: input.target.manifest,
        }))
      : {
          targetId: input.target.targetId,
          targetRoot: input.targetRoot,
          manifest: input.target.manifest,
        };
    const impact = assessContextualAdvisoryImpact(input.core, input.exposure, targetCtx);
    await watchdogRepo.upsertAdvisoryAssessment({
      orgId: input.ctx.orgId,
      advisoryId: input.core.advisoryId,
      targetId: input.target.targetId,
      packageName: impact.packageName,
      resolvedVersion: impact.resolvedVersion,
      dependencyScope: impact.dependencyScope,
      reachabilityTier: impact.reachabilityTier,
      systemImpactLevel: impact.systemImpactLevel,
      systemImpactScore: impact.systemImpactScore,
      disposition: input.disposition,
      incidentId: input.incidentId,
      matchedEntrypoints: impact.matchedEntrypoints,
      hasAuthGuard: impact.hasAuthGuard,
      structuralSignals: impact.structuralSignals,
      rationale: impact.rationale,
      assessedAt: input.nowIso,
    });
  }

  return {
    async importAdvisory(ctx, rawAdvisory, options = {}) {
      // Parse before persisting: only deterministic, schema-checked fields are trusted.
      const core = parseOsvAdvisory(
        rawAdvisory,
        options.allowUnscoredFallback ? { fallbackSeverity: 'MEDIUM' } : undefined,
      );
      const nowIso = clock.now().toISOString();
      const { record, created } = await advisories.upsertReceived(ctx, {
        core,
        rawPayloadJson: JSON.stringify(rawAdvisory),
        nowIso,
      });

      const registered = await targets.listByOrg(ctx.orgId);
      const selected = options.targetIds
        ? registered.filter((target) => options.targetIds!.includes(target.targetId))
        : registered;
      if (selected.length === 0) {
        throw new ValidationError('No registered target matches this advisory import');
      }

      const existingIncidents = await incidents.list(ctx);
      const results: TargetImportOutcome[] = [];

      for (const target of selected) {
        try {
          const open = existingIncidents.find(
            (incident) =>
              incident.targetId === target.targetId &&
              incident.advisoryId === core.advisoryId &&
              !isTerminalIncidentStatus(incident.status),
          );
          if (open) {
            if (watchdogRepo && !options.skipContextualAssessment) {
              try {
                const targetRoot = resolveContainedPath(fixturesRoot, target.targetId, {
                  mustExist: true,
                  allowRoot: false,
                });
                const exposure = assessExposure(core, target.manifest, targetRoot);
                if (exposure.affected) {
                  await recordContextualAssessment({
                    ctx,
                    core,
                    exposure,
                    target,
                    targetRoot,
                    disposition: 'already_open',
                    incidentId: open.id,
                    nowIso,
                  });
                }
              } catch {
                // Best-effort contextual refresh for already-open incident.
              }
            }
            results.push({ targetId: target.targetId, outcome: 'already_open', incidentId: open.id });
            continue;
          }

          const targetRoot = resolveContainedPath(fixturesRoot, target.targetId, {
            mustExist: true,
            allowRoot: false,
          });
          const assessment = assessExposure(core, target.manifest, targetRoot);
          if (!assessment.affected) {
            results.push({ targetId: target.targetId, outcome: 'not_affected', reason: assessment.reason });
            continue;
          }

          // The incident's assignment belongs to the Arbiter, the deterministic orchestrator that
          // owns the response — never to whichever worker happens to be listed first.
          const arbiter = await ensureCoreWorker(workers, ctx, 'arbiter', target.ownerPrincipalId, {
            workspaceRoot: worktreesRoot,
          });
          const incident = await incidents.open(ctx, {
            source: 'cve',
            workerId: arbiter.id,
            targetId: target.targetId,
            advisoryId: core.advisoryId,
            accountableHumanId: target.ownerPrincipalId,
            severity: core.severity,
          });
          await incidents.emitEvent(ctx, incident.id, 'ADVISORY_RECEIVED', {
            advisoryId: core.advisoryId,
            package: assessment.package,
            severity: core.severity,
          });
          await incidents.patchDetail(ctx, incident.id, {
            exposure: {
              incidentId: incident.id,
              targetId: target.targetId,
              package: assessment.package,
              resolvedVersion: assessment.resolvedVersion,
              lockfilePath: assessment.lockfilePath,
              reachablePaths: [],
              businessFunctions: [],
            },
          });
          await incidents.emitEvent(ctx, incident.id, 'EXPOSURE_ASSESSED', {
            package: assessment.package,
            resolvedVersion: assessment.resolvedVersion,
            affectedRanges: assessment.affectedRanges,
          });
          if (!options.skipContextualAssessment) {
            await recordContextualAssessment({
              ctx,
              core,
              exposure: assessment,
              target,
              targetRoot,
              disposition: 'incident_opened',
              incidentId: incident.id,
              nowIso,
            });
          }
          pipeline.enqueue(ctx.orgId, incident.id);
          results.push({
            targetId: target.targetId,
            outcome: 'incident_opened',
            incidentId: incident.id,
            resolvedVersion: assessment.resolvedVersion,
          });
        } catch (error) {
          if (!(error instanceof AppError)) throw error;
          results.push({ targetId: target.targetId, outcome: 'error', reason: error.message });
        }
      }

      const opened = results.some((r) => r.outcome === 'incident_opened' || r.outcome === 'already_open');
      const allClean = results.every((r) => r.outcome === 'not_affected');
      if (opened) await advisories.updateStatus(ctx.orgId, core.advisoryId, 'incident_opened');
      else if (allClean && record.status !== 'incident_opened') {
        await advisories.updateStatus(ctx.orgId, core.advisoryId, 'not_affected');
      }

      const latest = (await advisories.getByAdvisoryId(ctx.orgId, core.advisoryId)) ?? record;
      return { advisory: publicView(latest), createdNew: created, results };
    },

    async listAdvisories(ctx) {
      const records = await advisories.listByOrg(ctx.orgId);
      const assessmentsMap = watchdogRepo
        ? await watchdogRepo.listAssessmentsByAdvisoryIds(
            ctx.orgId,
            records.map((r) => r.advisoryId),
          )
        : new Map<string, WatchdogAdvisoryAssessmentRecord[]>();

      return records.map((record) => {
        const meta = extractAdvisoryMeta(record);
        const rawAssessments = assessmentsMap.get(record.advisoryId) ?? [];
        const sortedAssessments = [...rawAssessments].sort(
          (a, b) =>
            b.systemImpactScore - a.systemImpactScore ||
            SYSTEM_IMPACT_RANK[b.systemImpactLevel] - SYSTEM_IMPACT_RANK[a.systemImpactLevel],
        );
        const top = sortedAssessments[0] ?? null;
        return {
          ...publicView(record),
          summary: meta.summary,
          fixedVersions: meta.fixedVersions,
          cvss: meta.cvss,
          maxSystemImpactLevel: top ? top.systemImpactLevel : null,
          maxSystemImpactScore: top ? top.systemImpactScore : null,
          assessments: sortedAssessments.map(toAssessmentDto),
        };
      });
    },
  };
}
