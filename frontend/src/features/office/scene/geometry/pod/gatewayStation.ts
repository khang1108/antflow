import * as THREE from 'three';

export function addPodGatewayStation(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  matChassis: THREE.MeshToonMaterial,
  matHardware: THREE.MeshToonMaterial,
  matTrim: THREE.MeshToonMaterial,
  matAmber: THREE.MeshBasicMaterial,
  matShieldGlass: THREE.MeshBasicMaterial,
  root: THREE.Group,
  buildPodOperatorPad: (x: number, z: number, rotationY: number, accentMat: THREE.Material, withChair?: boolean) => void,
) {
  // Station 4: pod-gateway (7.2, 0, 4.2) + Shield Gateway edge pylon inside pod-pad-se (9.7, 0, 6.4)
  const gatewayBay = new THREE.Group();
  gatewayBay.position.set(9.7, 0, 6.4);
  gatewayBay.rotation.y = (-3 * Math.PI) / 4;

  const gwPlinth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.5, 0.16, 1.3)),
    matChassis,
  );
  gwPlinth.position.y = 0.08;
  const gwPylon = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.76, 1.8, 0.64)),
    matHardware,
  );
  gwPylon.position.set(0, 1.06, -0.15);
  gwPylon.castShadow = true;
  const gwCap = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.84, 0.1, 0.72)),
    matTrim,
  );
  gwCap.position.set(0, 2.0, -0.15);
  const gwCoreStrip = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.16, 1.48, 0.06)),
    matAmber,
  );
  gwCoreStrip.position.set(0, 1.06, 0.19);
  const gwShieldBarrier = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.42, 1.18, 0.04)),
    matShieldGlass,
  );
  gwShieldBarrier.position.set(0, 0.85, 0.46);
  const gwBarrierFrame = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.48, 0.06, 0.08)),
    matAmber,
  );
  gwBarrierFrame.position.set(0, 1.45, 0.46);

  gatewayBay.add(gwPlinth, gwPylon, gwCap, gwCoreStrip, gwShieldBarrier, gwBarrierFrame);
  root.add(gatewayBay);
  buildPodOperatorPad(7.2, 4.2, (-3 * Math.PI) / 4, matAmber, true);
}
