import type { OfficeWorker } from '../../model/types';
import type { FleetDepartment } from '@/shared/api/fleetCoordinationApi';
import { buildCampusDeploymentPlan } from '../departmentRoster';
import { expect } from 'vitest';

export function makeWorker(
  workerId: string,
  role: string,
  deskIdx: number,
  status: OfficeWorker['status'] = 'idle',
): OfficeWorker {
  const pod = deskIdx < 5 ? 'a' : 'b';
  const slot = String((deskIdx % 5) + 1).padStart(2, '0');
  return {
    workerId,
    displayName: `${role} Agent`,
    role,
    modelLabel: 'claude-sonnet',
    department: 'Security Operations',
    characterId: `office-char-0${deskIdx + 1}`,
    deskAnchorId: `desk-${pod}-${slot}`,
    seatAnchorId: `seat-${pod}-${slot}`,
    status,
    initials: role.slice(0, 2).toUpperCase(),
    activityLabel: 'Ready at workstation',
    lastUpdatedAt: '2026-11-28T00:00:00.000Z',
    recentEvents: [],
  };
}

export const CORE_ROSTER: readonly OfficeWorker[] = [
  makeWorker('w-intel', 'threat-intel-digest', 0),
  makeWorker('w-triage', 'anomaly-triage', 1),
  makeWorker('w-recon', 'surface-mapper', 2),
  makeWorker('w-arbiter', 'Arbiter', 3),
  makeWorker('w-gate', 'gatekeeper-reviewer', 4),
  makeWorker('w-red', 'Red Team', 5),
  makeWorker('w-blue', 'Blue Team', 6),
  makeWorker('w-contain', 'containment-reviewer', 7),
];

export function makeDepartments(
  overrides?: Partial<Record<'hq' | 'fin' | 'mini' | 'doc', FleetDepartment['status']>>,
): FleetDepartment[] {
  return [
    {
      id: 'dept:fleet-command',
      name: 'AntFlow Security HQ',
      kind: 'fleet_command',
      status: overrides?.hq ?? 'idle',
      workers: CORE_ROSTER.map((w) => ({ role: w.role, effort: 'medium' as const })),
    },
    {
      id: 'dept:finledger-pay',
      name: 'finledger-pay',
      kind: 'repo_department',
      targetId: 't-finledger',
      status: overrides?.fin ?? 'idle',
      workers: [],
    },
    {
      id: 'dept:minibank-mobile',
      name: 'minibank-mobile',
      kind: 'repo_department',
      targetId: 't-minibank',
      status: overrides?.mini ?? 'idle',
      workers: [],
    },
    {
      id: 'dept:docflow-vault',
      name: 'docflow-vault-py',
      kind: 'repo_department',
      targetId: 't-docflow',
      status: overrides?.doc ?? 'idle',
      workers: [],
    },
  ];
}

export function assertEightSolidInvariant(
  plan: ReturnType<typeof buildCampusDeploymentPlan>,
  expectedTotal = CORE_ROSTER.length,
) {
  const solidEntries = plan.allEntries.filter((e) => !e.isHoloRelay);
  expect(solidEntries).toHaveLength(expectedTotal);
  const uniqueIds = new Set(solidEntries.map((e) => e.baseWorkerId));
  expect(uniqueIds.size).toBe(expectedTotal);
}
