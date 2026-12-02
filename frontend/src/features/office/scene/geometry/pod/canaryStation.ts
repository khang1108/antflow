import * as THREE from 'three';

export function addPodCanaryStation(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  matChassis: THREE.MeshToonMaterial,
  matHardware: THREE.MeshToonMaterial,
  matSky: THREE.MeshBasicMaterial,
  matDarkBezel: THREE.MeshToonMaterial,
  matCanaryScreen: THREE.MeshBasicMaterial,
  matEmerald: THREE.MeshBasicMaterial,
  root: THREE.Group,
  buildPodOperatorPad: (x: number, z: number, rotationY: number, accentMat: THREE.Material, withChair?: boolean) => void,
) {
  // Station 5: pod-canary (-7.2, 0, 4.2) + Canary Telemetry & Trust Gate console inside pod-pad-sw (-9.7, 0, 6.4)
  const canaryBay = new THREE.Group();
  canaryBay.position.set(-9.7, 0, 6.4);
  canaryBay.rotation.y = (3 * Math.PI) / 4;

  const canPlinth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.52, 0.12, 1.25)),
    matChassis,
  );
  canPlinth.position.y = 0.06;
  const canConsole = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.38, 0.86, 0.76)),
    matHardware,
  );
  canConsole.position.set(0, 0.55, 0.05);
  canConsole.castShadow = true;
  const canAccent = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.42, 0.06, 0.8)),
    matSky,
  );
  canAccent.position.set(0, 0.99, 0.05);
  const canBezel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.06, 0.62, 0.08)),
    matDarkBezel,
  );
  canBezel.position.set(0, 1.38, -0.05);
  const canScreen = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.96, 0.52)),
    matCanaryScreen,
  );
  canScreen.position.set(0, 1.38, -0.005);
  const canSplitGauge = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.14, 0.52, 0.14)),
    matEmerald,
  );
  canSplitGauge.position.set(0.62, 1.28, -0.05);

  canaryBay.add(canPlinth, canConsole, canAccent, canBezel, canScreen, canSplitGauge);
  root.add(canaryBay);
  buildPodOperatorPad(-7.2, 4.2, (3 * Math.PI) / 4, matSky, true);
}
