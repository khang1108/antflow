import type { WalkableGrid } from './bounds';
import {
  CAMPUS_GRID_COLS,
  CAMPUS_GRID_ROWS,
  CAMPUS_MIN_X,
  CAMPUS_GRID_CELL_SIZE,
  CAMPUS_MIN_Z,
  CAMPUS_ROOMS,
  CAMPUS_BRIDGES,
  BRIDGE_WALK_HALF_WIDTH,
  CAMPUS_OBSTACLES,
  CAMPUS_ANCHORS,
  CAMPUS_MAX_X,
  CAMPUS_MAX_Z,
} from '../campusLayout';

export function createCampusWalkableGrid(padding = 0.14): WalkableGrid {
  const blocked = new Uint8Array(CAMPUS_GRID_COLS * CAMPUS_GRID_ROWS);
  blocked.fill(1);

  const worldToGrid = (x: number, z: number) => {
    const col = Math.max(
      0,
      Math.min(
        CAMPUS_GRID_COLS - 1,
        Math.floor((x - CAMPUS_MIN_X) / CAMPUS_GRID_CELL_SIZE),
      ),
    );
    const row = Math.max(
      0,
      Math.min(
        CAMPUS_GRID_ROWS - 1,
        Math.floor((z - CAMPUS_MIN_Z) / CAMPUS_GRID_CELL_SIZE),
      ),
    );
    return { col, row };
  };

  const gridToWorld = (col: number, row: number) => ({
    x: CAMPUS_MIN_X + (col + 0.5) * CAMPUS_GRID_CELL_SIZE,
    z: CAMPUS_MIN_Z + (row + 0.5) * CAMPUS_GRID_CELL_SIZE,
  });

  for (let row = 0; row < CAMPUS_GRID_ROWS; row++) {
    for (let col = 0; col < CAMPUS_GRID_COLS; col++) {
      const { x, z } = gridToWorld(col, row);

      let insideRoomOrBridge = false;
      for (const room of CAMPUS_ROOMS) {
        const hw = room.width / 2 - 0.55;
        const hd = room.depth / 2 - 0.55;
        if (
          x >= room.centerX - hw &&
          x <= room.centerX + hw &&
          z >= room.centerZ - hd &&
          z <= room.centerZ + hd
        ) {
          insideRoomOrBridge = true;
          break;
        }
      }

      if (!insideRoomOrBridge) {
        for (const bridge of CAMPUS_BRIDGES) {
          const minBx = Math.min(bridge.x1, bridge.x2);
          const maxBx = Math.max(bridge.x1, bridge.x2);
          const minBz = Math.min(bridge.z1, bridge.z2);
          const maxBz = Math.max(bridge.z1, bridge.z2);
          if (bridge.orientation === 'horizontal') {
            if (
              x >= minBx - 1.4 &&
              x <= maxBx + 1.4 &&
              z >= minBz - BRIDGE_WALK_HALF_WIDTH &&
              z <= maxBz + BRIDGE_WALK_HALF_WIDTH
            ) {
              insideRoomOrBridge = true;
              break;
            }
          } else if (
            x >= minBx - BRIDGE_WALK_HALF_WIDTH &&
            x <= maxBx + BRIDGE_WALK_HALF_WIDTH &&
            z >= minBz - 1.4 &&
            z <= maxBz + 1.4
          ) {
            insideRoomOrBridge = true;
            break;
          }
        }
      }

      if (!insideRoomOrBridge) continue;

      const hitsObstacle = CAMPUS_OBSTACLES.some(
        (obs) =>
          x >= obs.minX - padding &&
          x <= obs.maxX + padding &&
          z >= obs.minZ - padding &&
          z <= obs.maxZ + padding,
      );
      if (!hitsObstacle) {
        blocked[row * CAMPUS_GRID_COLS + col] = 0;
      }
    }
  }

  for (const anchor of CAMPUS_ANCHORS) {
    if (anchor.interactionType === 'desk') continue;
    const { col, row } = worldToGrid(anchor.position.x, anchor.position.z);
    blocked[row * CAMPUS_GRID_COLS + col] = 0;
  }

  const isWalkable = (col: number, row: number) => {
    if (col < 0 || col >= CAMPUS_GRID_COLS || row < 0 || row >= CAMPUS_GRID_ROWS) {
      return false;
    }
    return blocked[row * CAMPUS_GRID_COLS + col] === 0;
  };

  return {
    cols: CAMPUS_GRID_COLS,
    rows: CAMPUS_GRID_ROWS,
    cellSize: CAMPUS_GRID_CELL_SIZE,
    minX: CAMPUS_MIN_X,
    maxX: CAMPUS_MAX_X,
    minZ: CAMPUS_MIN_Z,
    maxZ: CAMPUS_MAX_Z,
    blocked,
    worldToGrid,
    gridToWorld,
    isWalkable,
  };
}
