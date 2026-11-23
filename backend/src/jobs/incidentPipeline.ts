import type { RequestContext } from '../repositories/types';
import type { IncidentStatus } from '../modules/security-engine/contracts/incident';
import type { IncidentRecord } from '../modules/incidents/incidents.repository';
import { isTerminalIncidentStatus } from '../modules/incidents/incidents.stateMachine';
import type { IncidentService } from '../modules/incidents/incidents.service';
import type { JobQueue } from './jobQueue';
import { AppError } from '../core/errors';
import type { GitHubPublisher } from '../modules/integrations/github/githubPublisher';

export interface PipelineContext {
  ctx: RequestContext;
  incident: IncidentRecord;
  incidents: IncidentService;
}

export type StepOutcome =
  | { kind: 'continue' }
  | { kind: 'terminal'; status: IncidentStatus; reason: string };

export interface IncidentPipelineStep {
  name: string;
  /**
   * Incident statuses this step acts on; any other status skips it. Without this, a re-run
   * from a later stage (e.g. escalated -> contained_remediating) would replay intake/exploit
   * and fail on an illegal transition.
   */
  appliesTo?: readonly IncidentStatus[];
  run(context: PipelineContext): Promise<StepOutcome>;
}

export function createPublishStep(publisher: GitHubPublisher): IncidentPipelineStep {
  return { name: 'publish', appliesTo: ['contained_remediating', 'awaiting_approval', 'pr_opened'], async run({ ctx, incident, incidents }) {
    const detail = await incidents.get(ctx, incident.id);
    for (const finding of detail.findings) {
      if (finding.status !== 'verified') continue;
      try { await publisher.publishFinding(ctx, { incidentId: incident.id, findingId: finding.id }); }
      catch (error) {
        // A failed finding must not block other findings or erase retryable approval state.
        // AppError messages are our own (no argv/stderr/token); anything else stays generic.
        const reason = error instanceof AppError ? error.message.slice(0, 300) : 'Publication failed; retry or reconnect GitHub';
        await incidents.emitEvent(ctx, incident.id, 'AUDIT_FAILED', { findingId: finding.id, stage: 'publish', reason });
      }
    }
    return { kind: 'continue' };
  } };
}

export interface IncidentPipeline {
  /** False when the incident's pipeline is already queued or running. */
  enqueue(orgId: string, incidentId: string): boolean;
  isQueued(incidentId: string): boolean;
  runNow(orgId: string, incidentId: string): Promise<void>;
}

export interface IncidentPipelineDeps {
  incidents: IncidentService;
  queue: JobQueue;
  steps?: readonly IncidentPipelineStep[];
  onError?: (incidentId: string, error: unknown) => void;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown pipeline error';
}

export function createIncidentPipeline(deps: IncidentPipelineDeps): IncidentPipeline {
  const { incidents, queue } = deps;
  const steps = deps.steps ?? [];

  async function runNow(orgId: string, incidentId: string): Promise<void> {
    const bootstrap: RequestContext = {
      orgId,
      actorId: 'system:incident-pipeline',
      correlationId: `pipeline_${incidentId}`,
    };
    const initial = (await incidents.get(bootstrap, incidentId)).incident;
    const ctx: RequestContext = { ...bootstrap, actorId: initial.accountableHumanId };

    try {
      for (const step of steps) {
        const current = (await incidents.get(ctx, incidentId)).incident;
        if (isTerminalIncidentStatus(current.status)) return;
        if (step.appliesTo && !step.appliesTo.includes(current.status)) continue;

        const outcome = await step.run({ ctx, incident: current, incidents });
        if (outcome.kind === 'terminal') {
          await incidents.transition(ctx, incidentId, outcome.status, {
            reason: outcome.reason,
            evidence: { step: step.name },
          });
          return;
        }
      }
    } catch (error) {
      deps.onError?.(incidentId, error);
      const current = (await incidents.get(ctx, incidentId)).incident;
      if (!isTerminalIncidentStatus(current.status)) {
        await incidents.transition(ctx, incidentId, 'failed', {
          reason: `Pipeline step failed: ${errorMessage(error)}`.slice(0, 1000),
        });
      }
    }
  }

  return {
    runNow,
    enqueue(orgId, incidentId) {
      return queue.enqueue(`incident:${incidentId}`, () => runNow(orgId, incidentId));
    },
    isQueued(incidentId) {
      return queue.has(`incident:${incidentId}`);
    },
  };
}
