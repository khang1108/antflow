import { it, expect, describe } from 'vitest';
import { makeDepartments, CORE_ROSTER } from './testFixtures';
import {
  type ActivitiesByTargetMap,
  buildCampusDeploymentPlan,
  resolvePreferredScopedWorkerId,
  resolveVisibleDepartmentWorkers,
  resolveSelectedDepartmentWorker,
} from '../departmentRoster';
import { roleActivityKey } from '../incidentActivity';

describe('departmentRoster (Concept C)', () => {
  it('computes scoped conduit tones and resolves visible/selected/scoped workers accurately', () => {
    const depts = makeDepartments();
    const activitiesByTarget: ActivitiesByTargetMap = {
      't-finledger': {
        [roleActivityKey('Red Team')]: {
          status: 'collaborating',
          label: 'Testing bypasses (round 1)',
          targetId: 't-finledger',
          updatedAt: '2026-11-28T00:05:00.000Z',
        },
        [roleActivityKey('Blue Team')]: {
          status: 'collaborating',
          label: 'Patching (round 1)',
          targetId: 't-finledger',
          updatedAt: '2026-11-28T00:05:00.000Z',
        },
      },
      't-minibank': {
        [roleActivityKey('Red Team')]: {
          status: 'working',
          label: 'Proving exploit',
          targetId: 't-minibank',
          updatedAt: '2026-11-28T00:06:00.000Z',
        },
      },
    };

    const plan = buildCampusDeploymentPlan(depts, CORE_ROSTER, activitiesByTarget);
    // minibank has higher status priority ('working' > 'collaborating'), so solid Red -> minibank, holo Red -> finledger
    expect(plan.podSummaryByDeptId.get('dept:minibank-mobile')?.conduitTone).toBe('emerald');
    expect(plan.podSummaryByDeptId.get('dept:finledger-pay')?.conduitTone).toBe('sky');
    expect(plan.podSummaryByDeptId.get('dept:docflow-vault')?.hasActiveConduit).toBe(false);
    expect(plan.podSummaryByDeptId.get('dept:docflow-vault')?.conduitTone).toBe('idle');

    // resolvePreferredScopedWorkerId prefers primary solid in 'all' mode, and holo in secondary pod
    expect(
      resolvePreferredScopedWorkerId(
        'w-red',
        'all',
        depts,
        plan.metaByScopedId,
        plan.allEntries,
      ),
    ).toBe('dept:minibank-mobile::w-red');
    expect(
      resolvePreferredScopedWorkerId(
        'w-red',
        'dept:finledger-pay',
        depts,
        plan.metaByScopedId,
        plan.allEntries,
      ),
    ).toBe('holo::dept:finledger-pay::w-red');
    expect(
      resolvePreferredScopedWorkerId(
        'w-red',
        'dept:docflow-vault',
        depts,
        plan.metaByScopedId,
        plan.allEntries,
      ),
    ).toBeNull();

    // 'all' returns all 8 workers annotated with live assignment metadata
    const visibleAll = resolveVisibleDepartmentWorkers(
      CORE_ROSTER,
      depts,
      'all',
      activitiesByTarget,
    );
    expect(visibleAll).toHaveLength(8);
    const allRed = visibleAll.find((w) => w.workerId === 'w-red');
    expect(allRed?.assignedDeptId).toBe('dept:minibank-mobile');
    expect(allRed?.assignedTargetId).toBe('t-minibank');
    expect(allRed?.deploymentMode).toBe('field');

    // 'dept:finledger-pay' returns solid Blue + holo Red
    const visibleFin = resolveVisibleDepartmentWorkers(
      CORE_ROSTER,
      depts,
      'dept:finledger-pay',
      activitiesByTarget,
    );
    expect(visibleFin.map((w) => [w.workerId, w.deploymentMode, w.isHoloRelay])).toEqual([
      ['w-red', 'holo_relay', true],
      ['w-blue', 'field', false],
    ]);

    // Clicking holo Red in finledger while in 'all' mode preserves base workerId and holo metadata
    const selectedHolo = resolveSelectedDepartmentWorker({
      displayWorkers: CORE_ROSTER,
      visibleDepartmentWorkers: visibleAll,
      departments: depts,
      activeDepartmentId: 'all',
      selectedWorkerId: 'w-red',
      selectedWorkerDeptId: 'dept:finledger-pay',
      activitiesByTarget,
    });
    expect(selectedHolo?.workerId).toBe('w-red');
    expect(selectedHolo?.baseWorkerId).toBe('w-red');
    expect(selectedHolo?.assignedDeptId).toBe('dept:finledger-pay');
    expect(selectedHolo?.assignedTargetId).toBe('t-finledger');
    expect(selectedHolo?.deploymentMode).toBe('holo_relay');
    expect(selectedHolo?.isHoloRelay).toBe(true);

    // Switching to an idle pod closes selection
    const visibleIdleDoc = resolveVisibleDepartmentWorkers(
      CORE_ROSTER,
      depts,
      'dept:docflow-vault',
      activitiesByTarget,
    );
    expect(visibleIdleDoc).toEqual([]);
    expect(
      resolveSelectedDepartmentWorker({
        displayWorkers: CORE_ROSTER,
        visibleDepartmentWorkers: visibleIdleDoc,
        departments: depts,
        activeDepartmentId: 'dept:docflow-vault',
        selectedWorkerId: 'w-red',
        selectedWorkerDeptId: 'dept:docflow-vault',
        activitiesByTarget,
      }),
    ).toBeNull();
  });
});
