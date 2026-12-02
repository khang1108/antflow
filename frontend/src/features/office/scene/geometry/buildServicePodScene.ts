import { addPodDuelStation } from './pod/duelStation';
import { addPodCanaryStation } from './pod/canaryStation';
import { addPodGatewayStation } from './pod/gatewayStation';
import { addPodWorktreeStation } from './pod/worktreeStation';
import { addPodSandboxStation } from './pod/sandboxStation';
import { addPodGraphifyStation } from './pod/graphifyStation';
import { createPodOperatorPads } from './pod/operatorPads';
import { createPodFloorTraces } from './pod/floorTraces';
import { addPodDeckAndWalls } from './pod/deckAndWalls';
import { createPodMaterials } from './pod/materials';
import { addPodLighting } from './pod/lighting';
import * as THREE from 'three';
import { STUDIO_BACKGROUND } from './studioBackground';

export interface BuildServicePodOptions {
  language?: 'node_ts' | 'python' | 'other';
  status?: string;
  includeLights?: boolean;
  setSceneBackground?: boolean;
}

export function buildServicePodScene(
  scene: THREE.Object3D,
  gradientMap: THREE.DataTexture,
  options?: BuildServicePodOptions,
): { dispose: () => void } {
  const includeLights = options?.includeLights ?? scene instanceof THREE.Scene;
  const setSceneBackground =
    options?.setSceneBackground ?? scene instanceof THREE.Scene;

  if (setSceneBackground && 'background' in scene) {
    (scene as THREE.Scene).background = new THREE.Color(STUDIO_BACKGROUND);
  }

  const root = new THREE.Group();
  root.name = 'ServiceExecutionPodRoot';
  scene.add(root);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  addPodLighting(includeLights, root);

  const {
    matFloor,
    matPlinth,
    matWall,
    matTrim,
    matPlatinum,
    matLangStrip,
    matStatusStrip,
    matDarkBezel,
    matDiagScreen,
    matTraceLine,
    matPadSurface,
    matChassis,
    matCharcoalChair,
    matHardware,
    matSky,
    matHoloGlass,
    matEmerald,
    matAmber,
    matRose,
    matDiffScreen,
    matShieldGlass,
    matCanaryScreen,
  } = createPodMaterials(options, trackTex, trackMat, gradientMap);

  addPodDeckAndWalls(
    trackGeo,
    matFloor,
    root,
    matPlinth,
    matWall,
    matTrim,
    matPlatinum,
    matLangStrip,
    matStatusStrip,
    matDarkBezel,
    matDiagScreen,
  );

  const { addFloorTrace } = createPodFloorTraces(trackGeo, root, matTraceLine);

  const { buildPodOperatorPad } = createPodOperatorPads(trackGeo, matPadSurface, root, matChassis, matTrim, matCharcoalChair);

  addPodGraphifyStation(
    trackGeo,
    matChassis,
    matHardware,
    matTrim,
    matSky,
    matHoloGlass,
    matEmerald,
    matAmber,
    matPlatinum,
    matRose,
    root,
    buildPodOperatorPad,
  );

  addPodSandboxStation(trackGeo, matTrim, matChassis, matHardware, matAmber, matEmerald, root, buildPodOperatorPad);

  addPodWorktreeStation(
    trackGeo,
    matChassis,
    matHardware,
    matTrim,
    matEmerald,
    matDarkBezel,
    matDiffScreen,
    root,
    buildPodOperatorPad,
  );

  addPodGatewayStation(trackGeo, matChassis, matHardware, matTrim, matAmber, matShieldGlass, root, buildPodOperatorPad);

  addPodCanaryStation(
    trackGeo,
    matChassis,
    matHardware,
    matSky,
    matDarkBezel,
    matCanaryScreen,
    matEmerald,
    root,
    buildPodOperatorPad,
  );

  addPodDuelStation(
    trackGeo,
    matChassis,
    matTrim,
    matRose,
    matEmerald,
    matPlatinum,
    root,
    buildPodOperatorPad,
    matSky,
    addFloorTrace,
  );

  return {
    dispose: () => {
      scene.remove(root);
      for (const geo of geometries) geo.dispose();
      for (const mat of materials) mat.dispose();
      for (const tex of textures) tex.dispose();
    },
  };
}
