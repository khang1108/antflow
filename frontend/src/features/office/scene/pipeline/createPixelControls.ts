import type * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { OVERVIEW_TARGET, MIN_ZOOM, MAX_ZOOM } from './cameraConstants';

export function createPixelControls(
  camera: THREE.OrthographicCamera,
  canvas: HTMLCanvasElement,
  scrollPassthrough: boolean,
) {
  const controls = new MapControls(camera, canvas);
  controls.target.copy(OVERVIEW_TARGET);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.screenSpacePanning = false;
  controls.minZoom = MIN_ZOOM;
  controls.maxZoom = MAX_ZOOM;
  controls.zoomSpeed = 0.9;
  controls.minPolarAngle = Math.PI / 5.5;
  controls.maxPolarAngle = Math.PI / 2.6;
  controls.minAzimuthAngle = -Math.PI / 6;
  controls.maxAzimuthAngle = Math.PI / 2 + Math.PI / 6;

  if (scrollPassthrough) {
    // Allow vertical wheel & mobile swipe scrolling to pass through to the host page.
    controls.enableZoom = false;
    canvas.style.touchAction = 'pan-y';
  }

  return controls;
}
