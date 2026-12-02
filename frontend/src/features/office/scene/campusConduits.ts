import { addServiceMeshConduits } from './conduits/serviceMesh';
import { addCommandBusConduits } from './conduits/commandBus';
import { createDataConduitBuilders } from './conduits/dataConduits';
import { addIslandPlatforms } from './conduits/islandPlatforms';
import { createEdgePylonBuilder } from './conduits/edgePylons';
import { createConduitHardware } from './conduits/hardware';
import { addConduitGround } from './conduits/ground';
import * as THREE from 'three';
import type { CrossServiceLink } from '@/shared/api/fleetGraphApi';
import type { CampusPodSummary } from '../state/departmentRoster';
import type { CampusIslandPlacement, CampusConduitsHandle } from './conduits/types';

export type {
  CampusIslandPlacement,
  ConduitMidpointAnchor,
  CampusConduitsHandle,
} from './conduits/types';

export function buildCampusConduitsAndFloor(
  placements: readonly CampusIslandPlacement[],
  links: readonly CrossServiceLink[],
  gradientMap: THREE.DataTexture,
  podSummaryByDeptId?: ReadonlyMap<string, CampusPodSummary>,
): CampusConduitsHandle {
  const root = new THREE.Group();
  root.name = 'CampusConduitsAndFloor';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  const animatedShaderMats: THREE.ShaderMaterial[] = [];
  const pulsingMaterials: Array<{
    material: THREE.MeshBasicMaterial;
    baseColor: THREE.Color;
    speed: number;
  }> = [];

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

  addConduitGround(trackTex, trackGeo, trackMat, gradientMap, root);

  const {
    pylonFootGeo,
    matSubStep,
    pylonBaseGeo,
    matHardwareTrim,
    pylonTowerGeo,
    matDarkHardware,
    pylonCapGeo,
    pylonStripGeo,
    pylonSocketGeo,
    pedestalGeo,
    matPedestalTop,
    matPedestalSide,
    subStepGeo,
    frameGeo,
    bollardBaseGeo,
    bollardBeaconGeo,
    bollardCapGeo,
    matTrench,
  } = createConduitHardware(trackGeo, trackMat, gradientMap);

  const placementByKey = new Map<string, CampusIslandPlacement>();

  const { buildPylon } = createEdgePylonBuilder(
    pylonFootGeo,
    matSubStep,
    pylonBaseGeo,
    matHardwareTrim,
    pylonTowerGeo,
    matDarkHardware,
    pylonCapGeo,
    trackMat,
    pulsingMaterials,
    pylonStripGeo,
    pylonSocketGeo,
    root,
  );

  addIslandPlatforms(
    placements,
    placementByKey,
    podSummaryByDeptId,
    pedestalGeo,
    matPedestalTop,
    matPedestalSide,
    root,
    subStepGeo,
    matSubStep,
    trackMat,
    pulsingMaterials,
    frameGeo,
    bollardBaseGeo,
    matDarkHardware,
    bollardBeaconGeo,
    bollardCapGeo,
    matHardwareTrim,
    buildPylon,
  );

  const { addSubfloorConduit, addOverheadLaserArc } = createDataConduitBuilders(trackGeo, matTrench, root, trackMat, animatedShaderMats);

  addCommandBusConduits(placements, podSummaryByDeptId, addSubfloorConduit, addOverheadLaserArc);

  const { midpointAnchors } = addServiceMeshConduits(links, placementByKey, podSummaryByDeptId, placements, addSubfloorConduit, addOverheadLaserArc);

  const update = (elapsedSec: number) => {
    for (const mat of animatedShaderMats) {
      const timeUniform = mat.uniforms.uTime;
      if (timeUniform) {
        timeUniform.value = elapsedSec;
      }
    }
    for (const item of pulsingMaterials) {
      const pulse = 0.85 + 0.25 * (0.5 + 0.5 * Math.sin(elapsedSec * item.speed));
      item.material.color.copy(item.baseColor).multiplyScalar(pulse);
    }
  };

  const dispose = () => {
    for (const geo of geometries) {
      geo.dispose();
    }
    for (const mat of materials) {
      mat.dispose();
    }
    for (const tex of textures) {
      tex.dispose();
    }
    root.clear();
  };

  return {
    root,
    midpointAnchors,
    update,
    dispose,
  };
}
