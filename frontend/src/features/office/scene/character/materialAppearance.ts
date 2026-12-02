import * as THREE from 'three';
import { applyStatusMaterialEffect } from '../../behavior';
import type { WorkerStatus } from '../../model/types';

export function applyCharacterMaterialAppearance(
  bodyMaterials: THREE.MeshToonMaterial[],
  glbMaterials: THREE.Material[],
  isHologram: boolean,
  holoBaseMat: THREE.MeshBasicMaterial,
  holoAccentHex: string,
  holoOrbitMat: THREE.MeshBasicMaterial,
  holoBaseRing: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>,
  holoOrbitHalo: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>,
  shadowMat: THREE.MeshBasicMaterial,
  bodyScaleGroup: THREE.Group,
  currentStatus: WorkerStatus,
) {
  const allMats: THREE.Material[] = [...bodyMaterials, ...glbMaterials];
  if (isHologram) {
    holoBaseMat.color.set(holoAccentHex);
    holoOrbitMat.color.set(holoAccentHex);
    holoBaseRing.visible = true;
    holoOrbitHalo.visible = true;
    shadowMat.opacity = 0.18;

    for (const mat of allMats) {
      mat.transparent = true;
      mat.opacity = 0.48;
      mat.depthWrite = false;
      if ('emissive' in mat && mat.emissive instanceof THREE.Color) {
        mat.emissive.set(holoAccentHex);
        if ('emissiveIntensity' in mat) {
          (mat as THREE.MeshToonMaterial).emissiveIntensity = 0.42;
        }
      }
      mat.needsUpdate = true;
    }
  } else {
    holoBaseRing.visible = false;
    holoOrbitHalo.visible = false;
    shadowMat.opacity = 0.42;
    bodyScaleGroup.position.y = 0;

    for (const mat of allMats) {
      mat.depthWrite = true;
      if ('emissive' in mat && mat.emissive instanceof THREE.Color) {
        mat.emissive.setHex(0x000000);
        if ('emissiveIntensity' in mat) {
          (mat as THREE.MeshToonMaterial).emissiveIntensity = 0;
        }
      }
      mat.needsUpdate = true;
    }
    applyStatusMaterialEffect(allMats, currentStatus);
  }
}
