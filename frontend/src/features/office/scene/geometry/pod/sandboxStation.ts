import * as THREE from 'three';

export function addPodSandboxStation(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  matTrim: THREE.MeshToonMaterial,
  matChassis: THREE.MeshToonMaterial,
  matHardware: THREE.MeshToonMaterial,
  matAmber: THREE.MeshBasicMaterial,
  matEmerald: THREE.MeshBasicMaterial,
  root: THREE.Group,
  buildPodOperatorPad: (x: number, z: number, rotationY: number, accentMat: THREE.Material, withChair?: boolean) => void,
) {
  // Station 2: pod-sandbox (-7.2, 0, -4.2) + isolated Docker rack bay inside pod-pad-nw (-9.7, 0, -6.4)
  const sandboxBay = new THREE.Group();
  sandboxBay.position.set(-9.7, 0, -6.4);
  sandboxBay.rotation.y = Math.PI / 4;

  const bayBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.55, 0.14, 1.35)),
    matTrim,
  );
  bayBase.position.y = 0.07;
  const rackL = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.62, 1.88, 0.92)),
    matChassis,
  );
  rackL.position.set(-0.38, 1.08, -0.1);
  rackL.castShadow = true;
  const rackR = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.62, 1.88, 0.92)),
    matChassis,
  );
  rackR.position.set(0.38, 1.08, -0.1);
  rackR.castShadow = true;

  const rackFaceGeo = trackGeo(new THREE.BoxGeometry(0.5, 1.56, 0.06));
  for (const rx of [-0.38, 0.38]) {
    const door = new THREE.Mesh(rackFaceGeo, matHardware);
    door.position.set(rx, 1.08, 0.36);
    sandboxBay.add(door);
  }
  // Amber/Emerald status LEDs & --network=none isolation airgap collar
  for (let row = 0; row < 4; row++) {
    const ledL = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.28, 0.05, 0.03)),
      row % 2 === 0 ? matAmber : matEmerald,
    );
    ledL.position.set(-0.38, 0.64 + row * 0.32, 0.4);
    const ledR = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.28, 0.05, 0.03)),
      row === 1 ? matAmber : matEmerald,
    );
    ledR.position.set(0.38, 0.64 + row * 0.32, 0.4);
    sandboxBay.add(ledL, ledR);
  }
  const airgapCollar = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.58, 0.04, 1.38)),
    matAmber,
  );
  airgapCollar.position.y = 0.15;
  sandboxBay.add(bayBase, rackL, rackR, airgapCollar);
  root.add(sandboxBay);
  buildPodOperatorPad(-7.2, -4.2, Math.PI / 4, matAmber, true);
}
