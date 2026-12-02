import * as THREE from 'three';

export function createNightWindowTexture(variantIndex = 0): THREE.CanvasTexture {
  const w = 64;
  const h = 28;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Deep studio night sky
    ctx.fillStyle = '#0d0d12';
    ctx.fillRect(0, 0, w, h);

    // Subtle charcoal horizon band
    ctx.fillStyle = '#1c1c26';
    ctx.fillRect(0, 14, w, 14);

    // Crisp pixel stars
    ctx.fillStyle = '#e4e4e7';
    const starCoords: readonly [number, number][] = [
      [5, 4],
      [14, 7],
      [23, 3],
      [35, 6],
      [48, 4],
      [57, 8],
      [30, 10],
    ];
    for (const [sx, sy] of starCoords) {
      ctx.fillRect((sx + variantIndex * 7) % (w - 2), sy, 1, 1);
    }

    // Soft warm ivory crescent moon on center window
    if (variantIndex === 1) {
      ctx.fillStyle = '#fef3c7';
      ctx.fillRect(42, 3, 4, 5);
      ctx.fillStyle = '#0d0d12';
      ctx.fillRect(44, 4, 3, 3);
    }

    // Distant titanium-zinc skyline silhouettes
    ctx.fillStyle = '#2c2e3a';
    const buildings: readonly [number, number, number][] = [
      [2, 16, 12],
      [11, 12, 16],
      [20, 15, 13],
      [31, 10, 18],
      [41, 14, 14],
      [51, 11, 17],
    ];
    for (const [bx, by, bh] of buildings) {
      ctx.fillRect(bx, by, 8, bh);
      // Warm amber and crisp silver/sky lit office windows
      ctx.fillStyle = bx % 2 === 0 ? '#fbbf24' : '#e4e4e7';
      ctx.fillRect(bx + 2, by + 2, 1, 1);
      ctx.fillRect(bx + 5, by + 4, 1, 1);
      if (bh > 13) {
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(bx + 2, by + 7, 1, 1);
      }
      ctx.fillStyle = '#2c2e3a';
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}
