import * as THREE from 'three';

export function createPixelFaceTexture(skinColor: string, hairColor: string): THREE.CanvasTexture {
  const size = 16;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = skinColor;
    ctx.fillRect(0, 0, size, size);

    // Subtle hairline bang across forehead
    ctx.fillStyle = hairColor;
    ctx.fillRect(0, 0, size, 3);
    ctx.fillRect(0, 3, 2, 2);
    ctx.fillRect(size - 2, 3, 2, 2);

    // Crisp 16-bit eyes (carbon obsidian + 1px ivory highlight)
    ctx.fillStyle = '#18181b';
    ctx.fillRect(3, 6, 3, 4);
    ctx.fillRect(10, 6, 3, 4);
    ctx.fillStyle = '#f4f4f5';
    ctx.fillRect(3, 6, 1, 1);
    ctx.fillRect(10, 6, 1, 1);

    // Warm pixel cheek tint
    ctx.fillStyle = '#E69A8D';
    ctx.fillRect(2, 11, 2, 1);
    ctx.fillRect(12, 11, 2, 1);

    // Calm neutral expression
    ctx.fillStyle = '#8B5A4A';
    ctx.fillRect(6, 12, 4, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

export function applyRetroTextureFilter(object: THREE.Object3D, castShadows = true): void {
  object.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    node.castShadow = castShadows;
    node.receiveShadow = true;
    const mats = Array.isArray(node.material) ? node.material : [node.material];
    for (const mat of mats) {
      if (mat && 'map' in mat && mat.map instanceof THREE.Texture) {
        mat.map.minFilter = THREE.NearestFilter;
        mat.map.magFilter = THREE.NearestFilter;
        mat.map.needsUpdate = true;
      }
    }
  });
}
