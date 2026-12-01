import { describe, expect, it } from 'vitest';
import { STAGE_ROOM_ORDER } from '../model/tokens';
import {
  CAMPUS_ANCHORS,
  CAMPUS_ANCHORS_BY_ID,
  CAMPUS_BRIDGES,
  CAMPUS_ROOMS,
  CAMPUS_ROOMS_BY_ID,
} from '../simulation/campusLayout';
import { createCampusWalkableGrid } from '../simulation/floorPlan';
import { findGridPath } from '../simulation/pathfinding';
import {
  computeCampusOverviewCamera,
  computeCampusPlacements,
  computeStageRoomFocusTarget,
  computeWorkflowCampusOverviewCamera,
  FIRST_ROW_Z,
  FLEET_COMMAND_POS,
  getDepartmentDisplayLabel,
  OVERVIEW_ZOOM_MAX,
  OVERVIEW_ZOOM_MIN,
  WORKFLOW_CAMPUS_OVERVIEW_CAMERA,
  X_STEP,
  Z_STEP,
  type CampusDepartment,
} from './campusGrid';

function makeFleetCommand(): CampusDepartment {
  return {
    id: 'dept:fleet-command',
    name: 'Fleet Command',
    kind: 'fleet_command',
    status: 'idle',
    workers: [{ role: 'Arbiter', effort: 'medium' }],
  };
}

function makeRepo(id: string, displayName?: string): CampusDepartment {
  return {
    id: `dept:${id}`,
    name: id,
    displayName,
    kind: 'repo_department',
    targetId: id,
    status: 'idle',
    workers: [{ role: 'Red Team Operator', effort: 'medium' }],
  };
}

