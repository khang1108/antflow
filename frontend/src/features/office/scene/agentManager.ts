import * as THREE from 'three';
import {
  advanceAgentMovement,
  mapStatusToBehavior,
  MOVEMENT_CONFIG,
  stepIdleWandering,
  type BehaviorDirective,
  type MovableAgentState,
} from '../behavior';
import {
  CHARACTER_VISUAL_PRESETS,
  ROLE_ACCENT_COLOR,
} from '../model/tokens';
import type { OfficeWorker, ProjectedWorkerLabel } from '../model/types';
import {
  createWalkableGrid,
  OFFICE_ANCHORS_BY_ID,
  type OfficeRoomKind,
  type WalkableGrid,
} from '../simulation/floorPlan';
import { findGridPath, OccupancyManager } from '../simulation/pathfinding';
import {
  createCharacterAdapter,
  type CharacterVisualInstance,
} from './characterAdapter';

interface AgentRuntime extends MovableAgentState {
  displayName: string;
  visual: CharacterVisualInstance;
  badgeIcon?: 'work' | 'talk' | 'wait' | 'error' | 'done';
  lastDirectivePriority: number;
}

export class OfficeAgentManager {
  private readonly scene: THREE.Object3D;
  private readonly roomKind: OfficeRoomKind;
  private readonly grid: WalkableGrid;
  private readonly occupancy = new OccupancyManager();
  private readonly adapter: ReturnType<typeof createCharacterAdapter>;
  private readonly agents = new Map<string, AgentRuntime>();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerVec = new THREE.Vector2();
  private readonly labelWorldVec = new THREE.Vector3();
  private readonly tempWorldVec = new THREE.Vector3();

  private selectedWorkerId: string | null = null;
  private hoveredWorkerId: string | null = null;

  constructor(
    scene: THREE.Object3D,
    gradientMap: THREE.DataTexture,
    roomKind: OfficeRoomKind = 'hq',
  ) {
    this.scene = scene;
    this.roomKind = roomKind;
    this.grid = createWalkableGrid(roomKind);
    this.adapter = createCharacterAdapter(gradientMap);
  }

  syncWorkers(workers: readonly OfficeWorker[], allowWandering: boolean): void {
    const incomingIds = new Set(workers.map((w) => w.workerId));
    const canWander = allowWandering && this.roomKind === 'hq';

    // Remove agents no longer in roster
    for (const [id, agent] of this.agents) {
      if (!incomingIds.has(id)) {
        this.scene.remove(agent.visual.root);
        agent.visual.dispose();
        this.occupancy.release(id);
        this.agents.delete(id);
      }
    }

    for (let idx = 0; idx < workers.length; idx++) {
      const worker = workers[idx]!;
      const directive = mapStatusToBehavior(worker, canWander);
      const accentColor = ROLE_ACCENT_COLOR[worker.role] ?? '#38bdf8';
      const existing = this.agents.get(worker.workerId);

      if (!existing) {
        const preset =
          CHARACTER_VISUAL_PRESETS.find((p) => p.characterId === worker.characterId) ??
          CHARACTER_VISUAL_PRESETS[idx % CHARACTER_VISUAL_PRESETS.length]!;
        const visual = this.adapter.spawn(worker.workerId, preset);
        this.scene.add(visual.root);

        const initialAnchor = directive.preferredAnchorId
          ? this.occupancy.acquire(worker.workerId, [directive.preferredAnchorId]) ??
            this.occupancy.acquireByZone(
              worker.workerId,
              directive.targetZone,
              this.roomKind === 'hq',
            )
          : this.occupancy.acquireByZone(
              worker.workerId,
              directive.targetZone,
              this.roomKind === 'hq',
            );

        const fallbackAnchor = OFFICE_ANCHORS_BY_ID.get(worker.seatAnchorId);
        const startAnchor = initialAnchor ?? fallbackAnchor;
        const startX = startAnchor?.position.x ?? 0;
        const startZ = startAnchor?.position.z ?? 0;
        const startRot = startAnchor?.rotationY ?? 0;

        visual.setTransform(startX, 0, startZ, startRot);
        visual.playAction(directive.arrivalAction);
        visual.setStatusTint(worker.status);
        visual.setHologramMode(Boolean(worker.isHoloRelay), accentColor);
        visual.setSelected(worker.workerId === this.selectedWorkerId);
        visual.setHovered(worker.workerId === this.hoveredWorkerId);

        this.agents.set(worker.workerId, {
          workerId: worker.workerId,
          displayName: worker.displayName,
          status: worker.status,
          seatAnchorId: worker.seatAnchorId,
          visual,
          pos: { x: startX, z: startZ },
          rotationY: startRot,
          targetAnchorId: startAnchor?.id ?? worker.seatAnchorId,
          targetZone: directive.targetZone,
          targetRotationY: startRot,
          arrivalAction: directive.arrivalAction,
          badgeIcon: directive.badgeIcon,
          waypoints: [],
          lastDirectivePriority: directive.priority,
          wanderCooldownSec:
            MOVEMENT_CONFIG.initialWanderBaseSec +
            (idx % 5) * MOVEMENT_CONFIG.initialWanderStrideSec,
          isWandering: false,
        });
        continue;
      }

      // Update metadata & visual tint
      const seatChanged = existing.seatAnchorId !== worker.seatAnchorId;
      existing.displayName = worker.displayName;
      existing.seatAnchorId = worker.seatAnchorId;
      existing.visual.setStatusTint(worker.status);
      existing.visual.setHologramMode(Boolean(worker.isHoloRelay), accentColor);
      existing.badgeIcon = directive.badgeIcon;

      const statusChanged = existing.status !== worker.status;
      existing.status = worker.status;

      if (seatChanged) {
        this.occupancy.release(worker.workerId);
      }

      if (
        seatChanged ||
        statusChanged ||
        (!existing.isWandering && existing.targetZone !== directive.targetZone)
      ) {
        existing.isWandering = false;
        this.routeAgentToDirective(existing, directive);
      }
    }
  }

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

