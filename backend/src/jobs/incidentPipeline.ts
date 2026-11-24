import type { RequestContext } from '../repositories/types';
import type { IncidentStatus } from '../modules/security-engine/contracts/incident';
import type { IncidentRecord } from '../modules/incidents/incidents.repository';
import { isTerminalIncidentStatus } from '../modules/incidents/incidents.stateMachine';
import type { IncidentService } from '../modules/incidents/incidents.service';
import type { JobQueue } from './jobQueue';
import { AppError } from '../core/errors';
import type { GitHubPublisher } from '../modules/integrations/github/githubPublisher';
import { describeProviderError } from '../modules/security-engine/llm/describeProviderError';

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

export const PUBLISHABLE_INCIDENT_STATUSES: readonly IncidentStatus[] = ['contained_remediating', 'awaiting_approval', 'pr_opened'];

export interface PublishAttemptResult {
  attempted: number;
  failures: { findingId: string; reason: string }[];
}

/**
 * Publishes every verified finding of an incident (Draft PR or approval request, decided by the
 * publisher). A failed finding emits AUDIT_FAILED (stage `publish`) and does not block the others.
 */
export async function publishVerifiedFindings(
  publisher: GitHubPublisher,
  incidents: IncidentService,
  ctx: RequestContext,
  incidentId: string,
): Promise<PublishAttemptResult> {
  const detail = await incidents.get(ctx, incidentId);
  const result: PublishAttemptResult = { attempted: 0, failures: [] };
  for (const finding of detail.findings) {
    if (finding.status !== 'verified') continue;
    result.attempted += 1;
    try { await publisher.publishFinding(ctx, { incidentId, findingId: finding.id }); }
    catch (error) {
      // A failed finding must not block other findings or erase retryable approval state.
      // AppError messages are our own (no argv/stderr/token); anything else stays generic.
      const reason = error instanceof AppError ? error.message.slice(0, 300) : 'Publication failed; retry or reconnect GitHub';
      result.failures.push({ findingId: finding.id, reason });
      await incidents.emitEvent(ctx, incidentId, 'AUDIT_FAILED', { findingId: finding.id, stage: 'publish', reason });
    }
  }
  return result;
}

export function createPublishStep(publisher: GitHubPublisher): IncidentPipelineStep {
  return { name: 'publish', appliesTo: PUBLISHABLE_INCIDENT_STATUSES, async run({ ctx, incident, incidents }) {
    await publishVerifiedFindings(publisher, incidents, ctx, incident.id);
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
  if (error === undefined || error === null) return 'Unknown pipeline error';
  return describeProviderError(error);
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
