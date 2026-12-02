import type { CharacterRigParts } from '../../behavior';
import type { CharacterEffects } from './effects';
import * as THREE from 'three';
import {
  applyCharacterAnimationPose,
  applySelectionRingEffect,
  quantizeAnimationTime,
} from '../../behavior';
import type { LogicalAction, WorkerStatus } from '../../model/types';

export function updateCharacterAnimation(
  animElapsed: number,
  opts: { steppedRetro: boolean; reducedMotion: boolean; },
  mixer: THREE.AnimationMixer | null,
  glbModel: THREE.Object3D | null,
  delta: number,
  currentSpeed: number,
  rigParts: CharacterRigParts,
  currentAction: LogicalAction,
  isHologram: boolean,
  effects: CharacterEffects,
  isSelected: boolean,
  isHovered: boolean,
  currentStatus: WorkerStatus,
) {
  const effectiveTime = quantizeAnimationTime(animElapsed, opts.steppedRetro);

  if (mixer && glbModel) {
    if (!opts.reducedMotion) {
      mixer.update(delta * currentSpeed);
    }
  } else {
    applyCharacterAnimationPose(
      rigParts,
      currentAction,
      effectiveTime,
      opts.reducedMotion,
    );
  }

  if (isHologram) {
    if (opts.reducedMotion) {
      effects.bodyScaleGroup.position.y = 0.08;
      effects.holoOrbitMat.opacity = 0.56;
      effects.holoBaseMat.opacity = 0.68;
    } else {
      effects.bodyScaleGroup.position.y = 0.1 + Math.sin(animElapsed * 2.8) * 0.045;
      effects.holoOrbitHalo.rotation.z = animElapsed * 0.9;
      effects.holoOrbitMat.opacity = 0.44 + Math.sin(animElapsed * 3.6) * 0.18;
      effects.holoBaseMat.opacity = 0.54 + Math.sin(animElapsed * 3.2) * 0.18;
    }
  } else {
    effects.bodyScaleGroup.position.y = 0;
  }

  applySelectionRingEffect(effects.ringMesh, effects.ringMat, {
    isSelected,
    isHovered,
    status: currentStatus,
    elapsedSec: animElapsed,
  });
}
