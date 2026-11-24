import type { CharacterRigParts } from '../../types';

export function applyWorkPose(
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
  pelvisGroup.rotation.x = 0.14;
  headGroup.rotation.x = 0.14 + Math.sin(t * 5) * 0.03 * motion;
  headGroup.rotation.y = Math.sin(t * 1.4) * 0.06 * motion;

  leftLegPivot.position.set(-0.11, 0.34, 0.14);
  rightLegPivot.position.set(0.11, 0.34, 0.14);
  leftLegPivot.rotation.x = -Math.PI / 2.25;
  rightLegPivot.rotation.x = -Math.PI / 2.25;

  leftArmPivot.rotation.x = -1.05 + Math.sin(t * 15) * 0.16 * motion;
  rightArmPivot.rotation.x = -1.05 - Math.sin(t * 15) * 0.16 * motion;
  leftArmPivot.rotation.z = -0.14;
  rightArmPivot.rotation.z = 0.14;
}
