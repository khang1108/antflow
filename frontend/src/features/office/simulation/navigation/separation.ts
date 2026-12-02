import {
  FLOOR_MIN_X,
  FLOOR_MAX_X,
  FLOOR_MIN_Z,
  FLOOR_MAX_Z,
  type WalkableGrid,
} from '../floorPlan';

export function computeSeparationForce(
  selfId: string,
  selfPos: { x: number; z: number },
  others: readonly { id: string; x: number; z: number }[],
  minDist = 0.72,
): { x: number; z: number } {
  let fx = 0;
  let fz = 0;

  for (const other of others) {
    if (other.id === selfId) continue;
    const dx = selfPos.x - other.x;
    const dz = selfPos.z - other.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.001 && dist < minDist) {
      const push = (minDist - dist) / minDist;
      fx += (dx / dist) * push;
      fz += (dz / dist) * push;
    } else if (dist <= 0.001) {
      fx += 0.35;
      fz += 0.2;
    }
  }

  return { x: fx, z: fz };
}

export function clampToFloorBounds(pos: { x: number; z: number }): { x: number; z: number } {
  return {
    x: Math.max(FLOOR_MIN_X + 0.85, Math.min(FLOOR_MAX_X - 0.85, pos.x)),
    z: Math.max(FLOOR_MIN_Z + 0.85, Math.min(FLOOR_MAX_Z - 0.85, pos.z)),
  };
}

export function clampToGridBounds(
  grid: WalkableGrid,
  pos: { x: number; z: number },
): { x: number; z: number } {
  return {
    x: Math.max(grid.minX + 0.75, Math.min(grid.maxX - 0.75, pos.x)),
    z: Math.max(grid.minZ + 0.75, Math.min(grid.maxZ - 0.75, pos.z)),
  };
}
