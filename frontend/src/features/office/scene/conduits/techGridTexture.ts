import * as THREE from 'three';
import { GROUND_WIDTH, GROUND_DEPTH } from './dimensions';

export function createTechGridTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Titanium-Zinc studio floor canvas base
    ctx.fillStyle = '#121218';
    ctx.fillRect(0, 0, size, size);

    // Crisp architectural primary & sub-grid lines
    ctx.fillStyle = '#22232e';
    ctx.fillRect(0, 0, size, 2);
    ctx.fillRect(0, 0, 2, size);
    ctx.fillRect(0, size / 2, size, 1);
    ctx.fillRect(size / 2, 0, 1, size);

    // Micro-crosshairs at tile origin and center
    ctx.fillStyle = '#343646';
    const drawCrosshair = (cx: number, cy: number) => {
      ctx.fillRect((cx - 3 + size) % size, cy, 7, 1);
      ctx.fillRect(cx, (cy - 3 + size) % size, 1, 7);
    };
    drawCrosshair(1, 1);
    drawCrosshair(size / 2, size / 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(GROUND_WIDTH / 4, GROUND_DEPTH / 4);
  tex.needsUpdate = true;
  return tex;
}
