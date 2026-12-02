import * as THREE from 'three';
import type { OfficeSharedPalette } from '../paletteAndTextures';
import type { ResourceTracker } from '../resourceTracker';

export function addHoloGraphTable(
  parent: THREE.Object3D,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
  x: number,
  z: number,
  scale = 1,
): THREE.Group {
  const s = scale * 1.62;
  const group = new THREE.Group();
  group.position.set(x, 0, z);

  const base = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.85 * s, 0.95 * s, 0.26, 8)),
    palette.matFrameDark,
  );
  base.position.y = 0.13;
  base.castShadow = true;

  const column = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.52 * s, 0.64 * s, 0.56, 8)),
    palette.matChair,
  );
  column.position.y = 0.52;

  const deck = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.94 * s, 0.88 * s, 0.18, 8)),
    palette.matWallTrim,
  );
  deck.position.y = 0.88;
  deck.castShadow = true;

  const rim = new THREE.Mesh(
    tracker.trackGeo(new THREE.TorusGeometry(0.9 * s, 0.032, 6, 8)),
    palette.matTeal,
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.98;

  const lens = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.8 * s, 0.8 * s, 0.026, 8)),
    palette.matHoloGlass,
  );
  lens.position.y = 0.98;

  const cluster = new THREE.Group();
  cluster.position.y = 1.58;
  const nodeGeo = tracker.trackGeo(new THREE.OctahedronGeometry(1, 0));
  const nodes: readonly { pos: [number, number, number]; mat: THREE.Material; r: number }[] = [
    { pos: [0, 0.06, 0], mat: palette.matSky, r: 0.14 * s },
    { pos: [-0.46 * s, -0.1, 0.24 * s], mat: palette.matEmerald, r: 0.1 * s },
    { pos: [0.48 * s, -0.04, -0.2 * s], mat: palette.matAmber, r: 0.1 * s },
    { pos: [-0.28 * s, 0.24, -0.28 * s], mat: palette.matTeal, r: 0.09 * s },
    { pos: [0.32 * s, 0.22, 0.28 * s], mat: palette.matRose, r: 0.105 * s },
  ];
  for (const n of nodes) {
    const m = new THREE.Mesh(nodeGeo, n.mat);
    m.position.set(n.pos[0], n.pos[1], n.pos[2]);
    m.scale.setScalar(n.r);
    cluster.add(m);
  }
  const up = new THREE.Vector3(0, 1, 0);
  const edges: readonly [number, number][] = [
    [0, 1],
    [0, 2],
    [0, 3],
    [0, 4],
    [1, 3],
    [2, 4],
  ];
  for (const [aIdx, bIdx] of edges) {
    const pA = new THREE.Vector3(...nodes[aIdx]!.pos);
    const pB = new THREE.Vector3(...nodes[bIdx]!.pos);
    const dir = pB.clone().sub(pA);
    const edge = new THREE.Mesh(
      tracker.trackGeo(new THREE.CylinderGeometry(0.028, 0.028, dir.length(), 6)),
      palette.matTeal,
    );
    edge.position.copy(pA).addScaledVector(dir, 0.5);
    edge.quaternion.setFromUnitVectors(up, dir.normalize());
    cluster.add(edge);
  }

  group.add(base, column, deck, rim, lens, cluster);
  parent.add(group);
  return cluster;
}
