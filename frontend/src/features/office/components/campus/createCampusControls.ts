import { MapControls } from 'three/addons/controls/MapControls.js';
import type { CampusResources } from './createCampusResources';
import type { CampusCameraRefs } from './types';
import { MIN_ZOOM, MAX_ZOOM } from './constants';

export function createCampusControls(
  { camera, canvas, targetVec }: CampusResources,
  { controlsRef }: CampusCameraRefs,
) {
  const controls = new MapControls(camera, canvas);
  controls.target.copy(targetVec);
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
  controlsRef.current = controls;

  return controls;
}
