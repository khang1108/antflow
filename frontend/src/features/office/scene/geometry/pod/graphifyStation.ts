import * as THREE from 'three';

export function addPodGraphifyStation(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  matChassis: THREE.MeshToonMaterial,
  matHardware: THREE.MeshToonMaterial,
  matTrim: THREE.MeshToonMaterial,
  matSky: THREE.MeshBasicMaterial,
  matHoloGlass: THREE.MeshBasicMaterial,
  matEmerald: THREE.MeshBasicMaterial,
  matAmber: THREE.MeshBasicMaterial,
  matPlatinum: THREE.MeshBasicMaterial,
  matRose: THREE.MeshBasicMaterial,
  root: THREE.Group,
  buildPodOperatorPad: (x: number, z: number, rotationY: number, accentMat: THREE.Material, withChair?: boolean) => void,
) {
  // Station 1: pod-graphify (0, 0, -0.5) + central octagonal holo-table at (0, 0, -2.3)
  // Strictly contained within pod-center-holo obstacle [-1.5..1.5] x [-3.1..-1.5]
  const holoGroup = new THREE.Group();
  holoGroup.position.set(0, 0, -2.3);

  const holoBase = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.74, 0.82, 0.18, 8)),
    matChassis,
  );
  holoBase.position.y = 0.09;
  holoBase.scale.set(1.45, 1, 0.92);
  holoBase.castShadow = true;

  const holoColumn = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.46, 0.56, 0.44, 8)),
    matHardware,
  );
  holoColumn.position.y = 0.4;
  holoColumn.scale.set(1.35, 1, 0.88);
  holoColumn.castShadow = true;

  const holoDeck = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.76, 0.72, 0.14, 8)),
    matTrim,
  );
  holoDeck.position.y = 0.69;
  holoDeck.scale.set(1.48, 1, 0.94);
  holoDeck.castShadow = true;

  const holoRim = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.74, 0.02, 6, 8)),
    matSky,
  );
  holoRim.rotation.x = Math.PI / 2;
  holoRim.position.y = 0.77;
  holoRim.scale.set(1.45, 0.92, 1);

  const holoLens = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.64, 0.64, 0.02, 8)),
    matHoloGlass,
  );
  holoLens.position.y = 0.77;
  holoLens.scale.set(1.42, 1, 0.88);

  // Floating topological graph nodes & edges core
  const holoNodes: readonly { pos: [number, number, number]; mat: THREE.Material; size: number }[] = [
    { pos: [0, 1.38, 0], mat: matSky, size: 0.13 },
    { pos: [-0.52, 1.18, 0.22], mat: matEmerald, size: 0.095 },
    { pos: [0.54, 1.24, -0.18], mat: matAmber, size: 0.095 },
    { pos: [-0.36, 1.56, -0.24], mat: matPlatinum, size: 0.085 },
    { pos: [0.42, 1.52, 0.26], mat: matRose, size: 0.1 },
    { pos: [0, 1.12, 0.34], mat: matSky, size: 0.08 },
  ];
  const nodeGeoCache = trackGeo(new THREE.OctahedronGeometry(1, 0));
  for (const node of holoNodes) {
    const mesh = new THREE.Mesh(nodeGeoCache, node.mat);
    mesh.position.set(node.pos[0], node.pos[1], node.pos[2]);
    mesh.scale.setScalar(node.size);
    holoGroup.add(mesh);
  }
  const edgePairs: readonly [number, number][] = [
    [0, 1],
    [0, 2],
    [0, 3],
    [0, 4],
    [0, 5],
    [1, 3],
    [2, 4],
    [1, 5],
  ];
  const upAxis = new THREE.Vector3(0, 1, 0);
  for (const [aIdx, bIdx] of edgePairs) {
    const pA = new THREE.Vector3(...holoNodes[aIdx]!.pos);
    const pB = new THREE.Vector3(...holoNodes[bIdx]!.pos);
    const dir = pB.clone().sub(pA);
    const len = dir.length();
    const edgeMesh = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.013, 0.013, len, 6)),
      matSky,
    );
    edgeMesh.position.copy(pA).addScaledVector(dir, 0.5);
    edgeMesh.quaternion.setFromUnitVectors(upAxis, dir.normalize());
    holoGroup.add(edgeMesh);
  }
  holoGroup.add(holoBase, holoColumn, holoDeck, holoRim, holoLens);
  root.add(holoGroup);

  // Standing reader pad at pod-graphify (0, 0, -0.5)
  buildPodOperatorPad(0, -0.5, 0, matSky, false);
}
