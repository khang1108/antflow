import * as THREE from 'three';

export function createToonGradientMap(): THREE.DataTexture {
  const steps = new Uint8Array([168, 218, 255]);
  const map = new THREE.DataTexture(steps, 3, 1, THREE.RedFormat);
  map.minFilter = THREE.NearestFilter;
  map.magFilter = THREE.NearestFilter;
  map.generateMipmaps = false;
  map.needsUpdate = true;
  return map;
}

export function createPixelFloorTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#252730';
    ctx.fillRect(0, 0, size, size);

    // Calm charcoal-slate 2x2 architectural checkerboard
    ctx.fillStyle = '#2b2d38';
    ctx.fillRect(0, 0, size / 2, size / 2);
    ctx.fillRect(size / 2, size / 2, size / 2, size / 2);

    // Crisp slate grout lines
    ctx.fillStyle = '#1b1c24';
    ctx.fillRect(0, 0, size, 2);
    ctx.fillRect(0, 0, 2, size);
    ctx.fillRect(0, size / 2, size, 1);
    ctx.fillRect(size / 2, 0, 1, size);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(13, 9);
  tex.needsUpdate = true;
  return tex;
}

export function createPodFloorTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#22242d';
    ctx.fillRect(0, 0, size, size);

    // Brushed charcoal-slate deck plates
    ctx.fillStyle = '#282a35';
    ctx.fillRect(3, 3, size - 6, size - 6);

    // Technical panel seams & subtle registration ticks
    ctx.fillStyle = '#191a22';
    ctx.fillRect(0, 0, size, 2);
    ctx.fillRect(0, 0, 2, size);
    ctx.fillRect(0, size / 2, size, 1);
    ctx.fillRect(size / 2, 0, 1, size);

    ctx.fillStyle = '#5c5e70';
    ctx.fillRect(4, 4, 4, 1);
    ctx.fillRect(4, 4, 1, 4);
    ctx.fillRect(size - 8, size - 5, 4, 1);
    ctx.fillRect(size - 5, size - 8, 1, 4);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(13, 9);
  tex.needsUpdate = true;
  return tex;
}
