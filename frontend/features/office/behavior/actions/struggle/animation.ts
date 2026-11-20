import type { CharacterRigParts } from '../../types';

export function applyStrugglePose(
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

  // Held aloft by "collar": gentle pendulum sway + frantic flailing limbs
  pelvisGroup.position.y = 0.46 + Math.sin(t * 14) * 0.03 * motion;
  pelvisGroup.rotation.x = 0.08;
  pelvisGroup.rotation.z = Math.sin(t * 10) * 0.16 * motion;

  headGroup.rotation.y = Math.sin(t * 16) * 0.28 * motion;
  headGroup.rotation.z = -Math.sin(t * 10) * 0.12 * motion;

  // Arms flailing upward & outward
  leftArmPivot.rotation.x = -2.4 + Math.sin(t * 22) * 0.65 * motion;
  rightArmPivot.rotation.x = -2.4 - Math.sin(t * 22) * 0.65 * motion;
  leftArmPivot.rotation.z = 0.45 + Math.cos(t * 18) * 0.25 * motion;
  rightArmPivot.rotation.z = -0.45 - Math.cos(t * 18) * 0.25 * motion;

  // Legs kicking wildly in mid-air
  leftLegPivot.position.set(-0.11, 0.44, 0);
  rightLegPivot.position.set(0.11, 0.44, 0);
  leftLegPivot.rotation.x = Math.sin(t * 24) * 0.85 * motion;
  rightLegPivot.rotation.x = -Math.sin(t * 24) * 0.85 * motion;
}
