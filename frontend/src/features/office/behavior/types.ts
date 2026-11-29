import type * as THREE from 'three';
import type { LogicalAction, WorkerStatus, ZoneId } from '../model/types';

export const ANIMATION_CONFIG = {
  steppedFps: 10,
  defaultTransitionMs: 160,
} as const;

export const MOVEMENT_CONFIG = {
  walkSpeed: 2.65,
  arrivalThreshold: 0.14,
  separationRadius: 0.72,
  separationWeight: 0.45,
  walkTurnLerpRate: 11,
  idleTurnLerpRate: 8,
  wanderMinCooldownSec: 14,
  wanderJitterCooldownSec: 10,
  initialWanderBaseSec: 8,
  initialWanderStrideSec: 3,
} as const;

export interface CharacterRigParts {
  pelvisGroup: THREE.Group;
  headGroup: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
}

export interface MovableAgentState {
  workerId: string;
  status: WorkerStatus;
  seatAnchorId: string;
  pos: { x: number; y?: number; z: number };
  rotationY: number;
  targetAnchorId: string;
  targetZone: ZoneId;
  targetRotationY: number;
  targetElevationY?: number;
  arrivalAction: LogicalAction;
  waypoints: Array<{ x: number; z: number }>;
  wanderCooldownSec: number;
  isWandering: boolean;
}

export interface BehaviorDirective {
  targetZone: ZoneId;
  preferredAnchorId?: string;
  arrivalAction: LogicalAction;
  badgeIcon?: 'work' | 'talk' | 'wait' | 'error' | 'done';
  priority: number;
  allowWandering: boolean;
}

export interface OfficeActionDefinition {
  id: LogicalAction;
  clipKeywords: readonly string[];
  applyPose: (
    rig: CharacterRigParts,
    t: number,
    reducedMotion: boolean,
  ) => void;
}
