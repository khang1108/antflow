import * as THREE from 'three';
import { FLOOR_DEPTH, FLOOR_WIDTH, OFFICE_ZONES } from '../../../simulation/floorPlan';

export function addOfficeFloor(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  matFloor: THREE.MeshToonMaterial,
  root: THREE.Group,
  matPlinth: THREE.MeshToonMaterial,
  trackMat: <T extends THREE.Material>(m: T) => T,
  gradientMap: THREE.DataTexture,
) {
  // 1. Main isometric floor slab + obsidian plinth
  const floorGeo = trackGeo(new THREE.BoxGeometry(FLOOR_WIDTH, 0.45, FLOOR_DEPTH));
  const floorMesh = new THREE.Mesh(floorGeo, matFloor);
  floorMesh.position.set(0, -0.225, 0);
  floorMesh.receiveShadow = true;
  root.add(floorMesh);

  const plinthGeo = trackGeo(
    new THREE.BoxGeometry(FLOOR_WIDTH + 0.3, 0.24, FLOOR_DEPTH + 0.3),
  );
  const plinthMesh = new THREE.Mesh(plinthGeo, matPlinth);
  plinthMesh.position.set(0, -0.52, 0);
  root.add(plinthMesh);

  // 2. Zone floor pads
  for (const zone of OFFICE_ZONES) {
    if (zone.id === 'entrance_corridor') continue;
    const w = zone.bounds.maxX - zone.bounds.minX;
    const d = zone.bounds.maxZ - zone.bounds.minZ;
    const cx = (zone.bounds.minX + zone.bounds.maxX) / 2;
    const cz = (zone.bounds.minZ + zone.bounds.maxZ) / 2;

    const borderMat = trackMat(
      new THREE.MeshToonMaterial({
        color: zone.borderTint,
        gradientMap,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    const fillMat = trackMat(
      new THREE.MeshToonMaterial({
        color: zone.floorTint,
        gradientMap,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );

    const outer = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, 0.02, d)), borderMat);
    outer.position.set(cx, 0.01, cz);
    outer.receiveShadow = true;
    root.add(outer);

    const inner = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(Math.max(0.2, w - 0.16), 0.022, Math.max(0.2, d - 0.16))),
      fillMat,
    );
    inner.position.set(cx, 0.012, cz);
    inner.receiveShadow = true;
    root.add(inner);
  }
}
