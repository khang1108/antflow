import * as THREE from 'three';
import { createTechGridTexture } from './techGridTexture';
import { GROUND_WIDTH, GROUND_DEPTH, GROUND_Y } from './dimensions';

export function addConduitGround(
  trackTex: <T extends THREE.Texture>(t: T) => T,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
  gradientMap: THREE.DataTexture,
  root: THREE.Group,
) {
  // 1. Obsidian Carbon Ground Plane
  const groundTex = trackTex(createTechGridTexture());
  const groundGeo = trackGeo(new THREE.PlaneGeometry(GROUND_WIDTH, GROUND_DEPTH));
  const groundMat = trackMat(
    new THREE.MeshToonMaterial({
      map: groundTex,
      color: 0xffffff,
      gradientMap,
    }),
  );
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.set(0, GROUND_Y, 0);
  groundMesh.receiveShadow = true;
  root.add(groundMesh);
}
