import * as THREE from 'three';
import { makeCanvas, finalizePixelTexture } from './pixelCanvas';

export function createWhiteboardTexture(): THREE.CanvasTexture {
  const w = 48;
  const h = 32;
  const [canvas, ctx] = makeCanvas(w, h);
  if (ctx) {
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

    ctx.fillStyle = '#a1a1aa';
    ctx.fillRect(15, 8, 5, 1);
    ctx.fillRect(31, 8, 6, 1);
    ctx.fillRect(37, 8, 1, 6);
    ctx.fillRect(9, 12, 1, 11);
    ctx.fillRect(9, 23, 3, 1);
    ctx.fillRect(28, 23, 9, 1);
    ctx.fillRect(39, 22, 1, 2);
  }
  return finalizePixelTexture(canvas);
}

export function createWindowSkylineTexture(variantIndex = 0): THREE.CanvasTexture {
  const w = 64;
  const h = 28;
  const [canvas, ctx] = makeCanvas(w, h);
  if (ctx) {
    ctx.fillStyle = '#0d0d12';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1c1c26';
    ctx.fillRect(0, 14, w, 14);
    ctx.fillStyle = '#e4e4e7';
    const starCoords: readonly [number, number][] = [
      [5, 4],
      [14, 7],
      [23, 3],
      [35, 6],
      [48, 4],
      [57, 8],
    ];
    for (const [sx, sy] of starCoords) {
      ctx.fillRect((sx + variantIndex * 9) % (w - 2), sy, 1, 1);
    }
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
      ctx.fillStyle = bx % 2 === 0 ? '#fbbf24' : '#e4e4e7';
      ctx.fillRect(bx + 2, by + 2, 1, 1);
      ctx.fillRect(bx + 5, by + 4, 1, 1);
      ctx.fillStyle = '#2c2e3a';
    }
  }
  return finalizePixelTexture(canvas);
}
