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
import type { LogicalAction, OfficeWorker, ProjectedWorkerLabel } from '../model/types';
import { CAMPUS_ANCHORS, CAMPUS_ANCHORS_BY_ID } from '../simulation/campusLayout';
import {
  createWalkableGrid,
  OFFICE_ANCHORS,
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
  preferredAnchorId?: string;
  visual: CharacterVisualInstance;
  badgeIcon?: 'work' | 'talk' | 'wait' | 'error' | 'done';
  lastDirectivePriority: number;
}

function resolveAnchorArrivalAction(
  anchorId: string,
  interactionType: string,
  fallbackAction: LogicalAction,
): LogicalAction {
  if (fallbackAction !== 'idle') return fallbackAction;
  if (
    anchorId.includes('sofa') ||
    anchorId.includes('armchair') ||
    anchorId.includes('beanbag')
  ) {
    return 'sit';
  }
  if (anchorId.includes('arcade')) return 'work';
  if (interactionType === 'collab') return 'talk';
  if (interactionType === 'seat') return 'sit';
  return 'idle';
}

export class OfficeAgentManager {
  private readonly scene: THREE.Object3D;
  private readonly roomKind: OfficeRoomKind;
  private readonly grid: WalkableGrid;
  private readonly occupancy: OccupancyManager;
  private readonly adapter: ReturnType<typeof createCharacterAdapter>;
  private readonly agents = new Map<string, AgentRuntime>();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerVec = new THREE.Vector2();
  private readonly labelWorldVec = new THREE.Vector3();
  private readonly pickTargets: THREE.Object3D[] = [];
  private readonly positionsScratch: Array<{ id: string; x: number; z: number }> = [];
  private readonly labelsScratch: ProjectedWorkerLabel[] = [];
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
    this.occupancy = new OccupancyManager(
      roomKind === 'campus' ? CAMPUS_ANCHORS : OFFICE_ANCHORS,
    );
    this.adapter = createCharacterAdapter(gradientMap);
  }

  private supportsWandering(): boolean {
    return this.roomKind === 'hq' || this.roomKind === 'campus';
  }

  syncWorkers(workers: readonly OfficeWorker[], allowWandering: boolean): void {
    const incomingIds = new Set(workers.map((w) => w.workerId));
    const canWander = allowWandering && this.supportsWandering();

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
      const directive = mapStatusToBehavior(worker, canWander, this.roomKind);
      const accentColor = ROLE_ACCENT_COLOR[worker.role] ?? '#38bdf8';
      const existing = this.agents.get(worker.workerId);

      if (!existing) {
        const preset =
          CHARACTER_VISUAL_PRESETS.find((p) => p.characterId === worker.characterId) ??
          CHARACTER_VISUAL_PRESETS[idx % CHARACTER_VISUAL_PRESETS.length]!;
        const visual = this.adapter.spawn(worker.workerId, preset, {
          castShadows: this.roomKind !== 'campus',
        });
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

        const fallbackAnchor =
          (this.roomKind === 'campus'
            ? (CAMPUS_ANCHORS_BY_ID.get(worker.seatAnchorId) ??
              CAMPUS_ANCHORS.find((a) => a.zoneId === directive.targetZone && a.interactionType !== 'desk') ??
              CAMPUS_ANCHORS[0])
            : undefined) ?? OFFICE_ANCHORS_BY_ID.get(worker.seatAnchorId);
        const startAnchor = initialAnchor ?? fallbackAnchor;
        const startX = startAnchor?.position.x ?? 0;
        const startY = startAnchor?.position.y ?? 0;
        const startZ = startAnchor?.position.z ?? 0;
        const startRot = startAnchor?.rotationY ?? 0;
        const arrivalAction = startAnchor
          ? resolveAnchorArrivalAction(
              startAnchor.id,
              startAnchor.interactionType,
              directive.arrivalAction,
            )
          : directive.arrivalAction;

        visual.setTransform(startX, startY, startZ, startRot);
        visual.playAction(arrivalAction);
        visual.setStatusTint(worker.status);
        visual.setHologramMode(Boolean(worker.isHoloRelay), accentColor);
        visual.setSelected(worker.workerId === this.selectedWorkerId);
        visual.setHovered(worker.workerId === this.hoveredWorkerId);

        this.agents.set(worker.workerId, {
          workerId: worker.workerId,
          displayName: worker.displayName,
          status: worker.status,
          seatAnchorId: worker.seatAnchorId,
          preferredAnchorId: worker.preferredAnchorId,
          visual,
          pos: { x: startX, y: startY, z: startZ },
          rotationY: startRot,
          targetAnchorId: startAnchor?.id ?? worker.seatAnchorId,
          targetZone: directive.targetZone,
          targetRotationY: startRot,
          targetElevationY: startY,
          arrivalAction,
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

      const seatChanged = existing.seatAnchorId !== worker.seatAnchorId;
      const prefChanged = existing.preferredAnchorId !== worker.preferredAnchorId;
      existing.displayName = worker.displayName;
      existing.seatAnchorId = worker.seatAnchorId;
      existing.preferredAnchorId = worker.preferredAnchorId;
      existing.visual.setStatusTint(worker.status);
      existing.visual.setHologramMode(Boolean(worker.isHoloRelay), accentColor);
      existing.badgeIcon = directive.badgeIcon;

      const statusChanged = existing.status !== worker.status;
      existing.status = worker.status;

      if (seatChanged) {
        this.occupancy.release(worker.workerId);
      }

      const zoneChangedWhileIdleWandering =
        existing.isWandering &&
        existing.targetZone !== directive.targetZone;

      if (
        seatChanged ||
        prefChanged ||
        statusChanged ||
        zoneChangedWhileIdleWandering ||
        (!existing.isWandering && existing.targetZone !== directive.targetZone)
      ) {
        existing.isWandering = false;
        this.routeAgentToDirective(existing, directive);
      }
    }

    this.pickTargets.length = 0;
    for (const agent of this.agents.values()) {
      this.pickTargets.push(...agent.visual.pickTargets);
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

    this.positionsScratch.length = 0;
    for (const a of this.agents.values()) {
      this.positionsScratch.push({ id: a.workerId, x: a.pos.x, z: a.pos.z });
    }

    for (const agent of this.agents.values()) {
      const nextPose = advanceAgentMovement(
        agent,
        clampedDelta,
        this.positionsScratch,
        this.roomKind === 'campus' ? this.grid : undefined,
      );
      agent.visual.playAction(nextPose.action, { speed: nextPose.speed });

      if (opts.allowWandering && !opts.reducedMotion && this.supportsWandering()) {
        stepIdleWandering(agent, clampedDelta, {
          grid: this.grid,
          occupancy: this.occupancy,
          roomKind: this.roomKind,
          onRouteHome: () => {
            const homeDirective = mapStatusToBehavior(
              {
                workerId: agent.workerId,
                status: 'idle',
                seatAnchorId: agent.seatAnchorId,
              },
              true,
              this.roomKind,
            );
            this.routeAgentToDirective(agent, homeDirective);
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
    if (this.pickTargets.length === 0) return null;
    this.pointerVec.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.pointerVec, camera);
    const hits = this.raycaster.intersectObjects(this.pickTargets, false);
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
    this.labelsScratch.length = 0;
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

      this.labelsScratch.push({
        workerId: agent.workerId,
        x,
        y,
        visible,
        status: agent.status,
        displayName: agent.displayName,
        badgeIcon: agent.badgeIcon,
      });
    }
    return this.labelsScratch;
  }

  dispose(): void {
    for (const agent of this.agents.values()) {
      this.scene.remove(agent.visual.root);
      agent.visual.dispose();
    }
    this.agents.clear();
    this.pickTargets.length = 0;
    this.positionsScratch.length = 0;
    this.labelsScratch.length = 0;
    this.occupancy.clear();
  }
}
