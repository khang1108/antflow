import * as THREE from 'three';
import { createChamferedSlabGeometry, createChamferedRingGeometry } from './chamferedGeometry';
import {
  PEDESTAL_WIDTH,
  PEDESTAL_HEIGHT,
  PEDESTAL_DEPTH,
  PEDESTAL_CHAMFER,
  FRAME_OUTER_W,
  FRAME_OUTER_D,
  FRAME_INNER_W,
  FRAME_INNER_D,
  FRAME_HEIGHT,
  COLOR_PYLON_RESTING,
  COLOR_GUNMETAL,
} from './dimensions';

export function createConduitHardware(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
  gradientMap: THREE.DataTexture,
) {
  // Shared platform, perimeter, bollard & pylon geometries
  const pedestalGeo = trackGeo(
    createChamferedSlabGeometry(
      PEDESTAL_WIDTH,
      PEDESTAL_HEIGHT,
      PEDESTAL_DEPTH,
      PEDESTAL_CHAMFER,
    ),
  );
  const subStepGeo = trackGeo(
    createChamferedSlabGeometry(
      PEDESTAL_WIDTH + 0.5,
      0.04,
      PEDESTAL_DEPTH + 0.5,
      PEDESTAL_CHAMFER + 0.1,
    ),
  );
  const frameGeo = trackGeo(
    createChamferedRingGeometry(
      FRAME_OUTER_W,
      FRAME_OUTER_D,
      FRAME_INNER_W,
      FRAME_INNER_D,
      FRAME_HEIGHT,
      PEDESTAL_CHAMFER + 0.12,
      PEDESTAL_CHAMFER + 0.04,
    ),
  );

  const bollardBaseGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.2, 0.34, 8));
  const bollardCapGeo = trackGeo(new THREE.CylinderGeometry(0.12, 0.14, 0.12, 8));
  const bollardBeaconGeo = trackGeo(new THREE.CylinderGeometry(0.145, 0.145, 0.1, 8));

  const pylonFootGeo = trackGeo(new THREE.BoxGeometry(0.82, 0.34, 0.64));
  const pylonBaseGeo = trackGeo(new THREE.BoxGeometry(0.92, 0.14, 0.72));
  const pylonTowerGeo = trackGeo(new THREE.BoxGeometry(0.62, 1.14, 0.42));
  const pylonCapGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.08, 0.48));
  const pylonStripGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.96, 0.45));
  const pylonSocketGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.16, 0.48));

  const matPedestalTop = trackMat(
    new THREE.MeshToonMaterial({ color: '#272834', gradientMap }),
  );
  const matPedestalSide = trackMat(
    new THREE.MeshToonMaterial({ color: '#1c1d26', gradientMap }),
  );
  const matSubStep = trackMat(
    new THREE.MeshToonMaterial({ color: '#1c1d26', gradientMap }),
  );
  const matDarkHardware = trackMat(
    new THREE.MeshToonMaterial({ color: COLOR_PYLON_RESTING, gradientMap }),
  );
  const matHardwareTrim = trackMat(
    new THREE.MeshToonMaterial({ color: COLOR_GUNMETAL, gradientMap }),
  );
  const matTrench = trackMat(
    new THREE.MeshToonMaterial({ color: '#0e0f15', gradientMap }),
  );

  return {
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
  };
}
