import { describe, expect, it } from 'vitest';
import type { FleetDepartment } from '@/shared/api/fleetCoordinationApi';
import type { OfficeWorker } from '../model/types';
import {
  buildScopedWorkersForDepartment,
  resolvePreferredScopedWorkerId,
  resolveSelectedDepartmentWorker,
  resolveVisibleDepartmentWorkers,
} from './departmentRoster';

function makeWorker(
  workerId: string,
  role: string,
  status: OfficeWorker['status'] = 'idle',
): OfficeWorker {
  return {
    workerId,
    displayName: `${role} Agent`,
    role,
    modelLabel: 'claude-sonnet',
    department: 'General',
    characterId: 'chibi-01',
    deskAnchorId: 'desk-a-01',
    seatAnchorId: 'seat-a-01',
    status,
    initials: role.slice(0, 2).toUpperCase(),
    activityLabel: 'Ready at workstation',
    lastUpdatedAt: '2026-11-25T16:00:00.000Z',
    recentEvents: [],
  };
}

const CORE_ROSTER: readonly OfficeWorker[] = [
  makeWorker('w-intel', 'Threat Intel Analyst'),
  makeWorker('w-triage', 'Triage & Hunt Analyst'),
  makeWorker('w-recon', 'Recon & Threat Modeler'),
  makeWorker('w-arbiter', 'Arbiter'),
  makeWorker('w-gate', 'Security Gatekeeper'),
  makeWorker('w-red', 'Red Team Operator'),
  makeWorker('w-blue', 'Blue Team Engineer'),
  makeWorker('w-contain', 'Containment Officer'),
];

const DEPARTMENTS: readonly FleetDepartment[] = [
  {
    id: 'dept:fleet-command',
    name: 'Fleet Command',
    kind: 'fleet_command',
    status: 'idle',
    workers: [{ role: 'Arbiter', tier: 'strong' }],
  },
  {
    id: 'dept:finledger-pay',
    name: 'finledger-pay',
    kind: 'repo_department',
    targetId: 't-finledger',
    status: 'negotiating',
    workers: CORE_ROSTER.map((w) => ({ role: w.role, tier: 'strong' as const })),
  },
  {
    id: 'dept:minibank-mobile',
    name: 'minibank-mobile',
    kind: 'repo_department',
    targetId: 't-minibank',
    status: 'idle',
    workers: CORE_ROSTER.map((w) => ({ role: w.role, tier: 'fast' as const })),
  },
];

