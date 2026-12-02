import * as THREE from 'three';

export type JointRig = {
  node: THREE.Object3D;
  baseX: number;
  baseY: number;
  curX: number;
  curY: number;
};

export type MascotJoints = { head?: JointRig; neck?: JointRig; spine02?: JointRig; spine01?: JointRig; };

export function updateMascotPose(pivot: THREE.Group, joints: MascotJoints, targetPointer: { x: number; y: number; }, elapsed: number) {
  // Subtle breathing idle motion
  const breatheX = Math.sin(elapsed * 1.6) * 0.015;

  // Natural human-like follow-through: head turns first, then neck, chest, waist, and body subtly shifts
  const yaw = THREE.MathUtils.clamp(targetPointer.x, -1, 1);
  const pitch = THREE.MathUtils.clamp(targetPointer.y, -1, 1);

  const updateJoint = (
    joint: JointRig | undefined,
    maxYaw: number,
    maxPitch: number,
    speed: number,
    extraX = 0,
  ) => {
    if (!joint) return;
    joint.curY = THREE.MathUtils.lerp(joint.curY, yaw * maxYaw, speed);
    joint.curX = THREE.MathUtils.lerp(joint.curX, pitch * maxPitch, speed);
    joint.node.rotation.y = joint.baseY + joint.curY;
    joint.node.rotation.x = joint.baseX + joint.curX + extraX;
  };

  const hasRig = Boolean(joints.head || joints.neck || joints.spine02);
  if (hasRig) {
    updateJoint(joints.head, 0.38, 0.22, 0.14, breatheX * 0.5);
    updateJoint(joints.neck, 0.22, 0.12, 0.095);
    updateJoint(joints.spine02, 0.18, 0.08, 0.055, breatheX);
    updateJoint(joints.spine01, 0.10, 0.04, 0.032);

    // Very subtle whole-body weight shift
    pivot.rotation.y = THREE.MathUtils.lerp(pivot.rotation.y, yaw * 0.08, 0.02);
    pivot.rotation.x = THREE.MathUtils.lerp(pivot.rotation.x, pitch * 0.03, 0.02);
  } else {
    const targetRotY = THREE.MathUtils.clamp(yaw * 0.55, -0.65, 0.65);
    const targetRotX = THREE.MathUtils.clamp(pitch * 0.28, -0.35, 0.35);
    pivot.rotation.y = THREE.MathUtils.lerp(pivot.rotation.y, targetRotY, 0.08);
    pivot.rotation.x = THREE.MathUtils.lerp(pivot.rotation.x, targetRotX, 0.08);
  }

}
