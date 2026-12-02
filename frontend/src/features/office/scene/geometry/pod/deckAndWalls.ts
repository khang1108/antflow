import * as THREE from 'three';
import { FLOOR_DEPTH, FLOOR_WIDTH } from '../../../simulation/floorPlan';

export function addPodDeckAndWalls(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  matFloor: THREE.MeshToonMaterial,
  root: THREE.Group,
  matPlinth: THREE.MeshToonMaterial,
  matWall: THREE.MeshToonMaterial,
  matTrim: THREE.MeshToonMaterial,
  matPlatinum: THREE.MeshBasicMaterial,
  matLangStrip: THREE.MeshBasicMaterial,
  matStatusStrip: THREE.MeshBasicMaterial,
  matDarkBezel: THREE.MeshToonMaterial,
  matDiagScreen: THREE.MeshBasicMaterial,
) {
  // 1. 26x18 Execution Pod Deck + Plinth
  const floorMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(FLOOR_WIDTH, 0.45, FLOOR_DEPTH)),
    matFloor,
  );
  floorMesh.position.set(0, -0.225, 0);
  floorMesh.receiveShadow = true;
  root.add(floorMesh);

  const plinthMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(FLOOR_WIDTH + 0.3, 0.24, FLOOR_DEPTH + 0.3)),
    matPlinth,
  );
  plinthMesh.position.set(0, -0.52, 0);
  root.add(plinthMesh);

  // 2. Cut-away Bulkhead North & West Walls with Steel Ribs & Language Telemetry Strip
  const northWall = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(FLOOR_WIDTH, 2.65, 0.35)),
    matWall,
  );
  northWall.position.set(0, 1.325, -8.82);
  northWall.receiveShadow = true;
  root.add(northWall);

  const northCap = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(FLOOR_WIDTH + 0.06, 0.07, 0.44)),
    matTrim,
  );
  northCap.position.set(0, 2.66, -8.82);
  const northCoveStrip = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(FLOOR_WIDTH + 0.04, 0.032, 0.06)),
    matPlatinum,
  );
  northCoveStrip.position.set(0, 2.615, -8.63);
  const northRail = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(FLOOR_WIDTH + 0.04, 0.08, 0.4)),
    matTrim,
  );
  northRail.position.set(0, 0.88, -8.8);
  const northStatusBar = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(10.0, 0.035, 0.42)),
    matLangStrip,
  );
  northStatusBar.position.set(0, 0.94, -8.8);
  root.add(northCap, northCoveStrip, northRail, northStatusBar);

  const westWall = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.35, 2.65, FLOOR_DEPTH)),
    matWall,
  );
  westWall.position.set(-12.82, 1.325, 0);
  westWall.receiveShadow = true;
  root.add(westWall);

  const westCap = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.44, 0.07, FLOOR_DEPTH + 0.06)),
    matTrim,
  );
  westCap.position.set(-12.82, 2.66, 0);
  const westCoveStrip = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.06, 0.032, FLOOR_DEPTH + 0.04)),
    matPlatinum,
  );
  westCoveStrip.position.set(-12.63, 2.615, 0);
  const westRail = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.4, 0.08, FLOOR_DEPTH + 0.04)),
    matTrim,
  );
  westRail.position.set(-12.8, 0.88, 0);
  const westStatusBar = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.42, 0.035, 6.4)),
    matStatusStrip,
  );
  westStatusBar.position.set(-12.8, 0.94, 0);
  root.add(westCap, westCoveStrip, westRail, westStatusBar);

  // Structural vertical wall ribs
  const ribNorthGeo = trackGeo(new THREE.BoxGeometry(0.18, 2.6, 0.14));
  for (const rx of [-11.5, -6.2, 6.2, 11.5]) {
    const rib = new THREE.Mesh(ribNorthGeo, matTrim);
    rib.position.set(rx, 1.3, -8.62);
    root.add(rib);
  }
  const ribWestGeo = trackGeo(new THREE.BoxGeometry(0.14, 2.6, 0.18));
  for (const rz of [-6.0, 0, 6.0]) {
    const rib = new THREE.Mesh(ribWestGeo, matTrim);
    rib.position.set(-12.62, 1.3, rz);
    root.add(rib);
  }

  // North Wall Target Diagnostics Matrix
  const diagBezel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(5.6, 1.38, 0.14)),
    matDarkBezel,
  );
  diagBezel.position.set(0, 1.72, -8.62);
  const diagScreen = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(5.32, 1.14)),
    matDiagScreen,
  );
  diagScreen.position.set(0, 1.72, -8.54);
  root.add(diagBezel, diagScreen);
}