    agent.arrivalAction = directive.arrivalAction;
    agent.badgeIcon = directive.badgeIcon;
    agent.targetZone = directive.targetZone;
    agent.lastDirectivePriority = directive.priority;

    if (nextAnchor) {
      agent.targetAnchorId = nextAnchor.id;
      agent.targetRotationY = nextAnchor.rotationY;
    }
    return nextAnchor;
  }

  private routeAgentToDirective(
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

  update(
    delta: number,
    opts: { steppedRetro: boolean; reducedMotion: boolean; allowWandering: boolean },
  ): void {
    const clampedDelta = Math.min(0.1, delta);

    const allPositions = Array.from(this.agents.values()).map((a) => ({
      id: a.workerId,
      x: a.pos.x,
      z: a.pos.z,
    }));

    for (const agent of this.agents.values()) {
      const nextPose = advanceAgentMovement(agent, clampedDelta, allPositions);
      agent.visual.playAction(nextPose.action, { speed: nextPose.speed });

      if (opts.allowWandering && !opts.reducedMotion && this.roomKind === 'hq') {
        stepIdleWandering(agent, clampedDelta, {
          grid: this.grid,
          occupancy: this.occupancy,
          onRouteHome: () => {
            const homeDirective = mapStatusToBehavior(
              {
                workerId: agent.workerId,
                status: 'idle',
                seatAnchorId: agent.seatAnchorId,
              },
              true,
            );
            this.routeAgentToDirective(agent, homeDirective);
          },
        });
      }

      agent.visual.setTransform(agent.pos.x, 0, agent.pos.z, agent.rotationY);
      agent.visual.update(clampedDelta, {
        steppedRetro: opts.steppedRetro,
        reducedMotion: opts.reducedMotion,
      });
    }
  }

  setSelectedWorker(workerId: string | null): void {
    this.selectedWorkerId = workerId;
    for (const [id, agent] of this.agents) {
      agent.visual.setSelected(id === workerId);
    }
  }

  setHoveredWorker(workerId: string | null): void {
    this.hoveredWorkerId = workerId;
    for (const [id, agent] of this.agents) {
      agent.visual.setHovered(id === workerId);
    }
  }

  pickWorkerAtNdc(ndcX: number, ndcY: number, camera: THREE.Camera): string | null {
    this.pointerVec.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.pointerVec, camera);
    const pickTargets: THREE.Object3D[] = [];
    for (const agent of this.agents.values()) {
      pickTargets.push(...agent.visual.pickTargets);
    }
    const hits = this.raycaster.intersectObjects(pickTargets, false);
    const topHit = hits[0];
    if (!topHit) return null;
    const workerId = topHit.object.userData.workerId;
    return typeof workerId === 'string' ? workerId : null;
  }

  getWorkerWorldPosition(workerId: string): { x: number; z: number } | null {
    const agent = this.agents.get(workerId);
    if (!agent) return null;
    agent.visual.root.updateWorldMatrix(true, false);
    agent.visual.root.getWorldPosition(this.tempWorldVec);
    return { x: this.tempWorldVec.x, z: this.tempWorldVec.z };
  }

  projectLabels(
    camera: THREE.Camera,
    viewportWidth: number,
    viewportHeight: number,
  ): ProjectedWorkerLabel[] {
    const labels: ProjectedWorkerLabel[] = [];
    for (const agent of this.agents.values()) {
      agent.visual.getLabelWorldPosition(this.labelWorldVec);
      this.labelWorldVec.project(camera);
      const visible =
        this.labelWorldVec.z >= -1 &&
        this.labelWorldVec.z <= 1 &&
        this.labelWorldVec.x >= -1.05 &&
        this.labelWorldVec.x <= 1.05 &&
        this.labelWorldVec.y >= -1.05 &&
        this.labelWorldVec.y <= 1.05;

      const x = ((this.labelWorldVec.x + 1) / 2) * viewportWidth;
      const y = ((-this.labelWorldVec.y + 1) / 2) * viewportHeight;

      labels.push({
        workerId: agent.workerId,
        x,
        y,
        visible,
        status: agent.status,
        displayName: agent.displayName,
        badgeIcon: agent.badgeIcon,
      });
    }
    return labels;
  }

  dispose(): void {
    for (const agent of this.agents.values()) {
      this.scene.remove(agent.visual.root);
      agent.visual.dispose();
    }
    this.agents.clear();
    this.occupancy.clear();
  }
}
