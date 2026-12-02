import { createCharacterRuntime } from './character/runtime';
import { buildProceduralRig } from './character/proceduralRig';
import { createCharacterEffects } from './character/effects';
import { createCharacterMaterials } from './character/materials';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { type CharacterVisualPreset } from '../model/tokens';
import type { CharacterVisualInstance } from './character/types';

export type { CharacterVisualInstance } from './character/types';

export function createCharacterAdapter(gradientMap: THREE.DataTexture) {
  const glbCache = new Map<string, Promise<GLTF>>();
  const gltfLoader = new GLTFLoader();

  const loadCachedGlb = (url: string): Promise<GLTF> => {
    const existing = glbCache.get(url);
    if (existing) return existing;
    const promise = gltfLoader.loadAsync(url);
    glbCache.set(url, promise);
    return promise;
  };

  const spawn = (
    workerId: string,
    preset: CharacterVisualPreset,
    options?: { castShadows?: boolean },
  ): CharacterVisualInstance => {
    const castShadows = options?.castShadows ?? true;
    const root = new THREE.Group();
    root.name = `WorkerChar_${workerId}`;

    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    const textures: THREE.Texture[] = [];

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      geometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      materials.push(m);
      return m;
    };

    const { matOutfit, matAccent, matSkin, matHair, matFace, matDark, matPants, bodyMaterials } = createCharacterMaterials(trackMat, preset, gradientMap, textures);

    const effects = createCharacterEffects(trackMat, trackGeo, root);

    const rig = buildProceduralRig(
      effects.bodyScaleGroup,
      trackGeo,
      matOutfit,
      castShadows,
      matAccent,
      matSkin,
      matHair,
      matFace,
      preset,
      geometries,
      matDark,
      matPants,
    );

    // Dedicated invisible raycast proxy
    const pickProxy = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.46, 0.46, 1.48, 8)),
      trackMat(new THREE.MeshBasicMaterial({ visible: false })),
    );
    pickProxy.position.y = 0.74;
    pickProxy.visible = false;
    pickProxy.userData.workerId = workerId;
    root.add(pickProxy);

    return createCharacterRuntime(
      bodyMaterials,
      effects,
      preset,
      loadCachedGlb,
      castShadows,
      rig,
      root,
      pickProxy,
      geometries,
      materials,
      textures,
    );
  };

  return { spawn };
}
