import type { WalkableGrid } from '../floorPlan';

export function findNearestWalkable(
  grid: WalkableGrid,
  startCol: number,
  startRow: number,
): { col: number; row: number } {
  if (grid.isWalkable(startCol, startRow)) {
    return { col: startCol, row: startRow };
  }
  for (let radius = 1; radius <= 5; radius++) {
    for (let dr = -radius; dr <= radius; dr++) {
      for (let dc = -radius; dc <= radius; dc++) {
        if (Math.abs(dr) !== radius && Math.abs(dc) !== radius) continue;
        const c = startCol + dc;
        const r = startRow + dr;
        if (grid.isWalkable(c, r)) {
          return { col: c, row: r };
        }
      }
    }
  }
  return { col: startCol, row: startRow };
}

export function hasLineOfSight(
  grid: WalkableGrid,
  a: { x: number; z: number },
  b: { x: number; z: number },
): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const dist = Math.hypot(dx, dz);
  const steps = Math.max(2, Math.ceil(dist / (grid.cellSize * 0.45)));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const sample = grid.worldToGrid(a.x + dx * t, a.z + dz * t);
    if (!grid.isWalkable(sample.col, sample.row)) {
      return false;
    }
  }
  return true;
}
