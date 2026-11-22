import type { RequestContext } from '../repositories/types';
import type { IncidentStatus } from '../modules/security-engine/contracts/incident';
import type { IncidentRecord } from '../modules/incidents/incidents.repository';
import { isTerminalIncidentStatus } from '../modules/incidents/incidents.stateMachine';
import type { IncidentService } from '../modules/incidents/incidents.service';
import type { JobQueue } from './jobQueue';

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
  run(context: PipelineContext): Promise<StepOutcome>;
}

export interface IncidentPipeline {
  enqueue(orgId: string, incidentId: string): void;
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
      queue.enqueue(`incident:${incidentId}`, () => runNow(orgId, incidentId));
    },
  };
}
