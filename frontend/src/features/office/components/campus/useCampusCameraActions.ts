import { useCallback } from 'react';
import * as THREE from 'three';
import { computeWorkflowCampusOverviewCamera } from '../../layout/campusGrid';
import { ISO_OFFSET, FOCUS_WORKER_ZOOM } from './constants';
import type { CampusCameraRefs, CampusAgentRefs } from './types';

export function useCampusCameraActions(
  { cameraRef, controlsRef, focusTweenRef, reducedMotionRef }: CampusCameraRefs,
  { agentManagerRef }: Pick<CampusAgentRefs, 'agentManagerRef'>,
) {
  const applyCameraTarget = useCallback(
    (targetX: number, targetZ: number, targetZoom: number, instant = false) => {
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (!camera || !controls) return;

      const nextTarget = new THREE.Vector3(targetX, 0, targetZ);
      if (instant || reducedMotionRef.current) {
        const offset = camera.position.clone().sub(controls.target);
        controls.target.copy(nextTarget);
        camera.position.copy(nextTarget).add(offset);
        camera.zoom = targetZoom;
        camera.updateProjectionMatrix();
        focusTweenRef.current = null;
        return;
      }

      focusTweenRef.current = {
        targetPos: nextTarget,
        targetZoom,
      };
    },
    // Component-owned refs/setters are stable; retain the original dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const resetCameraToOverview = useCallback((instant = false) => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;

    const overview = computeWorkflowCampusOverviewCamera();
    const target = new THREE.Vector3(overview.targetX, 0, overview.targetZ);

    if (instant || reducedMotionRef.current) {
      controls.target.copy(target);
      camera.position.copy(target).add(ISO_OFFSET);
      camera.zoom = overview.zoom;
      camera.updateProjectionMatrix();
      focusTweenRef.current = null;
      return;
    }

    focusTweenRef.current = {
      targetPos: target,
      targetZoom: overview.zoom,
    };
    // Component-owned refs/setters are stable; retain the original dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const focusWorkerById = useCallback(
    (workerId: string) => {
      const pos = agentManagerRef.current?.getWorkerWorldPosition(workerId);
      if (pos) {
        applyCameraTarget(pos.x, pos.z, FOCUS_WORKER_ZOOM, false);
        return true;
      }
      return false;
    },
    // Component-owned refs/setters are stable; retain the original dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [applyCameraTarget],
  );

  return { applyCameraTarget, resetCameraToOverview, focusWorkerById };
}
