import { describe, expect, it } from 'vitest';
import type { FleetDepartment } from '@/shared/api/fleetCoordinationApi';
import { mapStatusToBehavior } from '../behavior/statusBehavior';
import {
  OFFICE_STATUS_META,
  OFFICE_TOKENS,
  ROLE_ACCENT_COLOR,
  ZONE_LABELS,
} from '../model/tokens';
import type { OfficeWorker } from '../model/types';
import {
  OFFICE_ANCHORS_BY_ID,
  SERVICE_POD_STATIONS,
  createWalkableGrid,
} from '../simulation/floorPlan';
import {
  buildCampusDeploymentPlan,
  buildWorkflowStagePlan,
  resolvePreferredScopedWorkerId,
  resolveSelectedDepartmentWorker,
  resolveStageRoomForTarget,
  resolveVisibleDepartmentWorkers,
  type ActivitiesByTargetMap,
} from './departmentRoster';
import { roleActivityKey } from './incidentActivity';

function makeWorker(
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

const CORE_ROSTER: readonly OfficeWorker[] = [
  makeWorker('w-intel', 'Threat Intel Analyst', 0),
  makeWorker('w-triage', 'Triage & Hunt Analyst', 1),
  makeWorker('w-recon', 'Recon & Threat Modeler', 2),
  makeWorker('w-arbiter', 'Arbiter', 3),
  makeWorker('w-gate', 'Security Gatekeeper', 4),
  makeWorker('w-red', 'Red Team Operator', 5),
  makeWorker('w-blue', 'Blue Team Engineer', 6),
  makeWorker('w-contain', 'Containment Officer', 7),
];

function makeDepartments(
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

function assertEightSolidInvariant(
  plan: ReturnType<typeof buildCampusDeploymentPlan>,
  expectedTotal = CORE_ROSTER.length,
) {
  const solidEntries = plan.allEntries.filter((e) => !e.isHoloRelay);
  expect(solidEntries).toHaveLength(expectedTotal);
  const uniqueIds = new Set(solidEntries.map((e) => e.baseWorkerId));
  expect(uniqueIds.size).toBe(expectedTotal);
}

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

  it('deploys active field specialists to Service Pods and removes them from Security HQ', () => {
    const depts = makeDepartments();
    const activitiesByTarget: ActivitiesByTargetMap = {
      't-finledger': {
        [roleActivityKey('Threat Intel Analyst')]: {
          status: 'working',
          label: 'Reading advisory',
          targetId: 't-finledger',
        },
        [roleActivityKey('Triage & Hunt Analyst')]: {
          status: 'meeting',
          label: 'Triaging affected target',
          targetId: 't-finledger',
        },
        [roleActivityKey('Arbiter')]: {
          status: 'working',
          label: 'Replaying exploit in sandbox',
          targetId: 't-finledger',
        },
        [roleActivityKey('Recon & Threat Modeler')]: {
          status: 'working',
          label: 'Mapping attack surface',
          targetId: 't-finledger',
        },
        [roleActivityKey('Red Team Operator')]: {
          status: 'working',
          label: 'Proving exploitability',
          targetId: 't-finledger',
        },
        [roleActivityKey('Blue Team Engineer')]: {
          status: 'collaborating',
          label: 'Hardening patch',
          targetId: 't-finledger',
        },
        [roleActivityKey('Containment Officer')]: {
          status: 'working',
          label: 'Arming gateway shield',
          targetId: 't-finledger',
        },
        // Security Gatekeeper stays in HQ when waiting for human approval
        [roleActivityKey('Security Gatekeeper')]: {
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
        [roleActivityKey('Security Gatekeeper')]: {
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

  it('enforces the 4-level Holo-Relay tie-breaker across concurrent active Service Pods', () => {
    // 1) Status priority: error > working
    const statusTieDepts = makeDepartments();
    const statusTiePlan = buildCampusDeploymentPlan(statusTieDepts, CORE_ROSTER, {
      't-finledger': {
        [roleActivityKey('Red Team Operator')]: {
          status: 'working',
          label: 'Proving exploit',
          targetId: 't-finledger',
          updatedAt: '2026-11-28T00:10:00.000Z',
        },
      },
      't-minibank': {
        [roleActivityKey('Red Team Operator')]: {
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
        [roleActivityKey('Red Team Operator')]: {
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
        [roleActivityKey('Red Team Operator')]: {
          status: 'working',
          label: 'Older run',
          targetId: 't-finledger',
          updatedAt: '2026-11-28T00:01:00.000Z',
        },
      },
      't-minibank': {
        [roleActivityKey('Red Team Operator')]: {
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
        [roleActivityKey('Red Team Operator')]: {
          status: 'working',
          label: 'Run M',
          targetId: 't-minibank',
          updatedAt: '2026-11-28T00:05:00.000Z',
        },
      },
      't-docflow': {
        [roleActivityKey('Red Team Operator')]: {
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

  it('computes scoped conduit tones and resolves visible/selected/scoped workers accurately', () => {
    const depts = makeDepartments();
    const activitiesByTarget: ActivitiesByTargetMap = {
      't-finledger': {
        [roleActivityKey('Red Team Operator')]: {
          status: 'collaborating',
          label: 'Testing bypasses (round 1)',
          targetId: 't-finledger',
          updatedAt: '2026-11-28T00:05:00.000Z',
        },
        [roleActivityKey('Blue Team Engineer')]: {
          status: 'collaborating',
          label: 'Patching (round 1)',
          targetId: 't-finledger',
          updatedAt: '2026-11-28T00:05:00.000Z',
        },
      },
      't-minibank': {
        [roleActivityKey('Red Team Operator')]: {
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

  it('registers Service Pod stations, service_pod walkable grid, pod collaboration routing, and Obsidian tokens', () => {
    expect(SERVICE_POD_STATIONS).toHaveLength(7);
    for (const station of SERVICE_POD_STATIONS) {
      expect(station.zoneId).toBe('service_pod');
      expect(OFFICE_ANCHORS_BY_ID.get(station.id)).toEqual(station);
    }

    const hqGrid = createWalkableGrid('hq');
    const podGrid = createWalkableGrid('service_pod');
    // HQ desk-b-5 / meeting-table areas differ from service_pod open stations
    const graphifyCell = podGrid.worldToGrid(0, -0.5);
    expect(podGrid.isWalkable(graphifyCell.col, graphifyCell.row)).toBe(true);
    expect(hqGrid.isWalkable(graphifyCell.col, graphifyCell.row)).toBe(false);

    // Every service pod station is walkable on podGrid while center holo pad is blocked
    for (const station of SERVICE_POD_STATIONS) {
      const cell = podGrid.worldToGrid(station.position.x, station.position.z);
      expect(podGrid.isWalkable(cell.col, cell.row)).toBe(true);
    }
    const centerPadCell = podGrid.worldToGrid(0, -2.3);
    expect(podGrid.isWalkable(centerPadCell.col, centerPadCell.row)).toBe(false);

    const redCollab = mapStatusToBehavior(
      { workerId: 'w-red', role: 'Red Team Operator', status: 'collaborating', seatAnchorId: 'pod-sandbox' },
      true,
    );
    expect(redCollab.targetZone).toBe('service_pod');
    expect(redCollab.preferredAnchorId).toBe('pod-duel-red');
    expect(redCollab.allowWandering).toBe(false);

    const blueCollab = mapStatusToBehavior(
      { workerId: 'w-blue', role: 'Blue Team Engineer', status: 'collaborating', seatAnchorId: 'pod-worktree' },
      true,
    );
    expect(blueCollab.targetZone).toBe('service_pod');
    expect(blueCollab.preferredAnchorId).toBe('pod-duel-blue');
    expect(blueCollab.allowWandering).toBe(false);

    const reconWork = mapStatusToBehavior(
      { workerId: 'w-recon', role: 'Recon & Threat Modeler', status: 'working', seatAnchorId: 'pod-graphify' },
      true,
    );
    expect(reconWork.targetZone).toBe('service_pod');
    expect(reconWork.preferredAnchorId).toBe('pod-graphify');
    expect(reconWork.allowWandering).toBe(false);

    expect(ZONE_LABELS.service_pod).toBe('Service Execution Pod');
    expect(Object.keys(ROLE_ACCENT_COLOR)).toHaveLength(8);
    const forbiddenCobalt = ['#0A101E', '#1D2B44', '#3B82F6', '#6366F1', '#EF4444'];
    const tokenDump = JSON.stringify({ OFFICE_TOKENS, OFFICE_STATUS_META }).toUpperCase();
    for (const hex of forbiddenCobalt) {
      expect(tokenDump).not.toContain(hex);
    }
  });

  it('builds 9-room WorkflowStagePlan with 8 solid workers and campus behavior directives', () => {
    const workers: OfficeWorker[] = [
      { ...CORE_ROSTER[0]!, status: 'idle' },
      { ...CORE_ROSTER[1]!, status: 'meeting', stageRoom: 'briefing_room', assignedTargetId: 'finledger-pay' },
      { ...CORE_ROSTER[2]!, status: 'working', stageRoom: 'knowledge_lab', assignedTargetId: 'finledger-pay' },
      { ...CORE_ROSTER[3]!, status: 'meeting', stageRoom: 'duel_arena', preferredAnchorId: 'arena-referee-arbiter', assignedTargetId: 'finledger-pay' },
      { ...CORE_ROSTER[4]!, status: 'waiting', stageRoom: 'approval_hub', preferredAnchorId: 'approval-sign-01', assignedTargetId: 'finledger-pay' },
      { ...CORE_ROSTER[5]!, status: 'collaborating', stageRoom: 'duel_arena', preferredAnchorId: 'arena-red-duelist', assignedTargetId: 'finledger-pay' },
      { ...CORE_ROSTER[6]!, status: 'collaborating', stageRoom: 'duel_arena', preferredAnchorId: 'arena-blue-duelist', assignedTargetId: 'finledger-pay' },
      { ...CORE_ROSTER[7]!, status: 'working', stageRoom: 'shield_post', assignedTargetId: 'finledger-pay' },
    ];

    const plan = buildWorkflowStagePlan(workers);
    expect(plan.workers).toHaveLength(8);
    expect(plan.workers.every((w) => !w.isHoloRelay)).toBe(true);
    expect(plan.summaryByRoomId.get('lounge')?.workerCount).toBe(1);
    expect(plan.summaryByRoomId.get('briefing_room')?.workerCount).toBe(1);
    expect(plan.summaryByRoomId.get('knowledge_lab')?.workerCount).toBe(1);
    expect(plan.summaryByRoomId.get('duel_arena')?.workerCount).toBe(3);
    expect(plan.summaryByRoomId.get('duel_arena')?.tone).toBe('rose');
    expect(plan.summaryByRoomId.get('approval_hub')?.tone).toBe('amber');
    expect(plan.summaryByRoomId.get('shield_post')?.active).toBe(true);
    expect(resolveStageRoomForTarget('finledger-pay', plan.workers)).toBe('approval_hub');

    const redArenaBehavior = mapStatusToBehavior(plan.workers[5]!, true, 'campus');
    expect(redArenaBehavior.targetZone).toBe('duel_arena');
    expect(redArenaBehavior.preferredAnchorId).toBe('arena-red-duelist');

    const idleLoungeBehavior = mapStatusToBehavior(plan.workers[0]!, true, 'campus');
    expect(idleLoungeBehavior.targetZone).toBe('lounge');
    expect(idleLoungeBehavior.allowWandering).toBe(true);
  });
});
