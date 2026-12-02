import * as THREE from 'three';
import type { MapControls } from 'three/addons/controls/MapControls.js';

export interface PixelFocusTween {
  targetPos: THREE.Vector3;
  targetZoom: number;
}

export function updatePixelCamera(
  focusTween: PixelFocusTween | null,
  camera: THREE.OrthographicCamera,
  controls: MapControls,
  delta: number,
): PixelFocusTween | null {
  if (focusTween) {
    const alpha = 1 - Math.exp(-delta * 5.2);
    const offset = camera.position.clone().sub(controls.target);
    controls.target.lerp(focusTween.targetPos, alpha);
    camera.position.copy(controls.target).add(offset);
    camera.zoom = THREE.MathUtils.lerp(
      camera.zoom,
      focusTween.targetZoom,
      alpha,
    );
    camera.updateProjectionMatrix();

    if (
      controls.target.distanceTo(focusTween.targetPos) < 0.03 &&
      Math.abs(camera.zoom - focusTween.targetZoom) < 0.015
    ) {
      controls.target.copy(focusTween.targetPos);
      camera.zoom = focusTween.targetZoom;
      camera.updateProjectionMatrix();
      focusTween = null;
    }
  }

  return focusTween;
}

export function clampPixelCameraTarget(
  camera: THREE.OrthographicCamera,
  controls: MapControls,
): void {
  // Clamp target within floor bounds while preserving camera offset
  const beforeX = controls.target.x;
  const beforeZ = controls.target.z;
  const clampedX = THREE.MathUtils.clamp(beforeX, -12, 12);
  const clampedZ = THREE.MathUtils.clamp(beforeZ, -8, 8);
  if (clampedX !== beforeX || clampedZ !== beforeZ || controls.target.y !== 0) {
    camera.position.x += clampedX - beforeX;
    camera.position.z += clampedZ - beforeZ;
    controls.target.set(clampedX, 0, clampedZ);
  }
}
