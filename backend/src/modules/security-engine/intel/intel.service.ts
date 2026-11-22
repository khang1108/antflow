import { resolveContainedPath } from '../guardrails/pathContainment';
import type { Clock } from '../../../core/security/ports';
import type { RequestContext } from '../../../repositories/types';
import type { IncidentPipeline } from '../../../jobs/incidentPipeline';
import type { IncidentService } from '../../incidents/incidents.service';
import { isTerminalIncidentStatus } from '../../incidents/incidents.stateMachine';
import type { SecurityAdvisoriesRepository, SecurityAdvisoryRecord } from '../../incidents/securityAdvisories.repository';
import type { SecurityTargetsRepository } from '../../incidents/securityTargets.repository';
import { AppError } from '../../../core/errors';
import { ValidationError } from '../../../core/errors';
import type { WorkerService } from '../../workers/workers.service';
import { ensureCoreWorker } from '../workforce/coreWorkers';
import { assessExposure } from './exposure';
import { parseOsvAdvisory } from './osv';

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

export interface IntelService {
  importAdvisory(
    ctx: RequestContext,
    rawAdvisory: unknown,
    options?: { targetIds?: string[] },
  ): Promise<AdvisoryImportResult>;
  listAdvisories(ctx: RequestContext): Promise<Array<Omit<SecurityAdvisoryRecord, 'rawPayloadJson'>>>;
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
}

function publicView(record: SecurityAdvisoryRecord): Omit<SecurityAdvisoryRecord, 'rawPayloadJson'> {
  const { rawPayloadJson: _raw, ...rest } = record;
  return rest;
}

export function createIntelService(deps: IntelServiceDeps): IntelService {
  const { advisories, targets, incidents, pipeline, clock, fixturesRoot, workers, worktreesRoot } = deps;

  return {
    async importAdvisory(ctx, rawAdvisory, options = {}) {
      // Parse before persisting: only deterministic, schema-checked fields are trusted.
      const core = parseOsvAdvisory(rawAdvisory);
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
      else if (allClean) await advisories.updateStatus(ctx.orgId, core.advisoryId, 'not_affected');

      const latest = (await advisories.getByAdvisoryId(ctx.orgId, core.advisoryId)) ?? record;
      return { advisory: publicView(latest), createdNew: created, results };
    },

    async listAdvisories(ctx) {
      return (await advisories.listByOrg(ctx.orgId)).map(publicView);
    },
  };
}
