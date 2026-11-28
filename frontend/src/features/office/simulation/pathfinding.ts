import {
  FLOOR_MAX_X,
  FLOOR_MAX_Z,
  FLOOR_MIN_X,
  FLOOR_MIN_Z,
  OFFICE_ANCHORS,
  OFFICE_ANCHORS_BY_ID,
  type WalkableGrid,
} from './floorPlan';
import type { WorldAnchor, ZoneId } from '../model/types';

function findNearestWalkable(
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

function hasLineOfSight(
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

const NEIGHBORS: readonly [number, number, number][] = [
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

export class OccupancyManager {
  private readonly anchors: readonly WorldAnchor[];
  private readonly anchorsById: ReadonlyMap<string, WorldAnchor>;
  private readonly anchorToWorker = new Map<string, string>();
  private readonly workerToAnchor = new Map<string, string>();

  constructor(anchors: readonly WorldAnchor[] = OFFICE_ANCHORS) {
    this.anchors = anchors;
    this.anchorsById = new Map(anchors.map((a) => [a.id, a]));
  }

  isOccupiedByOther(anchorId: string, workerId: string): boolean {
    const holder = this.anchorToWorker.get(anchorId);
    return holder !== undefined && holder !== workerId;
  }

  getOccupiedAnchor(workerId: string): WorldAnchor | null {
    const anchorId = this.workerToAnchor.get(workerId);
    if (!anchorId) return null;
    return this.anchorsById.get(anchorId) ?? OFFICE_ANCHORS_BY_ID.get(anchorId) ?? null;
  }

  release(workerId: string): void {
    const prevId = this.workerToAnchor.get(workerId);
    if (prevId) {
      this.anchorToWorker.delete(prevId);
      this.workerToAnchor.delete(workerId);
    }
  }

  acquire(workerId: string, preferredAnchorIds: readonly string[]): WorldAnchor | null {
    for (const anchorId of preferredAnchorIds) {
      const anchor = this.anchorsById.get(anchorId) ?? OFFICE_ANCHORS_BY_ID.get(anchorId);
      if (!anchor) continue;
      if (!this.isOccupiedByOther(anchor.id, workerId)) {
        this.release(workerId);
        this.anchorToWorker.set(anchor.id, workerId);
        this.workerToAnchor.set(workerId, anchor.id);
        return anchor;
      }
    }
    return null;
  }

  acquireByZone(
    workerId: string,
    zoneId: ZoneId,
    fallbackQueue = true,
  ): WorldAnchor | null {
    const zoneAnchorIds = this.anchors
      .filter((a) => a.zoneId === zoneId && a.interactionType !== 'desk')
      .map((a) => a.id);

    const acquired = this.acquire(workerId, zoneAnchorIds);
    if (acquired) return acquired;

    if (fallbackQueue) {
      const queueIds = this.anchors
        .filter((a) => a.interactionType === 'queue')
        .map((a) => a.id);
      return this.acquire(workerId, queueIds);
    }
    return null;
  }

  clear(): void {
    this.anchorToWorker.clear();
    this.workerToAnchor.clear();
  }
}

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
