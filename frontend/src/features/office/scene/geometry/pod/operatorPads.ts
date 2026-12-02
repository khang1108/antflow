import * as THREE from 'three';

export function createPodOperatorPads(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  matPadSurface: THREE.MeshToonMaterial,
  root: THREE.Group,
  matChassis: THREE.MeshToonMaterial,
  matTrim: THREE.MeshToonMaterial,
  matCharcoalChair: THREE.MeshToonMaterial,
) {
  // Shared tactical chair & floor operator pad helpers
  const chairBaseGeo = trackGeo(new THREE.BoxGeometry(0.36, 0.05, 0.36));
  const chairPoleGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.28, 0.08));
  const chairSeatGeo = trackGeo(new THREE.BoxGeometry(0.48, 0.07, 0.46));
  const chairBackGeo = trackGeo(new THREE.BoxGeometry(0.44, 0.44, 0.07));

  const buildPodOperatorPad = (
    x: number,
    z: number,
    rotationY: number,
    accentMat: THREE.Material,
    withChair = true,
  ) => {
    const padBorder = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.76, 0.8, 0.016, 8)),
      accentMat,
    );
    padBorder.position.set(x, 0.008, z);
    const padInner = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.68, 0.7, 0.02, 8)),
      matPadSurface,
    );
    padInner.position.set(x, 0.01, z);
    padInner.receiveShadow = true;
    root.add(padBorder, padInner);

    if (withChair) {
      const chair = new THREE.Group();
      chair.position.set(x, 0, z);
      chair.rotation.y = rotationY;
      const base = new THREE.Mesh(chairBaseGeo, matChassis);
      base.position.y = 0.03;
      const pole = new THREE.Mesh(chairPoleGeo, matTrim);
      pole.position.y = 0.18;
      const seat = new THREE.Mesh(chairSeatGeo, matCharcoalChair);
      seat.position.y = 0.34;
      seat.castShadow = true;
      const back = new THREE.Mesh(chairBackGeo, matCharcoalChair);
      back.position.set(0, 0.59, -0.2);
      back.castShadow = true;
      chair.add(base, pole, seat, back);
      root.add(chair);
    }
  };

  return { buildPodOperatorPad };
}
