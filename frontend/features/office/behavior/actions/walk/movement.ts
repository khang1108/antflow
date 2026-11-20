import type { LogicalAction } from '../../../model/types';
import {
  clampToFloorBounds,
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
): { action: LogicalAction; speed: number } {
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
  const moveX =
    dirX * step + sep.x * MOVEMENT_CONFIG.separationWeight * delta;
  const moveZ =
    dirZ * step + sep.z * MOVEMENT_CONFIG.separationWeight * delta;
  const clamped = clampToFloorBounds({
    x: agent.pos.x + moveX,
    z: agent.pos.z + moveZ,
  });
  agent.pos.x = clamped.x;
  agent.pos.z = clamped.z;

  const moveYaw = Math.atan2(dirX, dirZ);
  agent.rotationY = lerpAngle(
    agent.rotationY,
    moveYaw,
    Math.min(1, delta * MOVEMENT_CONFIG.walkTurnLerpRate),
  );
  return { action: 'walk', speed: 1.05 };
}
