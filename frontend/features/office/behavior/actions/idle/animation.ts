import type { CharacterRigParts } from '../../types';

export function applyIdlePose(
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

  pelvisGroup.position.y = 0.46 + Math.sin(t * 2.5) * 0.014 * motion;
  pelvisGroup.rotation.x = 0;
  headGroup.rotation.x = 0;
  headGroup.rotation.y = Math.sin(t * 1.1) * 0.12 * motion;

  leftLegPivot.position.set(-0.11, 0.44, 0);
  rightLegPivot.position.set(0.11, 0.44, 0);
  leftLegPivot.rotation.x = 0;
  rightLegPivot.rotation.x = 0;

  leftArmPivot.rotation.x = Math.sin(t * 2) * 0.04 * motion;
  rightArmPivot.rotation.x = -Math.sin(t * 2) * 0.04 * motion;
  leftArmPivot.rotation.z = -0.05;
  rightArmPivot.rotation.z = 0.05;
}
