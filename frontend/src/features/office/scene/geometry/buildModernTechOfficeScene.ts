import { addOfficePlanters } from './office/planters';
import { addOfficeBreakCorner } from './office/breakCorner';
import { addOfficeReviewHub } from './office/reviewHub';
import { addOfficeMeetingRoom } from './office/meetingRoom';
import { buildOfficeWorkstations } from './office/workstations';
import { addOfficeWalls } from './office/walls';
import { addOfficeFloor } from './office/floor';
import { createOfficeMaterials } from './office/materials';
import { addOfficeLighting } from './office/lighting';
import * as THREE from 'three';
import { STUDIO_BACKGROUND } from './studioBackground';

export interface BuildOfficeSceneOptions {
  includeLights?: boolean;
  setSceneBackground?: boolean;
  accentColor?: string;
}

export function buildModernTechOfficeScene(
  scene: THREE.Object3D,
  gradientMap: THREE.DataTexture,
  options?: BuildOfficeSceneOptions,
): { dispose: () => void } {
  const includeLights = options?.includeLights ?? true;
  const setSceneBackground = options?.setSceneBackground ?? true;

  if (setSceneBackground !== false && 'background' in scene) {
    (scene as THREE.Scene).background = new THREE.Color(STUDIO_BACKGROUND);
  }

  const root = new THREE.Group();
  root.name = 'ObsidianSecurityHQRoot';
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

  addOfficeLighting(includeLights, root);

  const {
    matFloor,
    matPlinth,
    matWall,
    matWallTrim,
    matWallCove,
    matMonitorBody,
    winTextures,
    matScreenChart,
    matFrameDark,
    matLampShade,
    matBorderTrim,
    matChairMeeting,
    matChair,
    matDeskTop,
    matDeskPad,
    matScreenCode,
    matNeonAccent,
    matGlass,
    matSuccessBar,
    matWhiteboard,
    matScreenReview,
    matCounterTop,
    matPlanter,
    matFoliage,
  } = createOfficeMaterials(gradientMap, trackTex, trackMat, options);

  addOfficeFloor(trackGeo, matFloor, root, matPlinth, trackMat, gradientMap);

  addOfficeWalls(trackGeo, matWall, root, matWallTrim, matWallCove, matMonitorBody, trackMat, winTextures, matScreenChart);

  const { buildChair, addDeskLamp } = buildOfficeWorkstations(
    trackGeo,
    matFrameDark,
    matLampShade,
    matBorderTrim,
    matChairMeeting,
    matChair,
    root,
    matDeskTop,
    matDeskPad,
    matMonitorBody,
    matScreenCode,
    matNeonAccent,
  );

  addOfficeMeetingRoom(
    trackGeo,
    matFrameDark,
    matGlass,
    matBorderTrim,
    root,
    matSuccessBar,
    matDeskTop,
    matNeonAccent,
    buildChair,
  );

  addOfficeReviewHub(
    trackGeo,
    matDeskTop,
    matNeonAccent,
    matFrameDark,
    root,
    matBorderTrim,
    matWhiteboard,
    matSuccessBar,
    matMonitorBody,
    matScreenReview,
  );

  addOfficeBreakCorner(
    trackGeo,
    matDeskTop,
    matCounterTop,
    matMonitorBody,
    matNeonAccent,
    matWall,
    matGlass,
    matFrameDark,
    addDeskLamp,
    root,
  );

  addOfficePlanters(trackGeo, matPlanter, matFoliage, root);

  return {
    dispose: () => {
      scene.remove(root);
      for (const geo of geometries) geo.dispose();
      for (const mat of materials) mat.dispose();
      for (const tex of textures) tex.dispose();
    },
  };
}
