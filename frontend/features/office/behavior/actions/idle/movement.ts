import type { WalkableGrid } from '../../../simulation/floorPlan';
import {
  findGridPath,
  type OccupancyManager,
} from '../../../simulation/pathfinding';
import { MOVEMENT_CONFIG, type MovableAgentState } from '../../types';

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
    Math.random() * MOVEMENT_CONFIG.wanderJitterCooldownSec;

  const goingCoffee = agent.targetZone !== 'coffee_corner';
  agent.isWandering = goingCoffee;

  if (goingCoffee) {
    const coffeeAnchor = deps.occupancy.acquireByZone(
      agent.workerId,
      'coffee_corner',
      false,
    );
    if (coffeeAnchor) {
      agent.targetZone = 'coffee_corner';
      agent.targetAnchorId = coffeeAnchor.id;
      agent.targetRotationY = coffeeAnchor.rotationY;
      agent.arrivalAction = 'idle';
      agent.waypoints = findGridPath(deps.grid, agent.pos, {
        x: coffeeAnchor.position.x,
        z: coffeeAnchor.position.z,
      });
    }
  } else {
    deps.onRouteHome();
  }
}
