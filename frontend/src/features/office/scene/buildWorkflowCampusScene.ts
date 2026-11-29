import * as THREE from 'three';
import type { StageRoomId } from '../model/types';
import {
  CAMPUS_BRIDGES,
  CAMPUS_ROOMS,
  CAMPUS_ROOMS_BY_ID,
} from '../simulation/campusLayout';
import type { ConduitTone } from '../state/departmentRoster';
import { buildApprovalHubRoom } from './rooms/buildApprovalHubRoom';
import { buildBriefingRoom } from './rooms/buildBriefingRoom';
import { buildCodingBayRoom } from './rooms/buildCodingBayRoom';
import { buildDockerStationRoom } from './rooms/buildDockerStationRoom';
import { buildDuelArenaRoom } from './rooms/buildDuelArenaRoom';
import { buildKnowledgeLabRoom } from './rooms/buildKnowledgeLabRoom';
import { buildLoungeRoom } from './rooms/buildLoungeRoom';
import { buildRadarTowerRoom } from './rooms/buildRadarTowerRoom';
import { buildShieldPostRoom } from './rooms/buildShieldPostRoom';
import {
  CAMPUS_BACKGROUND,
  createGroundGridTexture,
  createOfficeSharedPalette,
} from './shared/paletteAndTextures';
import {
  bakeStaticSceneMeshes,
  type StaticBakeStats,
} from './shared/bakeStaticScene';
import { createResourceTracker } from './shared/resourceTracker';
import {
  buildCampusWalkwayBridge,
  type StageRoomShellHandle,
} from './shared/roomShell';

