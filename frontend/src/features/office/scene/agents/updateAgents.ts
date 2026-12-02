import {
  advanceAgentMovement,
  mapStatusToBehavior,
  stepIdleWandering,
  type BehaviorDirective,
} from '../../behavior';
import type { OfficeRoomKind, WalkableGrid } from '../../simulation/floorPlan';
import type { OccupancyManager } from '../../simulation/pathfinding';
import type { AgentRuntime } from './types';

export function updateAgents(
  delta: number,
  opts: { steppedRetro: boolean; reducedMotion: boolean; allowWandering: boolean },
  positionsScratch: Array<{ id: string; x: number; z: number }>,
  agents: ReadonlyMap<string, AgentRuntime>,
  roomKind: OfficeRoomKind,
  grid: WalkableGrid,
  occupancy: OccupancyManager,
  supportsWandering: boolean,
  routeAgentToDirective: (agent: AgentRuntime, directive: BehaviorDirective) => void,
): void {
  const clampedDelta = Math.min(0.1, delta);

  positionsScratch.length = 0;
  for (const a of agents.values()) {
    positionsScratch.push({ id: a.workerId, x: a.pos.x, z: a.pos.z });
  }

  for (const agent of agents.values()) {
    const nextPose = advanceAgentMovement(
      agent,
      clampedDelta,
      positionsScratch,
      roomKind === 'campus' ? grid : undefined,
    );
    agent.visual.playAction(nextPose.action, { speed: nextPose.speed });

    if (opts.allowWandering && !opts.reducedMotion && supportsWandering) {
      stepIdleWandering(agent, clampedDelta, {
        grid: grid,
        occupancy: occupancy,
        roomKind: roomKind,
        onRouteHome: () => {
          const homeDirective = mapStatusToBehavior(
            {
              workerId: agent.workerId,
              status: 'idle',
              seatAnchorId: agent.seatAnchorId,
            },
            true,
            roomKind,
          );
          routeAgentToDirective(agent, homeDirective);
        },
      });
    }

    agent.visual.setTransform(
      agent.pos.x,
      agent.pos.y ?? 0,
      agent.pos.z,
      agent.rotationY,
    );
    agent.visual.update(clampedDelta, {
      steppedRetro: opts.steppedRetro,
      reducedMotion: opts.reducedMotion,
    });
  }
}
