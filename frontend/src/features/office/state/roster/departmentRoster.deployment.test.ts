import { it, expect, describe } from 'vitest';
import { makeDepartments, CORE_ROSTER, assertEightSolidInvariant } from './testFixtures';
import { type ActivitiesByTargetMap, buildCampusDeploymentPlan } from '../departmentRoster';
import { roleActivityKey } from '../incidentActivity';

describe('departmentRoster (Concept C)', () => {
  it('deploys active field specialists to Service Pods and removes them from Security HQ', () => {
    const depts = makeDepartments();
    const activitiesByTarget: ActivitiesByTargetMap = {
      't-finledger': {
        [roleActivityKey('threat-intel-digest')]: {
          status: 'working',
          label: 'Reading advisory',
          targetId: 't-finledger',
        },
        [roleActivityKey('anomaly-triage')]: {
          status: 'meeting',
          label: 'Triaging affected target',
          targetId: 't-finledger',
        },
        [roleActivityKey('Arbiter')]: {
          status: 'working',
          label: 'Replaying exploit in sandbox',
          targetId: 't-finledger',
        },
        [roleActivityKey('surface-mapper')]: {
          status: 'working',
          label: 'Mapping attack surface',
          targetId: 't-finledger',
        },
        [roleActivityKey('Red Team')]: {
          status: 'working',
          label: 'Proving exploitability',
          targetId: 't-finledger',
        },
        [roleActivityKey('Blue Team')]: {
          status: 'collaborating',
          label: 'Hardening patch',
          targetId: 't-finledger',
        },
        [roleActivityKey('containment-reviewer')]: {
          status: 'working',
          label: 'Arming gateway shield',
          targetId: 't-finledger',
        },
        // Security Gatekeeper stays in HQ when waiting for human approval
        [roleActivityKey('gatekeeper-reviewer')]: {
          status: 'waiting',
          label: 'Awaiting human approval for Draft PR',
          targetId: 't-finledger',
        },
      },
    };

    const plan = buildCampusDeploymentPlan(depts, CORE_ROSTER, activitiesByTarget);
    assertEightSolidInvariant(plan);

    const finEntries = plan.entriesByDeptId.get('dept:finledger-pay') ?? [];
    expect(finEntries).toHaveLength(4);
    expect(new Map(finEntries.map((e) => [e.baseWorkerId, e.worker.seatAnchorId]))).toEqual(
      new Map([
        ['w-recon', 'pod-graphify'],
        ['w-red', 'pod-sandbox'],
        ['w-blue', 'pod-worktree'],
        ['w-contain', 'pod-gateway'],
      ]),
    );
    expect(finEntries.every((e) => e.deploymentMode === 'field' && !e.isHoloRelay)).toBe(true);
    // Home HQ desk is preserved for inspector metadata
    expect(finEntries.find((e) => e.baseWorkerId === 'w-red')?.worker.deskAnchorId).toBe(
      'desk-b-01',
    );

    const hqEntries = plan.entriesByDeptId.get('dept:fleet-command') ?? [];
    expect(hqEntries.map((e) => e.baseWorkerId)).toEqual([
      'w-intel',
      'w-triage',
      'w-arbiter',
      'w-gate',
    ]);
    expect(hqEntries.find((e) => e.baseWorkerId === 'w-gate')?.worker.assignedTargetId).toBe(
      't-finledger',
    );

    // Gatekeeper deploys to pod-canary ONLY when working or error
    const canaryActivities: ActivitiesByTargetMap = {
      't-finledger': {
        [roleActivityKey('gatekeeper-reviewer')]: {
          status: 'working',
          label: 'Running staging canary',
          targetId: 't-finledger',
        },
      },
    };
    const canaryPlan = buildCampusDeploymentPlan(depts, CORE_ROSTER, canaryActivities);
    assertEightSolidInvariant(canaryPlan);
    const deployedGate = (canaryPlan.entriesByDeptId.get('dept:finledger-pay') ?? []).find(
      (e) => e.baseWorkerId === 'w-gate',
    );
    expect(deployedGate?.worker.seatAnchorId).toBe('pod-canary');
    expect(canaryPlan.hqWorkerIds.has('w-gate')).toBe(false);
  });
});