const COMET_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vViewNormal;
  varying vec3 vViewDir;

  void main() {
    vUv = uv;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vViewNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPosition.xyz);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const COMET_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uSpeed;
  uniform float uRepeats;
  uniform float uIntensity;

  varying vec2 vUv;
  varying vec3 vViewNormal;
  varying vec3 vViewDir;

  void main() {
    float facing = clamp(abs(dot(normalize(vViewNormal), normalize(vViewDir))), 0.0, 1.0);
    float tubeSoftness = smoothstep(0.06, 0.85, facing);
    float radialCore = mix(0.45, 1.0, tubeSoftness);

    float phase = fract(vUv.x * uRepeats - uTime * uSpeed);
    float tail = pow(phase, 5.0);
    float head = smoothstep(0.87, 0.985, phase) * (1.0 - smoothstep(0.985, 1.0, phase));

    float baseFiber = 0.46 * radialCore;
    float pulseEnergy = (tail * 0.95 + head * 1.45) * tubeSoftness;

    vec3 finalColor = uColor * (baseFiber + pulseEnergy * 0.9) * uIntensity;
    float endFade = smoothstep(0.0, 0.03, vUv.x) * smoothstep(1.0, 0.97, vUv.x);
    float alpha = clamp((0.5 + pulseEnergy * 0.5) * radialCore * endFade, 0.0, 1.0);

    gl_FragColor = vec4(finalColor, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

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

function toneToColorHex(tone: ConduitTone, fallback: string): string {
  switch (tone) {
    case 'rose':
      return '#fb7185';
    case 'amber':
      return '#fbbf24';
    case 'emerald':
      return '#34d399';
    case 'sky':
      return '#38bdf8';
    case 'idle':
    default:
      return fallback;
  }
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

  // Studio Lighting calibrated for 9-room 3x3 campus (4 directional/hemi lights, zero PointLights)
  const hemiLight = new THREE.HemisphereLight(0xebe8e4, 0x43424e, 1.18);
  const keyLight = new THREE.DirectionalLight(0xf4f4f5, 1.18);
  keyLight.position.set(42, 62, 34);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.left = -52;
  keyLight.shadow.camera.right = 52;
  keyLight.shadow.camera.top = 42;
  keyLight.shadow.camera.bottom = -42;
  keyLight.shadow.camera.near = 5;
  keyLight.shadow.camera.far = 160;
  keyLight.shadow.bias = -0.001;
  keyLight.shadow.normalBias = 0.04;
  keyLight.shadow.intensity = 0.28;

  const rimLight = new THREE.DirectionalLight(0xe4e4e7, 0.45);
  rimLight.position.set(-34, 28, -34);

  const frontFillLight = new THREE.DirectionalLight(0xfaf5ef, 0.34);
  frontFillLight.position.set(-24, 34, 38);
  root.add(hemiLight, keyLight, rimLight, frontFillLight);

  // Ground tech-grid plane underneath the 3x3 campus
  const groundW = 150;
  const groundD = 124;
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

  // Build all 9 specialized buildings
  const shells = new Map<StageRoomId, StageRoomShellHandle>();

  const lounge = buildLoungeRoom(CAMPUS_ROOMS_BY_ID.get('lounge')!, palette, tracker, gradientMap);
  const radar = buildRadarTowerRoom(CAMPUS_ROOMS_BY_ID.get('radar_tower')!, palette, tracker, gradientMap);
  const briefing = buildBriefingRoom(CAMPUS_ROOMS_BY_ID.get('briefing_room')!, palette, tracker, gradientMap);
  const knowledge = buildKnowledgeLabRoom(CAMPUS_ROOMS_BY_ID.get('knowledge_lab')!, palette, tracker, gradientMap);
  const shield = buildShieldPostRoom(CAMPUS_ROOMS_BY_ID.get('shield_post')!, palette, tracker, gradientMap);
  const coding = buildCodingBayRoom(CAMPUS_ROOMS_BY_ID.get('coding_bay')!, palette, tracker, gradientMap);
  const docker = buildDockerStationRoom(CAMPUS_ROOMS_BY_ID.get('docker_station')!, palette, tracker, gradientMap);
  const arena = buildDuelArenaRoom(CAMPUS_ROOMS_BY_ID.get('duel_arena')!, palette, tracker, gradientMap);
  const approval = buildApprovalHubRoom(CAMPUS_ROOMS_BY_ID.get('approval_hub')!, palette, tracker, gradientMap);

  const allHandles: Array<[StageRoomId, StageRoomShellHandle]> = [
    ['lounge', lounge],
    ['radar_tower', radar],
    ['briefing_room', briefing],
    ['knowledge_lab', knowledge],
    ['shield_post', shield],
    ['coding_bay', coding],
    ['docker_station', docker],
    ['duel_arena', arena],
    ['approval_hub', approval],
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
    radar.radarDishGroup,
    radar.threatRingMesh,
    knowledge.holoCluster,
    arena.oraclePrism,
    approval.launchBeaconRing,
  ]);
  const stats = bakeStaticSceneMeshes(root, dynamicRoots, tracker);

  // Add 12 sub-bridge glowing GLSL conduits after static bake
  const bridgeConduits: Array<{
    fromRoom: StageRoomId;
    toRoom: StageRoomId;
    material: THREE.ShaderMaterial;
    baseColor: THREE.Color;
  }> = [];

  for (const bridge of CAMPUS_BRIDGES) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(bridge.x1, -0.34, bridge.z1),
      new THREE.Vector3((bridge.x1 + bridge.x2) / 2, -0.34, (bridge.z1 + bridge.z2) / 2),
      new THREE.Vector3(bridge.x2, -0.34, bridge.z2),
    ]);
    const colorHex =
      CAMPUS_ROOMS_BY_ID.get(bridge.toRoom)?.accentColor ??
      CAMPUS_ROOMS_BY_ID.get(bridge.fromRoom)?.accentColor ??
      '#38bdf8';
    const conduitMat = tracker.trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color(colorHex) },
          uSpeed: { value: 0.35 },
          uRepeats: { value: 2 },
          uIntensity: { value: 0.76 },
        },
        vertexShader: COMET_VERTEX_SHADER,
        fragmentShader: COMET_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
      }),
    );
    const tube = new THREE.Mesh(
      tracker.trackGeo(new THREE.TubeGeometry(curve, 16, 0.065, 8, false)),
      conduitMat,
    );
    tube.matrixAutoUpdate = false;
    tube.updateMatrix();
    root.add(tube);
    bridgeConduits.push({
      fromRoom: bridge.fromRoom,
      toRoom: bridge.toRoom,
      material: conduitMat,
      baseColor: new THREE.Color(colorHex),
    });
  }

  const tempColor = new THREE.Color();

  const update = (
    elapsedSec: number,
    roomStatuses?: ReadonlyMap<StageRoomId, RoomVisualStatus>,
    reducedMotion = false,
  ) => {
    if (!reducedMotion) {
      radar.radarDishGroup.rotation.y = elapsedSec * 0.65;
      radar.threatRingMesh.rotation.z = elapsedSec * 0.45;
      knowledge.holoCluster.rotation.y = elapsedSec * 0.45;
      knowledge.holoCluster.position.y = 1.58 + Math.sin(elapsedSec * 2.0) * 0.05;
      arena.oraclePrism.rotation.y = elapsedSec * 0.85;
      arena.oraclePrism.position.y = 1.76 + Math.sin(elapsedSec * 2.4) * 0.06;
      approval.launchBeaconRing.position.y = 1.84 + Math.sin(elapsedSec * 2.2) * 0.04;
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
