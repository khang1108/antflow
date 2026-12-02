import { useEffect, type RefObject } from 'react';
import * as THREE from 'three';
import type { OfficeWorker } from '../../model/types';
import type { CampusCameraRefs, CampusAgentRefs, CampusRoomRefs, CampusProjectionRefs } from './types';
import { createProjectedStyleCache } from './projectedStyle';
import { createCampusResources } from './createCampusResources';
import { createCampusBloom } from './createCampusBloom';
import { createCampusControls } from './createCampusControls';
import { createCampusInteractions } from './createCampusInteractions';
import { observeCampusResize } from './observeCampusResize';
import { createCampusProjection } from './createCampusProjection';
import { createCampusAnimation } from './createCampusAnimation';

export function useCampusScene(
  containerRef: RefObject<HTMLDivElement | null>, workers: readonly OfficeWorker[],
  cameraRefs: CampusCameraRefs, agentRefs: CampusAgentRefs, roomRefs: CampusRoomRefs,
  projectionRefs: CampusProjectionRefs, bloomEnabledRef: RefObject<boolean>,
  focusWorkerById: (id: string) => boolean,
) {
  // Mount WebGLRenderer, EffectComposer, MapControls, 9-Building Workflow Campus, and unified AgentManager once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = Math.max(64, container.clientWidth);
    const height = Math.max(64, container.clientHeight);
    const aspect = width / height;
    const viewportSize = { viewW: width, viewH: height };

    const projectionCache = createProjectedStyleCache();
    const resources = createCampusResources(
      container, width, height, aspect, workers, cameraRefs, agentRefs, roomRefs,
    );
    const bloom = createCampusBloom(resources);
    const controls = createCampusControls(resources, cameraRefs);

    const timer = new THREE.Timer();
    timer.connect(document);

    const interactions = createCampusInteractions(
      resources, cameraRefs, agentRefs, roomRefs, focusWorkerById,
    );
    const resizeObserver = observeCampusResize(
      container, resources, bloom, interactions.refreshCanvasRect,
      (width, height) => {
        viewportSize.viewW = width;
        viewportSize.viewH = height;
      },
    );
    const projectLabels = createCampusProjection(roomRefs, agentRefs, projectionRefs, projectionCache);
    const animate = createCampusAnimation(
      resources, controls, timer, bloom, cameraRefs, roomRefs, bloomEnabledRef,
      interactions.isPointerDown, viewportSize, projectLabels,
    );
    const { renderer, canvas, agentManager, campusScene, gradientMap } = resources;
    renderer.setAnimationLoop(animate);

    return () => {
      renderer.setAnimationLoop(null);
      timer.disconnect();
      timer.dispose();
      resizeObserver.disconnect();
      interactions.dispose();

      agentManager.dispose();
      campusScene.dispose();
      controls.dispose();
      bloom.disposeBloomPipeline();
      gradientMap.dispose();
      renderer.dispose();
      renderer.forceContextLoss();

      if (canvas.parentNode) {
        canvas.parentNode.removeChild(canvas);
      }

      cameraRefs.cameraRef.current = null;
      cameraRefs.controlsRef.current = null;
      agentRefs.agentManagerRef.current = null;
      roomRefs.campusSceneRef.current = null;
      projectionCache.clear();
    };
    // Initial scene mount once; reactive updates go via dedicated effects above
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusWorkerById]);
}
