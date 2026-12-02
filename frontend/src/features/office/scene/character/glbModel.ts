import * as THREE from 'three';
import { type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { applyRetroTextureFilter } from './pixelFace';

export function prepareCharacterGlb(
  gltf: GLTF,
  castShadows: boolean,
  glbMaterials: THREE.Material[],
) {
  const cloned = cloneSkinned(gltf.scene);
  applyRetroTextureFilter(cloned, castShadows);
  cloned.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const mats = Array.isArray(node.material) ? node.material : [node.material];
    for (const mat of mats) {
      if (mat && !glbMaterials.includes(mat)) {
        glbMaterials.push(mat);
      }
    }
  });

  cloned.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(cloned);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const height = Math.max(0.1, size.y);
  const uniformScale = 1.24 / height;
  cloned.scale.setScalar(uniformScale);
  cloned.position.set(
    -center.x * uniformScale,
    -box.min.y * uniformScale,
    -center.z * uniformScale,
  );

  return { cloned };
}
