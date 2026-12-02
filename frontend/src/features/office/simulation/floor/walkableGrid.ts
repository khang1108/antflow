import {
  type OfficeRoomKind,
  type WalkableGrid,
  GRID_COLS,
  GRID_ROWS,
  FLOOR_MIN_X,
  GRID_CELL_SIZE,
  FLOOR_MIN_Z,
  FLOOR_MAX_X,
  FLOOR_MAX_Z,
} from './bounds';
import { createCampusWalkableGrid } from './campusWalkableGrid';
import { SERVICE_POD_OBSTACLES, OFFICE_OBSTACLES } from './obstacles';
import { OFFICE_ANCHORS } from './anchors';
import { STAGE_ROOM_ORDER } from '../../model/tokens';

export function createWalkableGrid(
  roomKind: OfficeRoomKind = 'hq',
  padding = 0.14,
): WalkableGrid {
  if (roomKind === 'campus') {
    return createCampusWalkableGrid(padding);
  }
  const blocked = new Uint8Array(GRID_COLS * GRID_ROWS);
  const obstacles = roomKind === 'service_pod' ? SERVICE_POD_OBSTACLES : OFFICE_OBSTACLES;

  const worldToGrid = (x: number, z: number) => {
    const col = Math.max(0, Math.min(GRID_COLS - 1, Math.floor((x - FLOOR_MIN_X) / GRID_CELL_SIZE)));
    const row = Math.max(0, Math.min(GRID_ROWS - 1, Math.floor((z - FLOOR_MIN_Z) / GRID_CELL_SIZE)));
    return { col, row };
  };

  const gridToWorld = (col: number, row: number) => ({
    x: FLOOR_MIN_X + (col + 0.5) * GRID_CELL_SIZE,
    z: FLOOR_MIN_Z + (row + 0.5) * GRID_CELL_SIZE,
  });

  for (let row = 0; row < GRID_ROWS; row++) {
    for (let col = 0; col < GRID_COLS; col++) {
      const { x, z } = gridToWorld(col, row);
      const hitsObstacle = obstacles.some(
        (obs) =>
          x >= obs.minX - padding &&
          x <= obs.maxX + padding &&
          z >= obs.minZ - padding &&
          z <= obs.maxZ + padding,
      );
      if (hitsObstacle) {
        blocked[row * GRID_COLS + col] = 1;
      }
    }
  }

  // Ensure every interactive walkable anchor cell for this room kind is explicitly open
  for (const anchor of OFFICE_ANCHORS) {
    if (anchor.interactionType === 'desk') continue;
    if ((STAGE_ROOM_ORDER as readonly string[]).includes(anchor.zoneId)) {
      continue;
    }
    if (roomKind === 'hq' && anchor.zoneId === 'service_pod') continue;
    if (roomKind === 'service_pod' && anchor.zoneId !== 'service_pod') continue;
    const { col, row } = worldToGrid(anchor.position.x, anchor.position.z);
    blocked[row * GRID_COLS + col] = 0;
  }

  const isWalkable = (col: number, row: number) => {
    if (col < 0 || col >= GRID_COLS || row < 0 || row >= GRID_ROWS) return false;
    return blocked[row * GRID_COLS + col] === 0;
  };

  return {
    cols: GRID_COLS,
    rows: GRID_ROWS,
    cellSize: GRID_CELL_SIZE,
    minX: FLOOR_MIN_X,
    maxX: FLOOR_MAX_X,
    minZ: FLOOR_MIN_Z,
    maxZ: FLOOR_MAX_Z,
    blocked,
    worldToGrid,
    gridToWorld,
    isWalkable,
  };
}