describe('departmentRoster', () => {
  it('scopes Fleet Command visibleDepartmentWorkers to 1 Arbiter and closes stale non-Arbiter inspector selection', () => {
    const visible = resolveVisibleDepartmentWorkers(
      CORE_ROSTER,
      DEPARTMENTS,
      'dept:fleet-command',
    );
    expect(visible).toHaveLength(1);
    expect(visible[0]?.role).toBe('Arbiter');
    expect(visible[0]?.deskAnchorId).toBe('collab-02');

    // Non-Arbiter selected before switching to Fleet Command must resolve to null
    const staleSelected = resolveSelectedDepartmentWorker({
      displayWorkers: CORE_ROSTER,
      visibleDepartmentWorkers: visible,
      departments: DEPARTMENTS,
      activeDepartmentId: 'dept:fleet-command',
      selectedWorkerId: 'w-red',
      selectedWorkerDeptId: 'dept:fleet-command',
    });
    expect(staleSelected).toBeNull();

    // Fallback when no Arbiter role exists in displayWorkers
    const withoutArbiter = CORE_ROSTER.filter((w) => w.role !== 'Arbiter');
    const fallbackVisible = resolveVisibleDepartmentWorkers(
      withoutArbiter,
      DEPARTMENTS,
      'dept:fleet-command',
    );
    expect(fallbackVisible).toHaveLength(1);
    expect(fallbackVisible[0]?.workerId).toBe('w-intel');
  });

  it('keeps 3D chibi status, roster status, and inspector activityLabel consistent for negotiating departments', () => {
    const finledgerDept = DEPARTMENTS[1]!;
    const scoped3d = buildScopedWorkersForDepartment(finledgerDept, CORE_ROSTER);
    const visibleRoster = resolveVisibleDepartmentWorkers(
      CORE_ROSTER,
      DEPARTMENTS,
      'dept:finledger-pay',
    );

    expect(scoped3d.map((e) => e.worker.status)).toEqual(
      visibleRoster.map((w) => w.status),
    );

    const redInspector = resolveSelectedDepartmentWorker({
      displayWorkers: CORE_ROSTER,
      visibleDepartmentWorkers: visibleRoster,
      departments: DEPARTMENTS,
      activeDepartmentId: 'dept:finledger-pay',
      selectedWorkerId: 'w-red',
      selectedWorkerDeptId: 'dept:finledger-pay',
    });
    expect(redInspector?.status).toBe('working');
    expect(redInspector?.activityLabel).toBe(
      'Department finledger-pay: negotiating dispatch',
    );

    const arbiterInspector = resolveSelectedDepartmentWorker({
      displayWorkers: CORE_ROSTER,
      visibleDepartmentWorkers: visibleRoster,
      departments: DEPARTMENTS,
      activeDepartmentId: 'dept:finledger-pay',
      selectedWorkerId: 'w-arbiter',
      selectedWorkerDeptId: 'dept:finledger-pay',
    });
    expect(arbiterInspector?.status).toBe('waiting');
    expect(arbiterInspector?.activityLabel).toBe(
      'Department finledger-pay: negotiating dispatch',
    );

    // Non-elevated role remains honestly idle on both 3D and Inspector
    const reconInspector = resolveSelectedDepartmentWorker({
      displayWorkers: CORE_ROSTER,
      visibleDepartmentWorkers: visibleRoster,
      departments: DEPARTMENTS,
      activeDepartmentId: 'dept:finledger-pay',
      selectedWorkerId: 'w-recon',
      selectedWorkerDeptId: 'dept:finledger-pay',
    });
    expect(reconInspector?.status).toBe('idle');
  });

  it('distinguishes clicked chibi department in All Departments overview (idle room vs negotiating room)', () => {
    const visibleAll = resolveVisibleDepartmentWorkers(
      CORE_ROSTER,
      DEPARTMENTS,
      'all',
    );

    const clickedNegotiating = resolveSelectedDepartmentWorker({
      displayWorkers: CORE_ROSTER,
      visibleDepartmentWorkers: visibleAll,
      departments: DEPARTMENTS,
      activeDepartmentId: 'all',
      selectedWorkerId: 'w-red',
      selectedWorkerDeptId: 'dept:finledger-pay',
    });
    expect(clickedNegotiating?.status).toBe('working');
    expect(clickedNegotiating?.department).toBe('finledger-pay');

    const clickedIdle = resolveSelectedDepartmentWorker({
      displayWorkers: CORE_ROSTER,
      visibleDepartmentWorkers: visibleAll,
      departments: DEPARTMENTS,
      activeDepartmentId: 'all',
      selectedWorkerId: 'w-red',
      selectedWorkerDeptId: 'dept:minibank-mobile',
    });
    expect(clickedIdle?.status).toBe('idle');
    expect(clickedIdle?.department).toBe('minibank-mobile');
  });

  it('resolves a single scopedId per worker instead of matching across every department', () => {
    const allEntries = DEPARTMENTS.flatMap((d) =>
      buildScopedWorkersForDepartment(d, CORE_ROSTER),
    );
    const metaByScopedId = new Map(allEntries.map((e) => [e.scopedId, e]));

    // In 'all' mode, prefers the active/negotiating repo department
    expect(
      resolvePreferredScopedWorkerId(
        'w-red',
        'all',
        DEPARTMENTS,
        metaByScopedId,
        allEntries,
      ),
    ).toBe('dept:finledger-pay::w-red');

    // In 'dept:minibank-mobile' mode, resolves strictly to minibank-mobile
    expect(
      resolvePreferredScopedWorkerId(
        'w-red',
        'dept:minibank-mobile',
        DEPARTMENTS,
        metaByScopedId,
        allEntries,
      ),
    ).toBe('dept:minibank-mobile::w-red');

    // In 'dept:fleet-command' mode, non-Arbiter does not exist -> null
    expect(
      resolvePreferredScopedWorkerId(
        'w-red',
        'dept:fleet-command',
        DEPARTMENTS,
        metaByScopedId,
        allEntries,
      ),
    ).toBeNull();
  });
});
