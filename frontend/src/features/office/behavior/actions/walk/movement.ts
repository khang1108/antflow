import type { LogicalAction } from '../../../model/types';
import type { WalkableGrid } from '../../../simulation/floorPlan';
import {
  clampToFloorBounds,
  clampToGridBounds,
  computeSeparationForce,
} from '../../../simulation/pathfinding';
import { MOVEMENT_CONFIG, type MovableAgentState } from '../../types';

export function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export function advanceAgentMovement(
  agent: MovableAgentState,
  delta: number,
  allPositions: readonly { id: string; x: number; z: number }[],
  grid?: WalkableGrid,
): { action: LogicalAction; speed: number } {
  const desiredY =
    agent.waypoints.length === 0
      ? (agent.targetElevationY ?? 0)
      : agent.waypoints.length === 1 &&
          Math.hypot(agent.waypoints[0]!.x - agent.pos.x, agent.waypoints[0]!.z - agent.pos.z) < 1.8
        ? (agent.targetElevationY ?? 0)
        : 0;
  const currentY = agent.pos.y ?? 0;
  agent.pos.y =
    Math.abs(desiredY - currentY) < 0.004
      ? desiredY
      : currentY + (desiredY - currentY) * Math.min(1, delta * 8);

  if (agent.waypoints.length === 0) {
    agent.rotationY = lerpAngle(
      agent.rotationY,
      agent.targetRotationY,
      Math.min(1, delta * MOVEMENT_CONFIG.idleTurnLerpRate),
    );
    return { action: agent.arrivalAction, speed: 1 };
  }

  const nextWp = agent.waypoints[0]!;
  const dx = nextWp.x - agent.pos.x;
  const dz = nextWp.z - agent.pos.z;
  const dist = Math.hypot(dx, dz);

  if (dist <= MOVEMENT_CONFIG.arrivalThreshold) {
    agent.pos.x = nextWp.x;
    agent.pos.z = nextWp.z;
    agent.waypoints.shift();
    if (agent.waypoints.length === 0) {
      return { action: agent.arrivalAction, speed: 1 };
    }
    return { action: 'walk', speed: 1.05 };
  }

  const step = Math.min(dist, MOVEMENT_CONFIG.walkSpeed * delta);
  const dirX = dx / dist;
  const dirZ = dz / dist;

  const sep = computeSeparationForce(
    agent.workerId,
    agent.pos,
    allPositions,
    MOVEMENT_CONFIG.separationRadius,
  );
  const baseX = agent.pos.x + dirX * step;
  const baseZ = agent.pos.z + dirZ * step;
  const sepX = baseX + sep.x * MOVEMENT_CONFIG.separationWeight * delta;
  const sepZ = baseZ + sep.z * MOVEMENT_CONFIG.separationWeight * delta;

  let nextX = sepX;
  let nextZ = sepZ;
  if (grid) {
    const sepCell = grid.worldToGrid(sepX, sepZ);
    if (!grid.isWalkable(sepCell.col, sepCell.row)) {
      nextX = baseX;
      nextZ = baseZ;
    }
    const clamped = clampToGridBounds(grid, { x: nextX, z: nextZ });
    agent.pos.x = clamped.x;
    agent.pos.z = clamped.z;
  } else {
    const clamped = clampToFloorBounds({ x: nextX, z: nextZ });
    agent.pos.x = clamped.x;
    agent.pos.z = clamped.z;
  }

  const moveYaw = Math.atan2(dirX, dirZ);
  agent.rotationY = lerpAngle(
    agent.rotationY,
    moveYaw,
    Math.min(1, delta * MOVEMENT_CONFIG.walkTurnLerpRate),
  );
  return { action: 'walk', speed: 1.05 };
}
