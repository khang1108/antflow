import type { LogicalAction, ZoneId } from '../../../model/types';
import type { WalkableGrid } from '../../../simulation/floorPlan';
import {
  findGridPath,
  type OccupancyManager,
} from '../../../simulation/pathfinding';
import { MOVEMENT_CONFIG, type MovableAgentState } from '../../types';

interface IdleDestination {
  zone: ZoneId;
  action: LogicalAction;
  weight: number;
}

const IDLE_DESTINATIONS: readonly IdleDestination[] = [
  { zone: 'coffee_corner', action: 'idle', weight: 0.4 },
  { zone: 'collab_hub', action: 'talk', weight: 0.35 },
  { zone: 'review_corner', action: 'idle', weight: 0.25 },
];

function pickIdleDestination(currentZone: ZoneId): IdleDestination {
  const candidates = IDLE_DESTINATIONS.filter((d) => d.zone !== currentZone);
  const totalWeight = candidates.reduce((acc, d) => acc + d.weight, 0);
  let r = Math.random() * totalWeight;
  for (const dest of candidates) {
    r -= dest.weight;
    if (r <= 0) return dest;
  }
  return candidates[candidates.length - 1] ?? IDLE_DESTINATIONS[0]!;
}

/**
 * Natural, low-frequency idle office routine when no incident or audit is active.
 * Instead of robotically alternating Desk <-> Coffee Corner, idle workers spend most of their
 * time at their desk (occasionally shifting between idle & sit), and occasionally take a break
 * at the coffee corner, chat in the collaboration hub, or check the review corner.
 */
export function stepIdleWandering(
  agent: MovableAgentState,
  delta: number,
  deps: {
    grid: WalkableGrid;
    occupancy: OccupancyManager;
    onRouteHome: () => void;
  },
): void {
  if (agent.status !== 'idle' || agent.waypoints.length > 0) return;

  agent.wanderCooldownSec -= delta;
  if (agent.wanderCooldownSec > 0) return;

  agent.wanderCooldownSec =
    MOVEMENT_CONFIG.wanderMinCooldownSec +
    Math.random() * (MOVEMENT_CONFIG.wanderJitterCooldownSec * 1.8);

  const atHomeZone =
    agent.targetZone === 'workstations_a' || agent.targetZone === 'workstations_b';

  if (!atHomeZone) {
    if (Math.random() < 0.8) {
      agent.isWandering = false;
      deps.onRouteHome();
      return;
    }
  } else if (Math.random() < 0.55) {
    agent.arrivalAction = agent.arrivalAction === 'idle' ? 'sit' : 'idle';
    return;
  }

  const dest = pickIdleDestination(agent.targetZone);
  const nextAnchor = deps.occupancy.acquireByZone(agent.workerId, dest.zone, false);
  if (!nextAnchor) {
    agent.isWandering = false;
    deps.onRouteHome();
    return;
  }

  agent.isWandering = true;
  agent.targetZone = dest.zone;
  agent.targetAnchorId = nextAnchor.id;
  agent.targetRotationY = nextAnchor.rotationY;
  agent.arrivalAction = dest.action;
  agent.waypoints = findGridPath(deps.grid, agent.pos, {
    x: nextAnchor.position.x,
    z: nextAnchor.position.z,
  });
}
