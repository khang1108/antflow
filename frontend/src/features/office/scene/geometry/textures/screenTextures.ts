import * as THREE from 'three';

export function createPixelScreenTexture(
  variant: 'code' | 'chart' | 'review',
): THREE.CanvasTexture {
  const w = 32;
  const h = 20;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#101016';
    ctx.fillRect(0, 0, w, h);

    // Header bar
    ctx.fillStyle = '#272834';
    ctx.fillRect(1, 1, w - 2, 3);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(2, 2, 2, 1);
    ctx.fillStyle = '#34d399';
    ctx.fillRect(5, 2, 2, 1);

    if (variant === 'code') {
      const lines = [
        { y: 6, len: 14, color: '#38bdf8' },
        { y: 8, len: 20, color: '#e4e4e7' },
        { y: 10, len: 12, color: '#f4f4f5' },
        { y: 12, len: 18, color: '#34d399' },
        { y: 14, len: 9, color: '#fbbf24' },
        { y: 16, len: 16, color: '#a1a1aa' },
      ];
      for (const line of lines) {
        ctx.fillStyle = '#525466';
        ctx.fillRect(2, line.y, 2, 1);
        ctx.fillStyle = line.color;
        ctx.fillRect(6, line.y, line.len, 1);
      }
    } else if (variant === 'chart') {
      ctx.fillStyle = '#f4f4f5';
      ctx.fillRect(3, 6, 8, 2);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(4, 13, 4, 4);
      ctx.fillStyle = '#a1a1aa';
      ctx.fillRect(10, 10, 4, 7);
      ctx.fillStyle = '#34d399';
      ctx.fillRect(16, 8, 4, 9);
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(22, 11, 4, 6);
    } else {
      ctx.fillStyle = '#34d399';
      ctx.fillRect(3, 6, 12, 2);
      ctx.fillStyle = '#34d399';
      ctx.fillRect(3, 9, 18, 2);
      ctx.fillStyle = '#fb7185';
      ctx.fillRect(3, 12, 10, 2);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(21, 6, 8, 6);
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(22, 14, 6, 3);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

export function createPixelWhiteboardTexture(): THREE.CanvasTexture {
  const w = 48;
  const h = 32;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Titanium-zinc dark glassboard surface with luminous topology nodes
    ctx.fillStyle = '#242530';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#525466';
    ctx.fillRect(0, 0, w, 1);
    ctx.fillRect(0, h - 1, w, 1);

    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(4, 5, 11, 7);
    ctx.fillStyle = '#e4e4e7';
    ctx.fillRect(20, 5, 11, 7);
    ctx.fillStyle = '#34d399';
    ctx.fillRect(35, 14, 9, 8);
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(12, 20, 16, 7);

    // Connector arrows
    ctx.fillStyle = '#a1a1aa';
    ctx.fillRect(15, 8, 5, 1);
    ctx.fillRect(31, 8, 6, 1);
    ctx.fillRect(37, 8, 1, 6);
    ctx.fillRect(9, 12, 1, 11);
    ctx.fillRect(9, 23, 3, 1);
    ctx.fillRect(28, 23, 9, 1);
    ctx.fillRect(39, 22, 1, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}
