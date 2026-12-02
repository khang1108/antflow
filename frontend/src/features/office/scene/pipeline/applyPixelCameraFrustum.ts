import type * as THREE from 'three';
import { BASE_FRUSTUM_HEIGHT } from './cameraConstants';

export function applyPixelCameraFrustum(
  camera: THREE.OrthographicCamera,
  viewportWidth: number,
  aspect: number,
  horizontalBiasRatio: number,
) {
  const halfH = BASE_FRUSTUM_HEIGHT / 2;
  const halfW = halfH * aspect;
  const biasOffset =
    viewportWidth >= 1024 && horizontalBiasRatio !== 0
      ? -halfW * horizontalBiasRatio
      : 0;

  camera.left = -halfW + biasOffset;
  camera.right = halfW + biasOffset;
  camera.top = halfH;
  camera.bottom = -halfH;
  camera.updateProjectionMatrix();
}
