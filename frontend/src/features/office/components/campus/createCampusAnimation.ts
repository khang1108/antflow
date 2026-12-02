import * as THREE from 'three';
import type { MapControls } from 'three/addons/controls/MapControls.js';
import type { RefObject } from 'react';
import { isUiMotionActive } from '@/shared/lib/uiMotionGate';
import { CAMPUS_MIN_X, CAMPUS_MAX_X, CAMPUS_MIN_Z, CAMPUS_MAX_Z } from '../../simulation/campusLayout';
import type { CampusCameraRefs, CampusRoomRefs } from './types';
import type { CampusResources } from './createCampusResources';
import type { CampusBloom } from './createCampusBloom';
import type { createCampusProjection } from './createCampusProjection';

export function createCampusAnimation(
  { camera, agentManager, campusScene, renderer, scene }: CampusResources,
  controls: MapControls, timer: THREE.Timer, bloom: CampusBloom,
  { focusTweenRef, reducedMotionRef }: CampusCameraRefs,
  { roomVisualStatusesRef }: CampusRoomRefs, bloomEnabledRef: RefObject<boolean>,
  isPointerDown: () => boolean, viewportSize: { viewW: number; viewH: number; },
  projectLabels: ReturnType<typeof createCampusProjection>,
) {
  const tweenOffsetVec = new THREE.Vector3();
  const animate = () => {
    if (document.hidden) return;
    timer.update();
    if (
      isUiMotionActive() &&
      !isPointerDown() &&
      focusTweenRef.current === null
    ) {
      return;
    }
    const { viewW, viewH } = viewportSize;
    const delta = timer.getDelta();
    const elapsedSec = timer.getElapsed();
    const isReduced = reducedMotionRef.current;

    const tween = focusTweenRef.current;
    if (tween) {
      const alpha = Math.min(1, delta * 7.0);
      tweenOffsetVec.copy(camera.position).sub(controls.target);
      controls.target.lerp(tween.targetPos, alpha);
      camera.position.copy(controls.target).add(tweenOffsetVec);
      camera.zoom = THREE.MathUtils.lerp(camera.zoom, tween.targetZoom, alpha);
      camera.updateProjectionMatrix();

      if (
        controls.target.distanceTo(tween.targetPos) < 0.04 &&
        Math.abs(camera.zoom - tween.targetZoom) < 0.015
      ) {
        controls.target.copy(tween.targetPos);
        camera.position.copy(tween.targetPos).add(tweenOffsetVec);
        camera.zoom = tween.targetZoom;
        camera.updateProjectionMatrix();
        focusTweenRef.current = null;
      }
    }

    controls.update(delta);

    const beforeX = controls.target.x;
    const beforeZ = controls.target.z;
    const clampedX = THREE.MathUtils.clamp(beforeX, CAMPUS_MIN_X - 4, CAMPUS_MAX_X + 4);
    const clampedZ = THREE.MathUtils.clamp(beforeZ, CAMPUS_MIN_Z - 4, CAMPUS_MAX_Z + 4);
    if (clampedX !== beforeX || clampedZ !== beforeZ || controls.target.y !== 0) {
      camera.position.x += clampedX - beforeX;
      camera.position.z += clampedZ - beforeZ;
      controls.target.set(clampedX, 0, clampedZ);
    }

    agentManager.update(delta, {
      steppedRetro: !isReduced,
      reducedMotion: isReduced,
      allowWandering: !isReduced,
    });

    campusScene.update(elapsedSec, roomVisualStatusesRef.current, isReduced);

    if (bloomEnabledRef.current) {
      bloom.ensureBloomPipeline(viewW, viewH).composer.render();
    } else {
      if (bloom.hasPipeline()) {
        bloom.disposeBloomPipeline();
      }
      renderer.render(scene, camera);
    }

    projectLabels(camera, agentManager, viewW, viewH);
  };

  return animate;
}
