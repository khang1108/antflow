import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ResourceTracker } from './resourceTracker';

export interface StaticBakeStats {
  sourceMeshCount: number;
  mergedMeshCount: number;
}

interface StaticBucket {
  material: THREE.Material;
  castShadow: boolean;
  receiveShadow: boolean;
  geometries: THREE.BufferGeometry[];
}

function normalizeForMerge(
  source: THREE.BufferGeometry,
  worldMatrix: THREE.Matrix4,
): THREE.BufferGeometry | null {
  const posAttr = source.getAttribute('position');
  if (!posAttr || posAttr.count === 0) return null;

  const geo = source.index ? source.toNonIndexed() : source.clone();
  geo.applyMatrix4(worldMatrix);

  const pos = geo.getAttribute('position');
  if (!geo.getAttribute('normal')) {
    geo.computeVertexNormals();
  }
  const uv = geo.getAttribute('uv');
  if (!uv || uv.itemSize !== 2) {
    geo.setAttribute(
      'uv',
      new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2),
    );
  }

  for (const attrName of Object.keys(geo.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
      geo.deleteAttribute(attrName);
    }
  }
  geo.morphAttributes = {};
  geo.clearGroups();
  return geo;
}

function isInsideDynamicSubtree(
  node: THREE.Object3D,
  dynamicRoots: ReadonlySet<THREE.Object3D>,
): boolean {
  let cur: THREE.Object3D | null = node;
  while (cur) {
    if (dynamicRoots.has(cur)) return true;
    cur = cur.parent;
  }
  return false;
}

/**
 * Merges static meshes sharing the same material and shadow flags into single
 * world-baked BufferGeometries, freezes static transforms, and prunes empty groups.
 */
export function bakeStaticSceneMeshes(
  root: THREE.Group,
  dynamicRoots: ReadonlySet<THREE.Object3D>,
  tracker: ResourceTracker,
): StaticBakeStats {
  root.updateWorldMatrix(true, true);

  const staticMeshes: THREE.Mesh[] = [];
  const buckets = new Map<string, StaticBucket>();
  const matIds = new WeakMap<THREE.Material, number>();
  let nextMatId = 1;

  const visit = (node: THREE.Object3D) => {
    if (dynamicRoots.has(node)) return;
    if (node instanceof THREE.Mesh && !Array.isArray(node.material)) {
      staticMeshes.push(node);
      return;
    }
    for (const child of node.children) {
      visit(child);
    }
  };
  visit(root);

  for (const mesh of staticMeshes) {
    const material = mesh.material as THREE.Material;
    let matId = matIds.get(material);
    if (matId === undefined) {
      matId = nextMatId++;
      matIds.set(material, matId);
    }
    const shadowBits = (mesh.castShadow ? 2 : 0) | (mesh.receiveShadow ? 1 : 0);
    const key = `${matId}:${shadowBits}`;

    const normalized = normalizeForMerge(mesh.geometry, mesh.matrixWorld);
    if (!normalized) continue;

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        material,
        castShadow: mesh.castShadow,
        receiveShadow: mesh.receiveShadow,
        geometries: [],
      };
      buckets.set(key, bucket);
    }
    bucket.geometries.push(normalized);
  }

  for (const mesh of staticMeshes) {
    mesh.parent?.remove(mesh);
  }

  const bakedGroup = new THREE.Group();
  bakedGroup.name = 'BakedCampusStatic';
  bakedGroup.matrixAutoUpdate = false;
  bakedGroup.updateMatrix();

  let mergedMeshCount = 0;
  for (const bucket of buckets.values()) {
    if (bucket.geometries.length === 0) continue;

    let mergedGeo: THREE.BufferGeometry;
    if (bucket.geometries.length === 1) {
      mergedGeo = bucket.geometries[0]!;
    } else {
      const combined = mergeGeometries(bucket.geometries, false);
      for (const tempGeo of bucket.geometries) {
        tempGeo.dispose();
      }
      if (!combined) continue;
      mergedGeo = combined;
    }

    mergedGeo.computeBoundingSphere();
    tracker.trackGeo(mergedGeo);

    const bakedMesh = new THREE.Mesh(mergedGeo, bucket.material);
    bakedMesh.castShadow = bucket.castShadow;
    bakedMesh.receiveShadow = bucket.receiveShadow;
    bakedMesh.matrixAutoUpdate = false;
    bakedMesh.updateMatrix();
    bakedGroup.add(bakedMesh);
    mergedMeshCount++;
  }

  root.add(bakedGroup);

  // Prune empty static groups and freeze remaining static containers
  const pruneStatic = (node: THREE.Object3D): boolean => {
    if (node === bakedGroup || dynamicRoots.has(node)) return false;
    for (let i = node.children.length - 1; i >= 0; i--) {
      const child = node.children[i]!;
      if (pruneStatic(child)) {
        node.remove(child);
      }
    }
    if (
      node !== root &&
      node instanceof THREE.Group &&
      node.children.length === 0
    ) {
      return true;
    }
    if (!isInsideDynamicSubtree(node, dynamicRoots) && node !== root) {
      node.matrixAutoUpdate = false;
      node.updateMatrix();
    }
    return false;
  };
  pruneStatic(root);

  return {
    sourceMeshCount: staticMeshes.length,
    mergedMeshCount,
  };
}