describe('campusGrid', () => {
  it('places fleet_command at (0, -16) and centers 1-3 repo departments in the first row', () => {
    const oneRepo = computeCampusPlacements([makeFleetCommand(), makeRepo('repo-1')]);
    expect(oneRepo.map((p) => ({ id: p.dept.id, x: p.x, z: p.z }))).toEqual([
      { id: 'dept:fleet-command', x: FLEET_COMMAND_POS.x, z: FLEET_COMMAND_POS.z },
      { id: 'dept:repo-1', x: 0, z: FIRST_ROW_Z },
    ]);

    const twoRepos = computeCampusPlacements([
      makeFleetCommand(),
      makeRepo('repo-1'),
      makeRepo('repo-2'),
    ]);
    expect(twoRepos.map((p) => ({ id: p.dept.id, x: p.x, z: p.z }))).toEqual([
      { id: 'dept:fleet-command', x: 0, z: -16 },
      { id: 'dept:repo-1', x: -X_STEP / 2, z: FIRST_ROW_Z },
      { id: 'dept:repo-2', x: X_STEP / 2, z: FIRST_ROW_Z },
    ]);

    const threeRepos = computeCampusPlacements([
      makeFleetCommand(),
      makeRepo('repo-1'),
      makeRepo('repo-2'),
      makeRepo('repo-3'),
    ]);
    expect(threeRepos.map((p) => ({ id: p.dept.id, x: p.x, z: p.z }))).toEqual([
      { id: 'dept:fleet-command', x: 0, z: -16 },
      { id: 'dept:repo-1', x: -X_STEP, z: FIRST_ROW_Z },
      { id: 'dept:repo-2', x: 0, z: FIRST_ROW_Z },
      { id: 'dept:repo-3', x: X_STEP, z: FIRST_ROW_Z },
    ]);
  });

  it('wraps 4-9 repo departments cleanly into centered rows of up to 3 columns', () => {
    const fourRepos = computeCampusPlacements([
      makeFleetCommand(),
      makeRepo('r1'),
      makeRepo('r2'),
      makeRepo('r3'),
      makeRepo('r4'),
    ]);
    expect(fourRepos[4]).toMatchObject({ x: 0, z: FIRST_ROW_Z + Z_STEP });

    const fiveRepos = computeCampusPlacements([
      makeFleetCommand(),
      makeRepo('r1'),
      makeRepo('r2'),
      makeRepo('r3'),
      makeRepo('r4'),
      makeRepo('r5'),
    ]);
    expect(fiveRepos[4]).toMatchObject({ x: -17, z: FIRST_ROW_Z + Z_STEP });
    expect(fiveRepos[5]).toMatchObject({ x: 17, z: FIRST_ROW_Z + Z_STEP });

    const nineRepos = computeCampusPlacements([
      makeFleetCommand(),
      ...Array.from({ length: 9 }, (_, i) => makeRepo(`r${i + 1}`)),
    ]);
    expect(nineRepos).toHaveLength(10);
    expect(nineRepos[7]).toMatchObject({ x: -X_STEP, z: FIRST_ROW_Z + Z_STEP * 2 });
    expect(nineRepos[8]).toMatchObject({ x: 0, z: FIRST_ROW_Z + Z_STEP * 2 });
    expect(nineRepos[9]).toMatchObject({ x: X_STEP, z: FIRST_ROW_Z + Z_STEP * 2 });
  });

  it('computes adaptive overview camera centered on bounding box and clamped in [0.42, 0.70]', () => {
    expect(computeCampusOverviewCamera([])).toEqual({
      targetX: 0,
      targetZ: 0,
      zoom: 0.67,
    });

    const threeRoomCam = computeCampusOverviewCamera(
      computeCampusPlacements([
        makeFleetCommand(),
        makeRepo('r1'),
        makeRepo('r2'),
      ]),
    );
    expect(threeRoomCam.targetX).toBe(0);
    expect(threeRoomCam.targetZ).toBe(-1.5);
    expect(threeRoomCam.zoom).toBeCloseTo(0.67, 2);

    const twoRowCam = computeCampusOverviewCamera(
      computeCampusPlacements([
        makeFleetCommand(),
        makeRepo('r1'),
        makeRepo('r2'),
        makeRepo('r3'),
        makeRepo('r4'),
      ]),
    );
    expect(twoRowCam.targetX).toBe(0);
    expect(twoRowCam.targetZ).toBe(13.5);
    expect(twoRowCam.zoom).toBeLessThan(threeRoomCam.zoom);
    expect(twoRowCam.zoom).toBeGreaterThanOrEqual(OVERVIEW_ZOOM_MIN);
    expect(twoRowCam.zoom).toBeLessThanOrEqual(OVERVIEW_ZOOM_MAX);

    const threeRowCam = computeCampusOverviewCamera(
      computeCampusPlacements([
        makeFleetCommand(),
        ...Array.from({ length: 9 }, (_, i) => makeRepo(`r${i + 1}`)),
      ]),
    );
    expect(threeRowCam.targetZ).toBe(28.5);
    expect(threeRowCam.zoom).toBeLessThanOrEqual(twoRowCam.zoom);
    expect(threeRowCam.zoom).toBeGreaterThanOrEqual(OVERVIEW_ZOOM_MIN);
  });

  it('prefers trimmed displayName over internal name in getDepartmentDisplayLabel', () => {
    expect(
      getDepartmentDisplayLabel({ name: 'finledger-pay', displayName: 'FinLedger Pay' }),
    ).toBe('FinLedger Pay');
    expect(
      getDepartmentDisplayLabel({ name: 'finledger-pay', displayName: '   ' }),
    ).toBe('finledger-pay');
    expect(getDepartmentDisplayLabel({ name: 'finledger-pay' })).toBe('finledger-pay');
  });

  it('defines 9 fixed workflow stage rooms, 12 walkable bridges, and valid A* paths from Lounge to every stage', () => {
    expect(CAMPUS_ROOMS).toHaveLength(9);
    expect(CAMPUS_BRIDGES).toHaveLength(12);
    for (const roomId of STAGE_ROOM_ORDER) {
      expect(CAMPUS_ROOMS_BY_ID.get(roomId)).toBeDefined();
    }

    expect(computeWorkflowCampusOverviewCamera()).toEqual(WORKFLOW_CAMPUS_OVERVIEW_CAMERA);
    const arenaCam = computeStageRoomFocusTarget('duel_arena');
    expect(arenaCam.targetZ).toBeGreaterThan(20);
    expect(arenaCam.zoom).toBeGreaterThan(1.5);

    const grid = createCampusWalkableGrid();
    // Every walkable campus anchor must be walkable on the grid
    for (const anchor of CAMPUS_ANCHORS) {
      if (anchor.interactionType === 'desk') continue;
      const cell = grid.worldToGrid(anchor.position.x, anchor.position.z);
      expect(grid.isWalkable(cell.col, cell.row)).toBe(true);
    }

    // Referee podium anchors sit at elevation y = 0.28
    expect(CAMPUS_ANCHORS_BY_ID.get('arena-referee-arbiter')?.position.y).toBe(0.28);
    expect(CAMPUS_ANCHORS_BY_ID.get('arena-referee-gatekeeper')?.position.y).toBe(0.28);

    // Inter-island void between rooms is strictly blocked
    const voidCell = grid.worldToGrid(-14, -12);
    expect(grid.isWalkable(voidCell.col, voidCell.row)).toBe(false);

    // Every stage room is reachable by A* pathfinding from Central Lounge
    const loungeStart = CAMPUS_ANCHORS_BY_ID.get('lounge-sofa-01')!.position;
    const roomCheckTargets: Record<string, string> = {
      lounge: 'lounge-pingpong-01',
      radar_tower: 'radar-console-01',
      briefing_room: 'briefing-lead-01',
      knowledge_lab: 'knowledge-holo-01',
      shield_post: 'shield-gate-01',
      coding_bay: 'coding-seat-01',
      docker_station: 'docker-console-01',
      duel_arena: 'arena-referee-arbiter',
      approval_hub: 'approval-sign-01',
    };

    for (const roomId of STAGE_ROOM_ORDER) {
      const targetAnchor = CAMPUS_ANCHORS_BY_ID.get(roomCheckTargets[roomId]!)!;
      const path = findGridPath(grid, loungeStart, {
        x: targetAnchor.position.x,
        z: targetAnchor.position.z,
      });
      expect(path.length).toBeGreaterThan(0);
    }
  });
});
