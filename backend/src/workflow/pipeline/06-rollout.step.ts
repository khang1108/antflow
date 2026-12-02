import { AppError } from '../../core/errors';
import type { IncidentPipelineStep } from './incidentPipeline';
import type { RequestContext } from '../../core/context';
import type { IncidentService } from '../incident/incidents.service';
import type { IncidentsRepository } from '../incident/incidents.repository';
import type { Rollout } from '../../contracts/incident';
import type { RolloutController, RolloutHooks } from '../../shield/rollouts/rolloutController';

function reasonOf(error: unknown): string {
  return error instanceof AppError ? error.message.slice(0, 300) : 'Staging canary could not start';
}

/**
 * Pre-merge staging canary: after verification (tests + arbiter-judge), a verified finding whose report says
 * autonomyLevel 2 (stateless change, policy opted in) is canaried on the staging replica before its
 * Draft PR is opened. Nothing here touches production. Anything that blocks the canary leaves the
 * finding `verified`, so the publish step that follows opens the Draft PR without canary evidence.
 */
export function createRolloutStep(deps: {
  rollouts: Pick<RolloutController, 'start' | 'listForIncident'>;
  incidentsRepo: Pick<IncidentsRepository, 'getLatestTrustReportByFinding'>;
}): IncidentPipelineStep {
  return {
    name: 'rollout',
    appliesTo: ['contained_remediating'],
    async run({ ctx, incident, incidents }) {
      const { findings } = await incidents.get(ctx, incident.id);
      const previous = await deps.rollouts.listForIncident(ctx, incident.id);
      for (const finding of findings) {
        if (finding.status !== 'verified') continue;
        // Already canaried this exact diff and passed: the publish step takes it from here.
        if (previous.some((r) => r.findingId === finding.id && r.status === 'passed' && r.diffSha256 === finding.diffSha256)) continue;
        const report = await deps.incidentsRepo.getLatestTrustReportByFinding(ctx.orgId, finding.id);
        if (report?.verdict !== 'verified' || report.autonomyLevel !== 2) continue;
        try {
          await deps.rollouts.start(ctx, { incidentId: incident.id, findingId: finding.id });
          // One canary per target: the rest stay verified and are published once this one ends.
          return { kind: 'continue' };
        } catch (error) {
          await incidents.emitEvent(ctx, incident.id, 'AUDIT_FAILED', { findingId: finding.id, stage: 'rollout', reason: `Staging canary skipped, publishing without it: ${reasonOf(error)}` });
        }
      }
      return { kind: 'continue' };
    },
  };
}

/** A passed canary resumes the pipeline (publish); a failed one hands the incident to a human. */
export function createRolloutHooks(deps: {
  incidents: IncidentService;
  /** Late-bound: the pipeline is created after the rollout controller. */
  resumePipeline: (orgId: string, incidentId: string) => void;
}): RolloutHooks {
  return {
    async onPassed(_ctx: RequestContext, rollout: Rollout) {
      deps.resumePipeline(rollout.orgId, rollout.incidentId);
    },
    async onRolledBack(ctx: RequestContext, rollout: Rollout) {
      const reason = `Staging canary ${rollout.status === 'aborted' ? 'aborted' : 'rolled back'}: ${rollout.rollbackReason ?? 'see rollout'}. No Draft PR for this fix; human review required.`;
      try { await deps.incidents.transitionFinding(ctx, rollout.incidentId, rollout.findingId, 'escalated', { reason }); } catch { /* already moved */ }
      try {
        const { incident, findings } = await deps.incidents.get(ctx, rollout.incidentId);
        const hasSiblingVerified = findings.some((f) => f.id !== rollout.findingId && f.status === 'verified');
        if (hasSiblingVerified) {
          if (incident.status !== 'contained_remediating') {
            try {
              await deps.incidents.transition(ctx, rollout.incidentId, 'contained_remediating', {
                reason: 'Sibling verified findings remain ready for staging/publication',
              });
            } catch {
              /* already in contained_remediating */
            }
          }
          deps.resumePipeline(rollout.orgId, rollout.incidentId);
          return;
        }
      } catch {
        /* fall through to escalation */
      }
      try { await deps.incidents.transition(ctx, rollout.incidentId, 'escalated', { reason, eventType: 'INCIDENT_ESCALATED' }); } catch { /* already moved */ }
    },
  };
}
