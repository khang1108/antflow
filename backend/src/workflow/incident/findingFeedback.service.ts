import { ValidationError } from '../../core/errors';
import type { RequestContext } from '../../core/context';
import type { Clock } from '../../core/security';
import type { IncidentService } from './incidents.service';
import { TERMINAL_INCIDENT_STATUSES } from './incidents.stateMachine';
import type { FindingFeedbackRepository } from './findingFeedback.repository';
import type { FalsePositiveInput } from '../campaign/suppression';
import { recordFindingFeedbackBodySchema, type FindingFeedbackRecord, type RecordFindingFeedbackInput } from './findingFeedback.schemas';

export interface FindingFeedbackService {
  record(ctx: RequestContext, incidentId: string, input: RecordFindingFeedbackInput): Promise<FindingFeedbackRecord>;
  list(ctx: RequestContext, incidentId: string): Promise<FindingFeedbackRecord[]>;
}

const CLOSE_REASON: Record<Exclude<RecordFindingFeedbackInput['verdict'], 'true_positive'>, string> = {
  false_positive: 'Engineer marked the finding a false positive',
  accepted_risk: 'Engineer accepted the risk',
  duplicate: 'Engineer marked the finding a duplicate',
};

/**
 * Design §10.1: a human verdict on a confirmed finding. Recorded append-only and as an incident
 * event; a non-TP verdict cancels the incident if it is still open (the pipeline stops there, no
 * Draft PR). Org scoping comes from `incidents.get`, which 404s across orgs.
 */
export function createFindingFeedbackService(deps: {
  repo: FindingFeedbackRepository;
  incidents: IncidentService;
  clock: Clock;
  /** Plan 6.8: a false-positive verdict proposes a suppression rule (activated by a second person). */
  onFalsePositive?: (ctx: RequestContext, input: FalsePositiveInput) => Promise<unknown>;
}): FindingFeedbackService {
  return {
    async record(ctx, incidentId, rawInput) {
      // Re-validated here so the note/duplicate rules hold for every caller, not just the route.
      const input = recordFindingFeedbackBodySchema.parse(rawInput);
      const { incident, findings } = await deps.incidents.get(ctx, incidentId);
      if (input.duplicateOfIncidentId !== undefined) {
        if (input.duplicateOfIncidentId === incidentId) throw new ValidationError('An incident cannot duplicate itself');
        await deps.incidents.get(ctx, input.duplicateOfIncidentId);
      }
      const record = await deps.repo.append({
        orgId: ctx.orgId,
        incidentId,
        verdict: input.verdict,
        note: input.note ?? null,
        duplicateOfIncidentId: input.duplicateOfIncidentId ?? null,
        actorId: ctx.actorId,
        nowIso: deps.clock.now().toISOString(),
      });
      await deps.incidents.emitEvent(ctx, incidentId, 'FINDING_FEEDBACK_RECORDED', {
        feedbackId: record.id,
        verdict: record.verdict,
        actorId: ctx.actorId,
        ...(record.duplicateOfIncidentId ? { duplicateOfIncidentId: record.duplicateOfIncidentId } : {}),
      });
      if (input.verdict === 'false_positive' && deps.onFalsePositive && findings[0]) {
        const finding = findings[0];
        const winning = (incident.detail.winningExploits ?? []).find((w) => w.findingId === finding.id && w.round === 0) ?? incident.detail.winningExploits?.[0];
        const first = winning?.exploit.requests[0];
        await deps.onFalsePositive(ctx, {
          incidentId,
          targetId: incident.targetId,
          vulnClass: finding.vulnClass,
          findingTitle: finding.title,
          firstRequest: first ? { method: first.method, path: first.path, service: first.service } : null,
          note: input.note ?? null,
        });
      }
      if (input.verdict !== 'true_positive' && !TERMINAL_INCIDENT_STATUSES.has(incident.status)) {
        await deps.incidents.transition(ctx, incidentId, 'cancelled', {
          reason: `${CLOSE_REASON[input.verdict]}${input.note ? `: ${input.note}` : ''}`.slice(0, 1000),
          evidence: { feedbackId: record.id, verdict: input.verdict, closedBy: ctx.actorId },
        });
      }
      return record;
    },

    list(ctx, incidentId) {
      return deps.incidents.get(ctx, incidentId).then(() => deps.repo.listByIncident(ctx.orgId, incidentId));
    },
  };
}
