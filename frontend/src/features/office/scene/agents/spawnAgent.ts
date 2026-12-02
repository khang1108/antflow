import * as THREE from 'three';
import { MOVEMENT_CONFIG, type BehaviorDirective } from '../../behavior';
import { CHARACTER_VISUAL_PRESETS } from '../../model/tokens';
import type { OfficeWorker } from '../../model/types';
import { CAMPUS_ANCHORS, CAMPUS_ANCHORS_BY_ID } from '../../simulation/campusLayout';
import { OFFICE_ANCHORS_BY_ID, type OfficeRoomKind } from '../../simulation/floorPlan';
import type { OccupancyManager } from '../../simulation/pathfinding';
import type { createCharacterAdapter } from '../characterAdapter';
import type { AgentRuntime } from './types';
import { resolveAnchorArrivalAction } from './arrivalAction';

export function spawnAgentRuntime(
  worker: OfficeWorker,
  idx: number,
  directive: BehaviorDirective,
  accentColor: string,
  roomKind: OfficeRoomKind,
  adapter: ReturnType<typeof createCharacterAdapter>,
  scene: THREE.Object3D,
  occupancy: OccupancyManager,
  getSelectedWorkerId: () => string | null,
  getHoveredWorkerId: () => string | null,
): AgentRuntime {
  const preset =
    CHARACTER_VISUAL_PRESETS.find((p) => p.characterId === worker.characterId) ??
    CHARACTER_VISUAL_PRESETS[idx % CHARACTER_VISUAL_PRESETS.length]!;
  const visual = adapter.spawn(worker.workerId, preset, {
    castShadows: roomKind !== 'campus',
  });
  scene.add(visual.root);

  const initialAnchor = directive.preferredAnchorId
    ? occupancy.acquire(worker.workerId, [directive.preferredAnchorId]) ??
      occupancy.acquireByZone(
        worker.workerId,
        directive.targetZone,
        roomKind === 'hq',
      )
    : occupancy.acquireByZone(
        worker.workerId,
        directive.targetZone,
        roomKind === 'hq',
      );

  const fallbackAnchor =
    (roomKind === 'campus'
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
  visual.setSelected(worker.workerId === getSelectedWorkerId());
  visual.setHovered(worker.workerId === getHoveredWorkerId());

  return {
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
  };
}
