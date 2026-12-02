import { it, expect, describe } from 'vitest';
import {
  CAMPUS_ROOMS,
  CAMPUS_BRIDGES,
  CAMPUS_ROOMS_BY_ID,
  CAMPUS_ANCHORS,
  CAMPUS_ANCHORS_BY_ID,
} from '../../simulation/campusLayout';
import { STAGE_ROOM_ORDER } from '../../model/tokens';
import { computeWorkflowCampusOverviewCamera, WORKFLOW_CAMPUS_OVERVIEW_CAMERA, computeStageRoomFocusTarget } from '../campusGrid';
import { createCampusWalkableGrid } from '../../simulation/floorPlan';
import { findGridPath } from '../../simulation/pathfinding';

describe('campusGrid', () => {
  it('defines 4 team rooms in a 2x2 quad, 4 walkable bridges, and valid A* paths across all rooms', () => {
    expect(CAMPUS_ROOMS).toHaveLength(4);
    expect(CAMPUS_BRIDGES).toHaveLength(4);
    for (const roomId of STAGE_ROOM_ORDER) {
      expect(CAMPUS_ROOMS_BY_ID.get(roomId)).toBeDefined();
    }

    expect(computeWorkflowCampusOverviewCamera()).toEqual(WORKFLOW_CAMPUS_OVERVIEW_CAMERA);
    const arbiterCam = computeStageRoomFocusTarget('arbiter');
    expect(arbiterCam.targetZ).toBeGreaterThan(8);
    expect(arbiterCam.zoom).toBeGreaterThan(1.5);

    const grid = createCampusWalkableGrid();
    for (const anchor of CAMPUS_ANCHORS) {
      if (anchor.interactionType === 'desk') continue;
      const cell = grid.worldToGrid(anchor.position.x, anchor.position.z);
      expect(grid.isWalkable(cell.col, cell.row)).toBe(true);
    }

    // Center courtyard void between rooms is strictly blocked
    const voidCell = grid.worldToGrid(0, 0);
    expect(grid.isWalkable(voidCell.col, voidCell.row)).toBe(false);

    const start = CAMPUS_ANCHORS_BY_ID.get('red-console-01')!.position;
    const roomCheckTargets: Record<string, string> = {
      red: 'red-console-02',
      blue: 'blue-seat-01',
      arbiter: 'arbiter-holo-01',
      intel: 'intel-console-01',
    };

    for (const roomId of STAGE_ROOM_ORDER) {
      const targetAnchor = CAMPUS_ANCHORS_BY_ID.get(roomCheckTargets[roomId]!)!;
      const path = findGridPath(grid, start, {
        x: targetAnchor.position.x,
        z: targetAnchor.position.z,
      });
      expect(path.length).toBeGreaterThan(0);
    }
  });
});
