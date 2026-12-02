import type { WalkableGrid } from '../floorPlan';
import { findNearestWalkable, hasLineOfSight } from './gridVisibility';

export const NEIGHBORS: readonly [number, number, number][] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

export function findGridPath(
  grid: WalkableGrid,
  start: { x: number; z: number },
  goal: { x: number; z: number },
): Array<{ x: number; z: number }> {
  const dxDirect = goal.x - start.x;
  const dzDirect = goal.z - start.z;
  if (Math.hypot(dxDirect, dzDirect) < 0.2) {
    return [];
  }

  const rawStart = grid.worldToGrid(start.x, start.z);
  const rawGoal = grid.worldToGrid(goal.x, goal.z);
  const s = findNearestWalkable(grid, rawStart.col, rawStart.row);
  const g = findNearestWalkable(grid, rawGoal.col, rawGoal.row);

  if (s.col === g.col && s.row === g.row) {
    return [{ x: goal.x, z: goal.z }];
  }

  const total = grid.cols * grid.rows;
  const startIdx = s.row * grid.cols + s.col;
  const goalIdx = g.row * grid.cols + g.col;

  const gScore = new Float32Array(total);
  gScore.fill(Infinity);
  const fScore = new Float32Array(total);
  fScore.fill(Infinity);
  const cameFrom = new Int32Array(total);
  cameFrom.fill(-1);
  const closed = new Uint8Array(total);
  const inOpen = new Uint8Array(total);

  const heuristic = (col: number, row: number) =>
    Math.hypot(g.col - col, g.row - row);

  gScore[startIdx] = 0;
  fScore[startIdx] = heuristic(s.col, s.row);
  const open: number[] = [startIdx];
  inOpen[startIdx] = 1;

  let found = false;

  while (open.length > 0) {
    let bestPos = 0;
    let current = open[0]!;
    let bestF = fScore[current]!;
    for (let i = 1; i < open.length; i++) {
      const candidate = open[i]!;
      const cf = fScore[candidate]!;
      if (cf < bestF) {
        bestF = cf;
        current = candidate;
        bestPos = i;
      }
    }

    if (current === goalIdx) {
      found = true;
      break;
    }

    open.splice(bestPos, 1);
    inOpen[current] = 0;
    closed[current] = 1;

    const cc = current % grid.cols;
    const cr = Math.floor(current / grid.cols);

    for (const [dc, dr, stepCost] of NEIGHBORS) {
      const nc = cc + dc;
      const nr = cr + dr;
      if (!grid.isWalkable(nc, nr)) continue;

      // Prevent squeezing diagonally between blocked orthogonal cells
      if (dc !== 0 && dr !== 0) {
        if (!grid.isWalkable(cc + dc, cr) || !grid.isWalkable(cc, cr + dr)) {
          continue;
        }
      }

      const nIdx = nr * grid.cols + nc;
      if (closed[nIdx]) continue;

      const tentativeG = gScore[current]! + stepCost;
      if (tentativeG < gScore[nIdx]!) {
        cameFrom[nIdx] = current;
        gScore[nIdx] = tentativeG;
        fScore[nIdx] = tentativeG + heuristic(nc, nr);
        if (!inOpen[nIdx]) {
          open.push(nIdx);
          inOpen[nIdx] = 1;
        }
      }
    }
  }

  if (!found) {
    return [];
  }

  const rawPoints: Array<{ x: number; z: number }> = [];
  let trace = goalIdx;
  while (trace !== -1 && trace !== startIdx) {
    const tc = trace % grid.cols;
    const tr = Math.floor(trace / grid.cols);
    rawPoints.push(grid.gridToWorld(tc, tr));
    trace = cameFrom[trace]!;
  }
  rawPoints.reverse();
  if (rawPoints.length > 0) {
    rawPoints[rawPoints.length - 1] = { x: goal.x, z: goal.z };
  } else {
    rawPoints.push({ x: goal.x, z: goal.z });
  }

  // Smooth waypoints with line-of-sight pruning
  const smoothed: Array<{ x: number; z: number }> = [];
  let anchor = { x: start.x, z: start.z };
  let idx = 0;
  while (idx < rawPoints.length) {
    let furthest = idx;
    for (let lookahead = rawPoints.length - 1; lookahead > idx; lookahead--) {
      if (hasLineOfSight(grid, anchor, rawPoints[lookahead]!)) {
        furthest = lookahead;
        break;
      }
    }
    const nextPt = rawPoints[furthest]!;
    smoothed.push(nextPt);
    anchor = nextPt;
    idx = furthest + 1;
  }

  return smoothed;
}
