import { it, expect, describe } from 'vitest';
import { makeDepartments, CORE_ROSTER, assertEightSolidInvariant } from './testFixtures';
import { buildCampusDeploymentPlan } from '../departmentRoster';
import { roleActivityKey } from '../incidentActivity';

describe('departmentRoster (Concept C)', () => {
  it('enforces the 4-level Holo-Relay tie-breaker across concurrent active Service Pods', () => {
    // 1) Status priority: error > working
    const statusTieDepts = makeDepartments();
    const statusTiePlan = buildCampusDeploymentPlan(statusTieDepts, CORE_ROSTER, {
      't-finledger': {
        [roleActivityKey('Red Team')]: {
          status: 'working',
          label: 'Proving exploit',
          targetId: 't-finledger',
          updatedAt: '2026-11-28T00:10:00.000Z',
        },
      },
      't-minibank': {
        [roleActivityKey('Red Team')]: {
          status: 'error',
          label: 'Sandbox crashed',
          targetId: 't-minibank',
          updatedAt: '2026-11-28T00:05:00.000Z',
        },
      },
    });
    assertEightSolidInvariant(statusTiePlan);
    const miniRed = statusTiePlan.entriesByDeptId
      .get('dept:minibank-mobile')
      ?.find((e) => e.baseWorkerId === 'w-red');
    const finRed = statusTiePlan.entriesByDeptId
      .get('dept:finledger-pay')
      ?.find((e) => e.baseWorkerId === 'w-red');
    expect(miniRed?.isHoloRelay).toBe(false);
    expect(miniRed?.scopedId).toBe('dept:minibank-mobile::w-red');
    expect(finRed?.isHoloRelay).toBe(true);
    expect(finRed?.deploymentMode).toBe('holo_relay');
    expect(finRed?.scopedId).toBe('holo::dept:finledger-pay::w-red');
    expect(finRed?.worker.seatAnchorId).toBe('pod-sandbox');
    expect(statusTiePlan.podSummaryByDeptId.get('dept:minibank-mobile')?.conduitTone).toBe('rose');

    // 2) Live activitiesByTarget event beats synthetic dept.status at equal status priority
    const liveVsSyntheticDepts = makeDepartments({ fin: 'active' });
    const liveVsSyntheticPlan = buildCampusDeploymentPlan(liveVsSyntheticDepts, CORE_ROSTER, {
      't-minibank': {
        [roleActivityKey('Red Team')]: {
          status: 'working',
          label: 'Live exploit run',
          targetId: 't-minibank',
        },
      },
    });
    assertEightSolidInvariant(liveVsSyntheticPlan);
    expect(
      liveVsSyntheticPlan.entriesByDeptId
        .get('dept:minibank-mobile')
        ?.find((e) => e.baseWorkerId === 'w-red')?.isHoloRelay,
    ).toBe(false);
    expect(
      liveVsSyntheticPlan.entriesByDeptId
        .get('dept:finledger-pay')
        ?.find((e) => e.baseWorkerId === 'w-red')?.isHoloRelay,
    ).toBe(true);

    // 3) Latest update wins when status priority and live-ness match
    const recencyPlan = buildCampusDeploymentPlan(makeDepartments(), CORE_ROSTER, {
      't-finledger': {
        [roleActivityKey('Red Team')]: {
          status: 'working',
          label: 'Older run',
          targetId: 't-finledger',
          updatedAt: '2026-11-28T00:01:00.000Z',
        },
      },
      't-minibank': {
        [roleActivityKey('Red Team')]: {
          status: 'working',
          label: 'Newer run',
          targetId: 't-minibank',
          updatedAt: '2026-11-28T00:09:00.000Z',
        },
      },
    });
    assertEightSolidInvariant(recencyPlan);
    expect(
      recencyPlan.entriesByDeptId
        .get('dept:minibank-mobile')
        ?.find((e) => e.baseWorkerId === 'w-red')?.isHoloRelay,
    ).toBe(false);
    expect(
      recencyPlan.entriesByDeptId
        .get('dept:finledger-pay')
        ?.find((e) => e.baseWorkerId === 'w-red')?.isHoloRelay,
    ).toBe(true);

    // 4) Lexical dept.id breaks identical ties (dept:docflow-vault < dept:finledger-pay < dept:minibank-mobile)
    const lexicalPlan = buildCampusDeploymentPlan(makeDepartments(), CORE_ROSTER, {
      't-minibank': {
        [roleActivityKey('Red Team')]: {
          status: 'working',
          label: 'Run M',
          targetId: 't-minibank',
          updatedAt: '2026-11-28T00:05:00.000Z',
        },
      },
      't-docflow': {
        [roleActivityKey('Red Team')]: {
          status: 'working',
          label: 'Run D',
          targetId: 't-docflow',
          updatedAt: '2026-11-28T00:05:00.000Z',
        },
      },
    });
    assertEightSolidInvariant(lexicalPlan);
    expect(
      lexicalPlan.entriesByDeptId
        .get('dept:docflow-vault')
        ?.find((e) => e.baseWorkerId === 'w-red')?.isHoloRelay,
    ).toBe(false);
    expect(
      lexicalPlan.entriesByDeptId
        .get('dept:minibank-mobile')
        ?.find((e) => e.baseWorkerId === 'w-red')?.isHoloRelay,
    ).toBe(true);
  });
});
