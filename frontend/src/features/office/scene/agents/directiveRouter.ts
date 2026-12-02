import { type BehaviorDirective } from '../../behavior';
import type { OfficeRoomKind, WalkableGrid } from '../../simulation/floorPlan';
import { findGridPath, type OccupancyManager } from '../../simulation/pathfinding';
import type { AgentRuntime } from './types';
import { resolveAnchorArrivalAction } from './arrivalAction';

export class AgentDirectiveRouter {
  constructor(
    private readonly roomKind: OfficeRoomKind,
    private readonly grid: WalkableGrid,
    private readonly occupancy: OccupancyManager,
  ) {}

  private acquireTargetAnchor(
    agent: AgentRuntime,
    directive: BehaviorDirective,
  ) {
    const nextAnchor = directive.preferredAnchorId
      ? this.occupancy.acquire(agent.workerId, [directive.preferredAnchorId]) ??
        this.occupancy.acquireByZone(
          agent.workerId,
          directive.targetZone,
          this.roomKind === 'hq',
        )
      : this.occupancy.acquireByZone(
          agent.workerId,
          directive.targetZone,
          this.roomKind === 'hq',
        );

    agent.arrivalAction = nextAnchor
      ? resolveAnchorArrivalAction(
          nextAnchor.id,
          nextAnchor.interactionType,
          directive.arrivalAction,
        )
      : directive.arrivalAction;
    agent.badgeIcon = directive.badgeIcon;
    agent.targetZone = directive.targetZone;
    agent.lastDirectivePriority = directive.priority;

    if (nextAnchor) {
      agent.targetAnchorId = nextAnchor.id;
      agent.targetRotationY = nextAnchor.rotationY;
      agent.targetElevationY = nextAnchor.position.y;
    }
    return nextAnchor;
  }

  routeAgentToDirective(
    agent: AgentRuntime,
    directive: BehaviorDirective,
  ): void {
    const nextAnchor = this.acquireTargetAnchor(agent, directive);
    if (!nextAnchor) return;

    const path = findGridPath(this.grid, agent.pos, {
      x: nextAnchor.position.x,
      z: nextAnchor.position.z,
    });
    agent.waypoints = path;
    if (path.length > 0) {
      agent.visual.playAction('walk', { speed: 1.05 });
    } else {
      agent.visual.playAction(agent.arrivalAction);
    }
  }
}
