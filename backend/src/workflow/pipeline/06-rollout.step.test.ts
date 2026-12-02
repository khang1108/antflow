import { describe, expect, it } from 'vitest';
import type { RequestContext } from '../../core/context';
import { DEFAULT_CANARY_CONFIG, type FindingStatus, type IncidentStatus, type Rollout } from '../../contracts/incident';
import type { IncidentService } from '../incident/incidents.service';
import { createRolloutHooks } from './06-rollout.step';

const SAMPLE_ROLLOUT: Rollout = {
  id: 'ro_1',
  orgId: 'org-1',
  incidentId: 'inc_1',
  findingId: 'fnd_1',
  targetId: 'minibank-mobile',
  policyId: 'pol_1',
  commitSha: '1'.repeat(40),
  diffSha256: 'a'.repeat(64),
  status: 'rolled_back',
  currentStep: 0,
  canary: DEFAULT_CANARY_CONFIG,
  steps: [],
  rollbackReason: 'p95 latency exceeded threshold',
  rollbackLatencyMs: 8,
  candidateRequestsBeforeRollback: 12,
  startedBy: 'system:rollout-controller',
  startedAt: '2026-11-28T00:00:00.000Z',
  passedAt: null,
  endedAt: '2026-11-28T00:00:10.000Z',
};

describe('06-rollout.step — createRolloutHooks onRolledBack sibling finding behavior', () => {
  it('resumes pipeline in contained_remediating when a sibling verified finding remains, and escalates when none remain', async () => {
    const findingTransitions: Array<{ findingId: string; to: FindingStatus }> = [];
    const incidentTransitions: Array<{ to: IncidentStatus }> = [];
    const resumed: Array<{ orgId: string; incidentId: string }> = [];

    let siblingStatus: 'verified' | 'escalated' = 'verified';
    let currentIncidentStatus: 'contained_remediating' | 'escalated' = 'contained_remediating';

    const incidentsStub: Pick<IncidentService, 'transitionFinding' | 'transition' | 'get'> = {
      async transitionFinding(_ctx: RequestContext, _incId: string, findingId: string, to: FindingStatus) {
        findingTransitions.push({ findingId, to });
        return {} as never;
      },
      async transition(_ctx: RequestContext, _incId: string, to: IncidentStatus) {
        incidentTransitions.push({ to });
        currentIncidentStatus = to as 'contained_remediating' | 'escalated';
        return {} as never;
      },
      async get() {
        return {
          incident: { id: 'inc_1', status: currentIncidentStatus },
          findings: [
            { id: 'fnd_1', status: 'escalated' },
            { id: 'fnd_2', status: siblingStatus },
          ],
          artifacts: [],
        } as never;
      },
    };

    const hooks = createRolloutHooks({
      incidents: incidentsStub as unknown as IncidentService,
      resumePipeline: (orgId, incidentId) => resumed.push({ orgId, incidentId }),
    });

    const ctx: RequestContext = {
      orgId: 'org-1',
      actorId: 'system:rollout-controller',
      correlationId: 'ro_1',
    };

    // Case 1: sibling fnd_2 is still verified -> fnd_1 escalates, incident is NOT escalated, pipeline resumes!
    await hooks.onRolledBack!(ctx, SAMPLE_ROLLOUT);
    expect(findingTransitions).toEqual([{ findingId: 'fnd_1', to: 'escalated' }]);
    expect(incidentTransitions).toEqual([]);
    expect(resumed).toEqual([{ orgId: 'org-1', incidentId: 'inc_1' }]);

    // Case 2: no verified siblings remain -> incident escalates and pipeline is not resumed
    siblingStatus = 'escalated';
    findingTransitions.length = 0;
    incidentTransitions.length = 0;
    resumed.length = 0;

    await hooks.onRolledBack!(ctx, SAMPLE_ROLLOUT);
    expect(findingTransitions).toEqual([{ findingId: 'fnd_1', to: 'escalated' }]);
    expect(incidentTransitions).toEqual([{ to: 'escalated' }]);
    expect(resumed).toEqual([]);
  });
});
