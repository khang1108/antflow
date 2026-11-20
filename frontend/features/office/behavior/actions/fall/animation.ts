import type { CharacterRigParts } from '../../types';

export function applyFallPose(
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

  pelvisGroup.position.y = 0.48;
  pelvisGroup.rotation.x = -0.1;

  headGroup.rotation.x = -0.18;
  headGroup.rotation.y = Math.sin(t * 12) * 0.1 * motion;

  // Arms raised overhead during free-fall
  leftArmPivot.rotation.x = -2.65 + Math.sin(t * 18) * 0.22 * motion;
  rightArmPivot.rotation.x = -2.65 - Math.sin(t * 18) * 0.22 * motion;
  leftArmPivot.rotation.z = 0.36;
  rightArmPivot.rotation.z = -0.36;

  // Legs slightly splayed in air
  leftLegPivot.position.set(-0.11, 0.44, 0);
  rightLegPivot.position.set(0.11, 0.44, 0);
  leftLegPivot.rotation.x = -0.22 + Math.sin(t * 18) * 0.2 * motion;
  rightLegPivot.rotation.x = 0.28 - Math.sin(t * 18) * 0.2 * motion;
}
