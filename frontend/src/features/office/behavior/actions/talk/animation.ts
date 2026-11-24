import type { CharacterRigParts } from '../../types';

export function applyTalkPose(
  rig: CharacterRigParts,
  t: number,
  reducedMotion: boolean,
): void {
  const motion = reducedMotion ? 0 : 1;
  const {
    pelvisGroup,
    headGroup,
    leftArmPivot,
    rightArmPivot,
    leftLegPivot,
    rightLegPivot,
  } = rig;

  pelvisGroup.position.y = 0.46 + Math.sin(t * 4) * 0.015 * motion;
  pelvisGroup.rotation.x = 0;
  headGroup.rotation.y = Math.sin(t * 3.2) * 0.18 * motion;
  headGroup.rotation.x = Math.sin(t * 6.4) * 0.06 * motion;

  leftLegPivot.position.set(-0.11, 0.44, 0);
  rightLegPivot.position.set(0.11, 0.44, 0);
  leftLegPivot.rotation.x = 0;
  rightLegPivot.rotation.x = 0;

  leftArmPivot.rotation.x = -0.45 + Math.sin(t * 6) * 0.25 * motion;
  rightArmPivot.rotation.x = -0.65 - Math.cos(t * 6) * 0.28 * motion;
  leftArmPivot.rotation.z = -0.15 * motion;
  rightArmPivot.rotation.z = 0.22 * motion;
}
