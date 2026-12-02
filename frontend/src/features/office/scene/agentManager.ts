import { projectAgentLabels } from './agents/projectLabels';
import { spawnAgentRuntime } from './agents/spawnAgent';
import { AgentDirectiveRouter } from './agents/directiveRouter';
import { updateAgents } from './agents/updateAgents';
import * as THREE from 'three';
import { mapStatusToBehavior } from '../behavior';
import { ROLE_ACCENT_COLOR } from '../model/tokens';
import type { OfficeWorker, ProjectedWorkerLabel } from '../model/types';
import { CAMPUS_ANCHORS } from '../simulation/campusLayout';
import {
  createWalkableGrid,
  OFFICE_ANCHORS,
  type OfficeRoomKind,
  type WalkableGrid,
} from '../simulation/floorPlan';
import { OccupancyManager } from '../simulation/pathfinding';
import { createCharacterAdapter } from './characterAdapter';
import type { AgentRuntime } from './agents/types';

export class OfficeAgentManager {
  private readonly scene: THREE.Object3D;
  private readonly roomKind: OfficeRoomKind;
  private readonly grid: WalkableGrid;
  private readonly occupancy: OccupancyManager;
  private readonly router: AgentDirectiveRouter;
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
    this.router = new AgentDirectiveRouter(this.roomKind, this.grid, this.occupancy);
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
        const runtime = spawnAgentRuntime(
          worker, idx, directive, accentColor, this.roomKind, this.adapter,
          this.scene, this.occupancy,
          () => this.selectedWorkerId, () => this.hoveredWorkerId,
        );
        this.agents.set(worker.workerId, runtime);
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
        this.router.routeAgentToDirective(existing, directive);
      }
    }

    this.pickTargets.length = 0;
    for (const agent of this.agents.values()) {
      this.pickTargets.push(...agent.visual.pickTargets);
    }
  }

  update(
    delta: number,
    opts: { steppedRetro: boolean; reducedMotion: boolean; allowWandering: boolean },
  ): void {
    updateAgents(
      delta, opts, this.positionsScratch, this.agents, this.roomKind,
      this.grid, this.occupancy, this.supportsWandering(),
      (agent, directive) => this.router.routeAgentToDirective(agent, directive),
    );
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
    return projectAgentLabels(
      camera, viewportWidth, viewportHeight,
      this.labelsScratch, this.agents, this.labelWorldVec,
    );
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
