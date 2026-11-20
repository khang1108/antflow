import type { CharacterRigParts } from '../../types';

export function applyWalkPose(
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

  pelvisGroup.position.y =
    0.46 + Math.abs(Math.sin(t * 9)) * 0.045 * motion;
  pelvisGroup.rotation.x = 0.08 * motion;
  headGroup.rotation.y = Math.sin(t * 2) * 0.05 * motion;
  headGroup.rotation.x = 0;

  const swing = Math.sin(t * 9) * 0.62 * motion;
  leftLegPivot.position.set(-0.11, 0.44, 0);
  rightLegPivot.position.set(0.11, 0.44, 0);
  leftLegPivot.rotation.x = swing;
  rightLegPivot.rotation.x = -swing;
  leftArmPivot.rotation.x = -swing * 0.75;
  rightArmPivot.rotation.x = swing * 0.75;
  leftArmPivot.rotation.z = 0;
  rightArmPivot.rotation.z = 0;
}
