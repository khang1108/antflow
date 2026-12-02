import * as THREE from 'three';

export function addOfficePlanters(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  matPlanter: THREE.MeshToonMaterial,
  matFoliage: THREE.MeshToonMaterial,
  root: THREE.Group,
) {
  // Corner architectural planters
  const potGeo = trackGeo(new THREE.BoxGeometry(0.52, 0.44, 0.52));
  const leafBigGeo = trackGeo(new THREE.BoxGeometry(0.64, 0.48, 0.64));
  const leafTopGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.36, 0.42));
  const plantCoords: readonly [number, number][] = [
    [-11.9, -7.9],
    [-11.9, 7.8],
    [11.8, -7.9],
    [2.55, -7.85],
  ];
  for (const [px, pz] of plantCoords) {
    const pot = new THREE.Mesh(potGeo, matPlanter);
    pot.position.set(px, 0.22, pz);
    pot.castShadow = true;
    const leaf1 = new THREE.Mesh(leafBigGeo, matFoliage);
    leaf1.position.set(px, 0.68, pz);
    leaf1.castShadow = true;
    const leaf2 = new THREE.Mesh(leafTopGeo, matFoliage);
    leaf2.position.set(px, 1.04, pz);
    root.add(pot, leaf1, leaf2);
  }
}
