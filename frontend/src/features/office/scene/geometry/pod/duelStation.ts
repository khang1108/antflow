import * as THREE from 'three';

export function addPodDuelStation(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  matChassis: THREE.MeshToonMaterial,
  matTrim: THREE.MeshToonMaterial,
  matRose: THREE.MeshBasicMaterial,
  matEmerald: THREE.MeshBasicMaterial,
  matPlatinum: THREE.MeshBasicMaterial,
  root: THREE.Group,
  buildPodOperatorPad: (x: number, z: number, rotationY: number, accentMat: THREE.Material, withChair?: boolean) => void,
  matSky: THREE.MeshBasicMaterial,
  addFloorTrace: (x1: number, z1: number, x2: number, z2: number, mat: THREE.Material) => void,
) {
  // 6. Red / Blue Engagement Duel Pads at (±1.6, 0, 4.2) + Central Oracle Duel Console at (0, 0, 4.2)
  // Duel Console fits strictly inside pod-duel-console [-0.65..0.65] x [3.65..4.75]
  const duelConsole = new THREE.Group();
  duelConsole.position.set(0, 0, 4.2);

  const duelPedestal = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.05, 0.78, 0.86)),
    matChassis,
  );
  duelPedestal.position.y = 0.39;
  duelPedestal.castShadow = true;
  const duelTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.12, 0.08, 0.92)),
    matTrim,
  );
  duelTop.position.y = 0.82;
  const duelRedSide = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.08, 0.42, 0.64)),
    matRose,
  );
  duelRedSide.position.set(-0.54, 0.86, 0);
  const duelBlueSide = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.08, 0.42, 0.64)),
    matEmerald,
  );
  duelBlueSide.position.set(0.54, 0.86, 0);
  const duelOraclePrism = new THREE.Mesh(
    trackGeo(new THREE.OctahedronGeometry(0.16, 0)),
    matPlatinum,
  );
  duelOraclePrism.position.y = 1.15;
  duelConsole.add(duelPedestal, duelTop, duelRedSide, duelBlueSide, duelOraclePrism);
  root.add(duelConsole);

  // Red Team Duel Pad (-1.6, 4.2) & Blue Team Duel Pad (1.6, 4.2)
  buildPodOperatorPad(-1.6, 4.2, Math.PI / 2, matRose, false);
  buildPodOperatorPad(1.6, 4.2, -Math.PI / 2, matSky, false);
  addFloorTrace(-1.6, 4.2, -0.56, 4.2, matRose);
  addFloorTrace(0.56, 4.2, 1.6, 4.2, matEmerald);
}
