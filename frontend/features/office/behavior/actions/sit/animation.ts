import type { CharacterRigParts } from '../../types';

export function applySitPose(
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

  pelvisGroup.position.y = 0.34;
  pelvisGroup.rotation.x = 0.02;
  headGroup.rotation.x = 0;
  headGroup.rotation.y = Math.sin(t * 1.4) * 0.06 * motion;

  leftLegPivot.position.set(-0.11, 0.34, 0.14);
  rightLegPivot.position.set(0.11, 0.34, 0.14);
  leftLegPivot.rotation.x = -Math.PI / 2.25;
  rightLegPivot.rotation.x = -Math.PI / 2.25;

  leftArmPivot.rotation.x = -0.55;
  rightArmPivot.rotation.x = -0.55;
  leftArmPivot.rotation.z = 0;
  rightArmPivot.rotation.z = 0;
}
