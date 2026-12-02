import { it, expect, describe } from 'vitest';
import { makeDepartments, CORE_ROSTER, assertEightSolidInvariant } from './roster/testFixtures';
import { buildCampusDeploymentPlan, resolveVisibleDepartmentWorkers } from './departmentRoster';

describe('departmentRoster (Concept C)', () => {
  it('keeps all 8 solid workers at their HQ desks when all Service Pods are idle', () => {
    const depts = makeDepartments();
    const plan = buildCampusDeploymentPlan(depts, CORE_ROSTER);

    assertEightSolidInvariant(plan);
    expect(plan.hqWorkerIds.size).toBe(8);

    const hqEntries = plan.entriesByDeptId.get('dept:fleet-command') ?? [];
    expect(hqEntries).toHaveLength(8);
    expect(hqEntries.every((e) => !e.isHoloRelay && e.deploymentMode === 'hq')).toBe(true);
    expect(hqEntries.map((e) => e.worker.seatAnchorId)).toEqual(
      CORE_ROSTER.map((w) => w.seatAnchorId),
    );

    expect(plan.entriesByDeptId.get('dept:finledger-pay')).toEqual([]);
    expect(plan.entriesByDeptId.get('dept:minibank-mobile')).toEqual([]);
    expect(plan.podSummaryByDeptId.get('dept:finledger-pay')?.hasActiveConduit).toBe(false);
    expect(plan.podSummaryByDeptId.get('dept:finledger-pay')?.conduitTone).toBe('idle');
    expect(plan.podSummaryByDeptId.get('dept:fleet-command')?.hasActiveConduit).toBe(false);

    const hqVisible = resolveVisibleDepartmentWorkers(CORE_ROSTER, depts, 'dept:fleet-command');
    expect(hqVisible).toHaveLength(8);
    expect(resolveVisibleDepartmentWorkers(CORE_ROSTER, depts, 'fleet-command')).toHaveLength(8);
    expect(resolveVisibleDepartmentWorkers(CORE_ROSTER, depts, 'dept:finledger-pay')).toEqual([]);
  });

  it('uses dept.status active/negotiating fallback for Red, Blue, and Recon when no live field events exist', () => {
    const depts = makeDepartments({ fin: 'negotiating' });
    const plan = buildCampusDeploymentPlan(depts, CORE_ROSTER);

    assertEightSolidInvariant(plan);
    const finEntries = plan.entriesByDeptId.get('dept:finledger-pay') ?? [];
    expect(finEntries.map((e) => e.baseWorkerId)).toEqual(['w-recon', 'w-red', 'w-blue']);
    expect(finEntries.every((e) => e.worker.status === 'working')).toBe(true);
    expect(plan.hqWorkerIds.size).toBe(5);

    const podSummary = plan.podSummaryByDeptId.get('dept:finledger-pay');
    expect(podSummary?.hasActiveConduit).toBe(true);
    expect(podSummary?.conduitTone).toBe('amber');
  });
});
