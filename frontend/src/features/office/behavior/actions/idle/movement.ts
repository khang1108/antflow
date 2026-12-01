import type { LogicalAction, ZoneId } from '../../../model/types';
import { CAMPUS_ANCHORS } from '../../../simulation/campusLayout';
import type { OfficeRoomKind, WalkableGrid } from '../../../simulation/floorPlan';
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

const HQ_IDLE_DESTINATIONS: readonly IdleDestination[] = [
  { zone: 'coffee_corner', action: 'idle', weight: 0.4 },
  { zone: 'collab_hub', action: 'talk', weight: 0.35 },
  { zone: 'review_corner', action: 'idle', weight: 0.25 },
];

function pickHqIdleDestination(currentZone: ZoneId): IdleDestination {
  const candidates = HQ_IDLE_DESTINATIONS.filter((d) => d.zone !== currentZone);
  const totalWeight = candidates.reduce((acc, d) => acc + d.weight, 0);
  let r = Math.random() * totalWeight;
  for (const dest of candidates) {
    r -= dest.weight;
    if (r <= 0) return dest;
  }
  return candidates[candidates.length - 1] ?? HQ_IDLE_DESTINATIONS[0]!;
}

function actionForLoungeAnchor(anchorId: string): LogicalAction {
  if (
    anchorId.includes('sofa') ||
    anchorId.includes('armchair') ||
    anchorId.includes('beanbag')
  ) {
    return 'sit';
  }
  if (anchorId.includes('arcade')) return 'work';
  if (anchorId.includes('pingpong')) return 'talk';
  return 'idle';
}

function stepCampusIdleWandering(
  agent: MovableAgentState,
  deps: {
    grid: WalkableGrid;
    occupancy: OccupancyManager;
  },
): void {
  // Occasionally stroll to Threat Radar Tower on standby watch, or rotate within Central Lounge
  const goPatrolRadar = agent.targetZone === 'lounge' && Math.random() < 0.14;
  const targetZone: ZoneId = goPatrolRadar ? 'radar_tower' : 'lounge';

  const candidates = CAMPUS_ANCHORS.filter(
    (a) =>
      a.zoneId === targetZone &&
      a.interactionType !== 'desk' &&
      a.id !== agent.targetAnchorId,
  );
  if (candidates.length === 0) return;

  // Shuffle deterministically-light by picking a random starting offset
  const startIdx = Math.floor(Math.random() * candidates.length);
  const rotated = [...candidates.slice(startIdx), ...candidates.slice(0, startIdx)];
  const nextAnchor = deps.occupancy.acquire(
    agent.workerId,
    rotated.map((c) => c.id),
  );
  if (!nextAnchor) return;

  agent.isWandering = true;
  agent.targetZone = targetZone;
  agent.targetAnchorId = nextAnchor.id;
  agent.targetRotationY = nextAnchor.rotationY;
  agent.targetElevationY = nextAnchor.position.y;
  agent.arrivalAction =
    targetZone === 'lounge' ? actionForLoungeAnchor(nextAnchor.id) : 'work';
  agent.waypoints = findGridPath(deps.grid, agent.pos, {
    x: nextAnchor.position.x,
    z: nextAnchor.position.z,
  });
}

export function stepIdleWandering(
  agent: MovableAgentState,
  delta: number,
  deps: {
    grid: WalkableGrid;
    occupancy: OccupancyManager;
    roomKind?: OfficeRoomKind;
    onRouteHome: () => void;
  },
): void {
  if (agent.status !== 'idle' || agent.waypoints.length > 0) return;

  agent.wanderCooldownSec -= delta;
  if (agent.wanderCooldownSec > 0) return;

  agent.wanderCooldownSec =
    MOVEMENT_CONFIG.wanderMinCooldownSec +
    Math.random() * (MOVEMENT_CONFIG.wanderJitterCooldownSec * 1.8);

  if (deps.roomKind === 'campus') {
    stepCampusIdleWandering(agent, deps);
    return;
  }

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

  const dest = pickHqIdleDestination(agent.targetZone);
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
