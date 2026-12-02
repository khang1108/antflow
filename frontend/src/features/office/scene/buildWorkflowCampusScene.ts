import { buildBridgeConduits } from './campus/bridgeConduits';
import { addCampusLighting } from './campus/lighting';
import * as THREE from 'three';
import type { StageRoomId } from '../model/types';
import { CAMPUS_BRIDGES, CAMPUS_ROOMS, CAMPUS_ROOMS_BY_ID } from '../simulation/campusLayout';
import type { ConduitTone } from '../state/departmentRoster';
import { buildCodingBayRoom } from './rooms/buildCodingBayRoom';
import { buildDockerStationRoom } from './rooms/buildDockerStationRoom';
import { buildKnowledgeLabRoom } from './rooms/buildKnowledgeLabRoom';
import { buildRadarTowerRoom } from './rooms/buildRadarTowerRoom';
import {
  CAMPUS_BACKGROUND,
  createGroundGridTexture,
  createOfficeSharedPalette,
} from './shared/paletteAndTextures';
import { bakeStaticSceneMeshes, type StaticBakeStats } from './shared/bakeStaticScene';
import { createResourceTracker } from './shared/resourceTracker';
import { buildCampusWalkwayBridge, type StageRoomShellHandle } from './shared/roomShell';
import { toneToColorHex } from './campus/statusColors';

export interface RoomVisualStatus {
  active: boolean;
  tone: ConduitTone;
}

export interface WorkflowCampusSceneHandle {
  root: THREE.Group;
  stats: StaticBakeStats;
  update: (
    elapsedSec: number,
    roomStatuses?: ReadonlyMap<StageRoomId, RoomVisualStatus>,
    reducedMotion?: boolean,
  ) => void;
  dispose: () => void;
}

export function buildWorkflowCampusScene(
  scene: THREE.Scene,
  gradientMap: THREE.DataTexture,
): WorkflowCampusSceneHandle {
  scene.background = new THREE.Color(CAMPUS_BACKGROUND);
  const tracker = createResourceTracker();
  const root = new THREE.Group();
  root.name = 'WorkflowCampusRoot';
  scene.add(root);

  const palette = createOfficeSharedPalette(gradientMap, tracker);

  addCampusLighting(root);

  // Ground tech-grid plane underneath the 2x2 campus
  const groundW = 116;
  const groundD = 96;
  const groundTex = tracker.trackTex(createGroundGridTexture(groundW, groundD));
  const groundMat = tracker.trackMat(
    new THREE.MeshToonMaterial({ map: groundTex, color: 0xffffff, gradientMap }),
  );
  const groundMesh = new THREE.Mesh(
    tracker.trackGeo(new THREE.PlaneGeometry(groundW, groundD)),
    groundMat,
  );
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.set(0, -0.68, 0);
  groundMesh.receiveShadow = true;
  root.add(groundMesh);

  // Build the 4 team rooms in the 2x2 quad reusing our specialized interior builders
  const shells = new Map<StageRoomId, StageRoomShellHandle>();

  const redRoom = buildDockerStationRoom(CAMPUS_ROOMS_BY_ID.get('red')!, palette, tracker, gradientMap);
  const blueRoom = buildCodingBayRoom(CAMPUS_ROOMS_BY_ID.get('blue')!, palette, tracker, gradientMap);
  const arbiterRoom = buildKnowledgeLabRoom(CAMPUS_ROOMS_BY_ID.get('arbiter')!, palette, tracker, gradientMap);
  const intelRoom = buildRadarTowerRoom(CAMPUS_ROOMS_BY_ID.get('intel')!, palette, tracker, gradientMap);

  const allHandles: Array<[StageRoomId, StageRoomShellHandle]> = [
    ['red', redRoom],
    ['blue', blueRoom],
    ['arbiter', arbiterRoom],
    ['intel', intelRoom],
  ];

  for (const [roomId, handle] of allHandles) {
    shells.set(roomId, handle);
    root.add(handle.group);
  }

  for (const bridge of CAMPUS_BRIDGES) {
    root.add(buildCampusWalkwayBridge(bridge, palette, tracker));
  }

  // Merge all static room/bridge meshes by material & shadow flags, keeping dynamic props intact
  const dynamicRoots = new Set<THREE.Object3D>([
    intelRoom.radarDishGroup,
    intelRoom.threatRingMesh,
    arbiterRoom.holoCluster,
  ]);
  const stats = bakeStaticSceneMeshes(root, dynamicRoots, tracker);

  const { bridgeConduits } = buildBridgeConduits(tracker, root);

  const tempColor = new THREE.Color();

  const update = (
    elapsedSec: number,
    roomStatuses?: ReadonlyMap<StageRoomId, RoomVisualStatus>,
    reducedMotion = false,
  ) => {
    if (!reducedMotion) {
      intelRoom.radarDishGroup.rotation.y = elapsedSec * 0.65;
      intelRoom.threatRingMesh.rotation.z = elapsedSec * 0.45;
      arbiterRoom.holoCluster.rotation.y = elapsedSec * 0.45;
      arbiterRoom.holoCluster.position.y = 1.58 + Math.sin(elapsedSec * 2.0) * 0.05;
    }

    for (const room of CAMPUS_ROOMS) {
      const shell = shells.get(room.id);
      if (!shell) continue;
      const st = roomStatuses?.get(room.id);
      const isActive = Boolean(st?.active);
      const targetHex = st ? toneToColorHex(st.tone, room.accentColor) : room.accentColor;
      tempColor.set(targetHex);
      if (isActive && !reducedMotion) {
        const pulse = 0.82 + 0.25 * (0.5 + 0.5 * Math.sin(elapsedSec * 3.0));
        shell.statusMat.color.copy(tempColor).multiplyScalar(pulse);
      } else {
        shell.statusMat.color.copy(tempColor).multiplyScalar(isActive ? 1.0 : 0.45);
      }
    }

    for (const conduit of bridgeConduits) {
      const timeUniform = conduit.material.uniforms.uTime;
      if (timeUniform) {
        timeUniform.value = reducedMotion ? 0 : elapsedSec;
      }
      const fromActive = roomStatuses?.get(conduit.fromRoom)?.active ?? false;
      const toActive = roomStatuses?.get(conduit.toRoom)?.active ?? false;
      const eitherActive = fromActive || toActive;
      const speedUniform = conduit.material.uniforms.uSpeed;
      const intensityUniform = conduit.material.uniforms.uIntensity;
      if (speedUniform) speedUniform.value = eitherActive ? 1.0 : 0.22;
      if (intensityUniform) intensityUniform.value = eitherActive ? 1.95 : 0.76;
    }
  };

  return {
    root,
    stats,
    update,
    dispose: () => {
      scene.remove(root);
      tracker.dispose();
    },
  };
}
