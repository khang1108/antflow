import * as THREE from 'three';

export function createPodFloorTraces(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  root: THREE.Group,
  matTraceLine: THREE.MeshBasicMaterial,
) {
  // Flush floor bus traces radiating from central Graphify hub (0, -2.3)
  const addFloorTrace = (x1: number, z1: number, x2: number, z2: number, mat: THREE.Material) => {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const trace = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.08, 0.008, len)),
      mat,
    );
    trace.position.set((x1 + x2) / 2, 0.006, (z1 + z2) / 2);
    trace.rotation.y = Math.atan2(x2 - x1, z2 - z1);
    root.add(trace);
  };
  addFloorTrace(0, -2.3, -7.2, -4.2, matTraceLine);
  addFloorTrace(0, -2.3, 7.2, -4.2, matTraceLine);
  addFloorTrace(0, -2.3, 7.2, 4.2, matTraceLine);
  addFloorTrace(0, -2.3, -7.2, 4.2, matTraceLine);
  addFloorTrace(0, -2.3, 0, 4.2, matTraceLine);

  return { addFloorTrace };
}
