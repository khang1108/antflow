import * as THREE from 'three';
import { makeCanvas, finalizePixelTexture } from './pixelCanvas';

export function createGroundGridTexture(width: number, depth: number): THREE.CanvasTexture {
  const size = 128;
  const [canvas, ctx] = makeCanvas(size, size);
  if (ctx) {
    ctx.fillStyle = '#111117';
    ctx.fillRect(0, 0, size, size);

    ctx.fillStyle = '#20212b';
    ctx.fillRect(0, 0, size, 2);
    ctx.fillRect(0, 0, 2, size);
    ctx.fillRect(0, size / 2, size, 1);
    ctx.fillRect(size / 2, 0, 1, size);

    ctx.fillStyle = '#333544';
    const drawCross = (cx: number, cy: number) => {
      ctx.fillRect((cx - 3 + size) % size, cy, 7, 1);
      ctx.fillRect(cx, (cy - 3 + size) % size, 1, 7);
    };
    drawCross(1, 1);
    drawCross(size / 2, size / 2);
  }
  return finalizePixelTexture(canvas, width / 4, depth / 4);
}

export function createSlateFloorTexture(repeatX = 10, repeatY = 7): THREE.CanvasTexture {
  const size = 64;
  const [canvas, ctx] = makeCanvas(size, size);
  if (ctx) {
    ctx.fillStyle = '#242630';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#2a2c37';
    ctx.fillRect(0, 0, size / 2, size / 2);
    ctx.fillRect(size / 2, size / 2, size / 2, size / 2);
    ctx.fillStyle = '#191b23';
    ctx.fillRect(0, 0, size, 2);
    ctx.fillRect(0, 0, 2, size);
    ctx.fillRect(0, size / 2, size, 1);
    ctx.fillRect(size / 2, 0, 1, size);
  }
  return finalizePixelTexture(canvas, repeatX, repeatY);
}

export function createLoungeFloorTexture(repeatX = 10, repeatY = 7): THREE.CanvasTexture {
  const size = 64;
  const [canvas, ctx] = makeCanvas(size, size);
  if (ctx) {
    ctx.fillStyle = '#2c2623';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#352d29';
    for (let y = 0; y < size; y += 16) {
      ctx.fillRect(y % 32 === 0 ? 0 : 16, y + 1, 30, 14);
      ctx.fillRect(y % 32 === 0 ? 32 : 48, y + 1, 30, 14);
    }
    ctx.fillStyle = '#1f1a18';
    for (let y = 0; y < size; y += 16) {
      ctx.fillRect(0, y, size, 1);
    }
  }
  return finalizePixelTexture(canvas, repeatX, repeatY);
}
