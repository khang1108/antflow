import { AppError } from '../../core/errors';
import type { IncidentPipelineStep } from '../../jobs/incidentPipeline';
import type { RequestContext } from '../../repositories/types';
import type { IncidentService } from '../incidents/incidents.service';
import type { IncidentsRepository } from '../incidents/incidents.repository';
import type { Rollout, RolloutStatus } from '../security-engine/contracts/incident';
import type { RolloutController, RolloutHooks } from './rolloutController';

interface ProvisionalPublisher {
  autoDraftProblem(ctx: RequestContext, incidentId: string, findingId: string): Promise<string | null>;
  publishProvisional(ctx: RequestContext, input: { incidentId: string; findingId: string; rolloutId: string; confirmDeadline: string }): Promise<unknown>;
}

function reasonOf(error: unknown): string {
  return error instanceof AppError ? error.message.slice(0, 300) : 'Rollout could not start';
}

/**
 * Level 2 (spec §3.7-3.8): after the Trust Gate, a verified finding whose Trust Report says
 * autonomyLevel 2 is canaried instead of published. Anything that blocks the canary leaves the
 * finding `verified`, so the publish step that follows takes the level-3 path unchanged.
 */
export function createRolloutStep(deps: {
  rollouts: Pick<RolloutController, 'start'>;
  publisher: Pick<ProvisionalPublisher, 'autoDraftProblem'>;
  incidentsRepo: Pick<IncidentsRepository, 'getLatestTrustReportByFinding'>;
}): IncidentPipelineStep {
  return {
    name: 'rollout',
    appliesTo: ['contained_remediating'],
    async run({ ctx, incident, incidents }) {
      const { findings } = await incidents.get(ctx, incident.id);
      for (const finding of findings) {
        if (finding.status !== 'verified') continue;
        const report = await deps.incidentsRepo.getLatestTrustReportByFinding(ctx.orgId, finding.id);
        if (report?.verdict !== 'verified' || report.autonomyLevel !== 2) continue;
        // The human confirms a provisional fix by merging its Draft PR: no merge path, no canary.
        const problem = await deps.publisher.autoDraftProblem(ctx, incident.id, finding.id);
        if (problem) {
          await incidents.emitEvent(ctx, incident.id, 'AUDIT_FAILED', { findingId: finding.id, stage: 'rollout', reason: `Level 2 skipped, proposing instead: ${problem}` });
          continue;
        }
        try {
          await deps.rollouts.start(ctx, { incidentId: incident.id, findingId: finding.id });
          // One rollout per target: the rest stay verified and are proposed after this one ends.
          return { kind: 'continue' };
        } catch (error) {
          await incidents.emitEvent(ctx, incident.id, 'AUDIT_FAILED', { findingId: finding.id, stage: 'rollout', reason: `Level 2 skipped, proposing instead: ${reasonOf(error)}` });
        }
      }
      return { kind: 'continue' };
    },
  };
}

/** Promotion opens the provisional Draft PR; a canary rollback hands the incident to a human. */
export function createRolloutHooks(deps: { incidents: IncidentService; publisher: Pick<ProvisionalPublisher, 'publishProvisional'> }): RolloutHooks {
  return {
    async onPromoted(ctx: RequestContext, rollout: Rollout) {
      try {
        await deps.publisher.publishProvisional(ctx, {
          incidentId: rollout.incidentId, findingId: rollout.findingId, rolloutId: rollout.id,
          confirmDeadline: rollout.confirmDeadline ?? '',
        });
      } catch (error) {
        // Without a PR nobody can confirm; the confirm window then reverts the fix on its own.
        await deps.incidents.emitEvent(ctx, rollout.incidentId, 'AUDIT_FAILED', {
          findingId: rollout.findingId, stage: 'publish', reason: `Provisional Draft PR not opened: ${reasonOf(error)}`,
        });
      }
    },
    async onRolledBack(ctx: RequestContext, rollout: Rollout, previousStatus: RolloutStatus) {
      // After promotion the incident already waits for a human (awaiting_approval) with its PR open.
      if (previousStatus === 'promoted_provisional') return;
      const reason = `Canary ${rollout.status === 'aborted' ? 'aborted' : 'rolled back'}: ${rollout.rollbackReason ?? 'see rollout'}. Containment stays active; human review required.`;
      try { await deps.incidents.transitionFinding(ctx, rollout.incidentId, rollout.findingId, 'escalated', { reason }); } catch { /* already moved */ }
      try { await deps.incidents.transition(ctx, rollout.incidentId, 'escalated', { reason, eventType: 'INCIDENT_ESCALATED' }); } catch { /* already moved */ }
    },
  };
}
