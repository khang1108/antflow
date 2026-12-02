import * as THREE from 'three';

export function createWorktreeDiffTexture(): THREE.CanvasTexture {
  const w = 32;
  const h = 20;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#101016';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#272836';
    ctx.fillRect(1, 1, w - 2, 3);
    ctx.fillStyle = '#34d399';
    ctx.fillRect(2, 2, 5, 1);

    // Diff lines: red deletions & emerald additions
    ctx.fillStyle = '#525466';
    ctx.fillRect(2, 6, 12, 1);
    ctx.fillStyle = '#fb7185';
    ctx.fillRect(2, 8, 22, 2);
    ctx.fillStyle = '#34d399';
    ctx.fillRect(2, 11, 25, 2);
    ctx.fillStyle = '#34d399';
    ctx.fillRect(2, 14, 18, 2);
    ctx.fillStyle = '#e4e4e7';
    ctx.fillRect(2, 17, 14, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

export function createCanaryGateTexture(): THREE.CanvasTexture {
  const w = 32;
  const h = 20;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#101016';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#272836';
    ctx.fillRect(1, 1, w - 2, 3);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(2, 2, 8, 1);

    // 7 Trust Gate indicator rows
    for (let i = 0; i < 7; i++) {
      ctx.fillStyle = i < 5 ? '#34d399' : '#fbbf24';
      ctx.fillRect(3, 5 + i * 2, 2, 1);
      ctx.fillStyle = i < 5 ? '#e4e4e7' : '#a1a1aa';
      ctx.fillRect(7, 5 + i * 2, 12 - (i % 3) * 2, 1);
    }

    // Canary split sparkline on right
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(22, 12, 2, 5);
    ctx.fillRect(25, 9, 2, 8);
    ctx.fillStyle = '#34d399';
    ctx.fillRect(28, 7, 2, 10);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}
