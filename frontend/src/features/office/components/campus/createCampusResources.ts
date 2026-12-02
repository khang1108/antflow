import * as THREE from 'three';
import { computeStageRoomFocusTarget, computeWorkflowCampusOverviewCamera } from '../../layout/campusGrid';
import { OfficeAgentManager } from '../../scene/agentManager';
import { buildWorkflowCampusScene } from '../../scene/buildWorkflowCampusScene';
import { createToonGradientMap } from '../../scene/officeGeometry';
import type { OfficeWorker } from '../../model/types';
import { BASE_FRUSTUM_HEIGHT, ISO_OFFSET } from './constants';
import type { CampusCameraRefs, CampusAgentRefs, CampusRoomRefs } from './types';

export function createCampusResources(
  container: HTMLDivElement, width: number, height: number, aspect: number,
  workers: readonly OfficeWorker[],
  { cameraRef, reducedMotionRef }: CampusCameraRefs,
  { agentManagerRef, selectedIdRef }: CampusAgentRefs,
  { campusSceneRef, activeRoomIdRef }: CampusRoomRefs,
) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0d0d12');
  const gradientMap = createToonGradientMap();

  const campusScene = buildWorkflowCampusScene(scene, gradientMap);
  campusSceneRef.current = campusScene;

  const agentManager = new OfficeAgentManager(scene, gradientMap, 'campus');
  agentManager.syncWorkers(workers, !reducedMotionRef.current);
  agentManager.setSelectedWorker(selectedIdRef.current);
  agentManagerRef.current = agentManager;

  const overview = computeWorkflowCampusOverviewCamera();
  const initialTarget =
    activeRoomIdRef.current !== 'all'
      ? computeStageRoomFocusTarget(activeRoomIdRef.current)
      : overview;
  const targetVec = new THREE.Vector3(initialTarget.targetX, 0, initialTarget.targetZ);

  const camera = new THREE.OrthographicCamera(
    (-BASE_FRUSTUM_HEIGHT * aspect) / 2,
    (BASE_FRUSTUM_HEIGHT * aspect) / 2,
    BASE_FRUSTUM_HEIGHT / 2,
    -BASE_FRUSTUM_HEIGHT / 2,
    1,
    260,
  );
  camera.position.copy(targetVec).add(ISO_OFFSET);
  camera.zoom = initialTarget.zoom;
  camera.lookAt(targetVec);
  camera.updateProjectionMatrix();
  cameraRef.current = camera;

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
    alpha: false,
  });
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(dpr);
  renderer.setSize(width, height, false);
  renderer.setClearColor('#0d0d12', 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  void renderer.compileAsync(scene, camera).catch(() => undefined);

  const canvas = renderer.domElement;
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.display = 'block';
  canvas.style.cursor = 'grab';
  container.appendChild(canvas);

  return { scene, gradientMap, campusScene, agentManager, camera, renderer, canvas, dpr, targetVec };
}

export type CampusResources = ReturnType<typeof createCampusResources>;
