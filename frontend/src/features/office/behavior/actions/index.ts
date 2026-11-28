import type * as THREE from 'three';
import type { LogicalAction } from '../../model/types';
import {
  ANIMATION_CONFIG,
  type CharacterRigParts,
  type OfficeActionDefinition,
} from '../types';
import { idleAction, stepIdleWandering } from './idle';
import { sitAction } from './sit';
import { talkAction } from './talk';
import { advanceAgentMovement, lerpAngle, walkAction } from './walk';
import { workAction } from './work';

export const ACTION_REGISTRY: Record<LogicalAction, OfficeActionDefinition> = {
  idle: idleAction,
  walk: walkAction,
  sit: sitAction,
  work: workAction,
  talk: talkAction,
};

export function quantizeAnimationTime(
  elapsedSec: number,
  steppedRetro: boolean,
): number {
  return steppedRetro
    ? Math.floor(elapsedSec * ANIMATION_CONFIG.steppedFps) /
        ANIMATION_CONFIG.steppedFps
    : elapsedSec;
}

export function findMatchingAnimationClip(
  clips: readonly THREE.AnimationClip[],
  action: LogicalAction,
): THREE.AnimationClip | null {
  for (const key of ACTION_REGISTRY[action].clipKeywords) {
    const match = clips.find((clip) => clip.name.toLowerCase().includes(key));
    if (match) return match;
  }
  return clips[0] ?? null;
}

export function applyCharacterAnimationPose(
  rig: CharacterRigParts,
  action: LogicalAction,
  t: number,
  reducedMotion: boolean,
): void {
  rig.pelvisGroup.rotation.set(0, 0, 0);
  rig.headGroup.rotation.set(0, 0, 0);
  rig.leftArmPivot.rotation.set(0, 0, 0);
  rig.rightArmPivot.rotation.set(0, 0, 0);
  rig.leftLegPivot.rotation.set(0, 0, 0);
  rig.rightLegPivot.rotation.set(0, 0, 0);

  ACTION_REGISTRY[action].applyPose(rig, t, reducedMotion);
}

export {
  advanceAgentMovement,
  idleAction,
  lerpAngle,
  sitAction,
  stepIdleWandering,
  talkAction,
  walkAction,
  workAction,
};
