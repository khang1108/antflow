import { it, expect, describe } from 'vitest';
import { SERVICE_POD_STATIONS, OFFICE_ANCHORS_BY_ID, createWalkableGrid } from '../../simulation/floorPlan';
import { mapStatusToBehavior } from '../../behavior/statusBehavior';
import {
  ZONE_LABELS,
  ROLE_ACCENT_COLOR,
  OFFICE_TOKENS,
  OFFICE_STATUS_META,
} from '../../model/tokens';
import type { OfficeWorker } from '../../model/types';
import { CORE_ROSTER } from './testFixtures';
import { buildWorkflowStagePlan, resolveStageRoomForTarget } from '../departmentRoster';

describe('departmentRoster (Concept C)', () => {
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
      { workerId: 'w-red', role: 'Red Team', status: 'collaborating', seatAnchorId: 'pod-sandbox' },
      true,
    );
    expect(redCollab.targetZone).toBe('service_pod');
    expect(redCollab.preferredAnchorId).toBe('pod-duel-red');
    expect(redCollab.allowWandering).toBe(false);

    const blueCollab = mapStatusToBehavior(
      { workerId: 'w-blue', role: 'Blue Team', status: 'collaborating', seatAnchorId: 'pod-worktree' },
      true,
    );
    expect(blueCollab.targetZone).toBe('service_pod');
    expect(blueCollab.preferredAnchorId).toBe('pod-duel-blue');
    expect(blueCollab.allowWandering).toBe(false);

    const reconWork = mapStatusToBehavior(
      { workerId: 'w-recon', role: 'surface-mapper', status: 'working', seatAnchorId: 'pod-graphify' },
      true,
    );
    expect(reconWork.targetZone).toBe('service_pod');
    expect(reconWork.preferredAnchorId).toBe('pod-graphify');
    expect(reconWork.allowWandering).toBe(false);

    expect(ZONE_LABELS.service_pod).toBe('Service Execution Pod');
    for (const team of ['red', 'blue', 'arbiter', 'intel']) expect(ROLE_ACCENT_COLOR[team]).toMatch(/^#[0-9a-f]{6}$/);
    const forbiddenCobalt = ['#0A101E', '#1D2B44', '#3B82F6', '#6366F1', '#EF4444'];
    const tokenDump = JSON.stringify({ OFFICE_TOKENS, OFFICE_STATUS_META }).toUpperCase();
    for (const hex of forbiddenCobalt) {
      expect(tokenDump).not.toContain(hex);
    }
  });

  it('builds the 4 team rooms from the agents on the floor and sends each to its own room', () => {
    const workers: OfficeWorker[] = [
      { ...CORE_ROSTER[0]!, status: 'working', stageRoom: 'intel', assignedTargetId: 'finledger-pay' },
      { ...CORE_ROSTER[1]!, status: 'working', stageRoom: 'red', assignedTargetId: 'finledger-pay' },
      { ...CORE_ROSTER[2]!, status: 'collaborating', stageRoom: 'red', preferredAnchorId: 'red-console-01', assignedTargetId: 'finledger-pay' },
      { ...CORE_ROSTER[3]!, status: 'waiting', stageRoom: 'arbiter', assignedTargetId: 'finledger-pay' },
      { ...CORE_ROSTER[4]!, status: 'idle', stageRoom: 'blue' },
    ];

    const plan = buildWorkflowStagePlan(workers);
    expect(plan.workers).toHaveLength(5);
    expect(plan.workers.every((w) => !w.isHoloRelay)).toBe(true);
    expect([...plan.summaryByRoomId.keys()].sort()).toEqual(['arbiter', 'blue', 'intel', 'red']);
    expect(plan.summaryByRoomId.get('red')?.workerCount).toBe(2);
    expect(plan.summaryByRoomId.get('red')?.tone).toBe('rose');
    expect(plan.summaryByRoomId.get('arbiter')?.tone).toBe('amber');
    expect(plan.summaryByRoomId.get('intel')?.active).toBe(true);
    expect(plan.summaryByRoomId.get('blue')?.active).toBe(false);
    // The waiting arbiter outranks the working red agents on the same target.
    expect(resolveStageRoomForTarget('finledger-pay', plan.workers)).toBe('arbiter');

    const redBehavior = mapStatusToBehavior(plan.workers[2]!, true, 'campus');
    expect(redBehavior.targetZone).toBe('red');
    expect(redBehavior.preferredAnchorId).toBe('red-console-01');
  });
});
