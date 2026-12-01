import type * as THREE from 'three';

export interface ResourceTracker {
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T;
  trackMat: <T extends THREE.Material>(m: T) => T;
  trackTex: <T extends THREE.Texture>(t: T) => T;
  dispose: () => void;
}

export function createResourceTracker(): ResourceTracker {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  return {
    trackGeo: (g) => {
      geometries.push(g);
      return g;
    },
    trackMat: (m) => {
      materials.push(m);
      return m;
    },
    trackTex: (t) => {
      textures.push(t);
      return t;
    },
    dispose: () => {
      for (const geo of geometries) geo.dispose();
      for (const mat of materials) mat.dispose();
      for (const tex of textures) tex.dispose();
      geometries.length = 0;
      materials.length = 0;
      textures.length = 0;
    },
  };
}
