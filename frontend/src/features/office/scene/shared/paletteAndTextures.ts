import * as THREE from 'three';
import type { ResourceTracker } from './resourceTracker';

export const CAMPUS_BACKGROUND = '#0d0d12';

function finalizePixelTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.needsUpdate = true;
    return tex as unknown as THREE.CanvasTexture;
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  tex.needsUpdate = true;
  return tex;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D | null] {
  if (typeof document === 'undefined') {
    return [{ width: w, height: h } as HTMLCanvasElement, null];
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return [canvas, canvas.getContext('2d')];
}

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

export function createScreenTexture(
  variant:
    | 'code'
    | 'diff'
    | 'radar'
    | 'kanban'
    | 'docker'
    | 'scoreboard'
    | 'pr_launch'
    | 'arcade',
): THREE.CanvasTexture {
  const w = 48;
  const h = 28;
  const [canvas, ctx] = makeCanvas(w, h);
  if (ctx) {
    ctx.fillStyle = '#101016';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#262733';
    ctx.fillRect(1, 1, w - 2, 4);

    if (variant === 'code') {
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(3, 2, 4, 2);
      ctx.fillStyle = '#34d399';
      ctx.fillRect(9, 2, 4, 2);
      const lines = [
        [7, 18, '#38bdf8'],
        [10, 28, '#e4e4e7'],
        [13, 22, '#34d399'],
        [16, 30, '#fbbf24'],
        [19, 16, '#a1a1aa'],
        [22, 24, '#38bdf8'],
      ] as const;
      for (const [y, len, color] of lines) {
        ctx.fillStyle = '#525466';
        ctx.fillRect(3, y, 2, 1);
        ctx.fillStyle = color;
        ctx.fillRect(7, y, len, 1);
      }
    } else if (variant === 'diff') {
      ctx.fillStyle = '#34d399';
      ctx.fillRect(3, 2, 7, 2);
      ctx.fillStyle = '#fb7185';
      ctx.fillRect(3, 8, 28, 2);
      ctx.fillRect(3, 11, 20, 2);
      ctx.fillStyle = '#34d399';
      ctx.fillRect(3, 15, 34, 2);
      ctx.fillRect(3, 18, 26, 2);
      ctx.fillStyle = '#e4e4e7';
      ctx.fillRect(3, 22, 18, 2);
    } else if (variant === 'radar') {
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(3, 2, 8, 2);
      // Concentric square radar rings & blips
      ctx.strokeStyle = '#1f536e';
      ctx.lineWidth = 1;
      ctx.strokeRect(6, 7, 18, 18);
      ctx.strokeRect(10, 11, 10, 10);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(14, 15, 2, 2);
      ctx.fillStyle = '#fb7185';
      ctx.fillRect(19, 10, 2, 2);
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(9, 20, 2, 2);
      // Right-hand feed bars
      for (let i = 0; i < 5; i++) {
        ctx.fillStyle = i === 0 ? '#fb7185' : i < 3 ? '#fbbf24' : '#38bdf8';
        ctx.fillRect(28, 8 + i * 4, 15 - i * 2, 2);
      }
    } else if (variant === 'kanban') {
      ctx.fillStyle = '#e4e4e7';
      ctx.fillRect(3, 2, 10, 2);
      const cols = [
        { x: 3, color: '#fb7185', cards: 3 },
        { x: 18, color: '#fbbf24', cards: 2 },
        { x: 33, color: '#34d399', cards: 3 },
      ];
      for (const col of cols) {
        ctx.fillStyle = '#1c1d27';
        ctx.fillRect(col.x, 7, 12, 19);
        for (let c = 0; c < col.cards; c++) {
          ctx.fillStyle = col.color;
          ctx.fillRect(col.x + 2, 9 + c * 5, 8, 3);
        }
      }
    } else if (variant === 'docker') {
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(3, 2, 9, 2);
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(38, 2, 6, 2);
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = '#1c1d27';
        ctx.fillRect(3, 7 + i * 5, 42, 4);
        ctx.fillStyle = i === 3 ? '#34d399' : '#38bdf8';
        ctx.fillRect(4, 8 + i * 5, 16 + i * 6, 2);
      }
    } else if (variant === 'scoreboard') {
      ctx.fillStyle = '#fb7185';
      ctx.fillRect(3, 2, 10, 2);
      ctx.fillStyle = '#e4e4e7';
      ctx.fillRect(20, 2, 8, 2);
      ctx.fillStyle = '#34d399';
      ctx.fillRect(35, 2, 10, 2);
      // Red vs Blue score columns + G1-G7 center strip
      ctx.fillStyle = '#fb7185';
      ctx.fillRect(4, 9, 10, 12);
      ctx.fillStyle = '#34d399';
      ctx.fillRect(34, 9, 10, 12);
      for (let g = 0; g < 7; g++) {
        ctx.fillStyle = g < 6 ? '#34d399' : '#fbbf24';
        ctx.fillRect(19, 7 + g * 3, 10, 2);
      }
    } else if (variant === 'pr_launch') {
      ctx.fillStyle = '#34d399';
      ctx.fillRect(3, 2, 12, 2);
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(34, 2, 10, 2);
      // PR card + TT-77 seal
      ctx.fillStyle = '#1c1d27';
      ctx.fillRect(3, 7, 26, 18);
      ctx.fillStyle = '#34d399';
      ctx.fillRect(5, 9, 18, 2);
      ctx.fillStyle = '#e4e4e7';
      ctx.fillRect(5, 13, 20, 2);
      ctx.fillRect(5, 17, 14, 2);
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(32, 9, 12, 12);
      ctx.fillStyle = '#101016';
      ctx.fillRect(35, 12, 6, 6);
    } else {
      // 16-bit Retro Arcade pixel space shooter
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(3, 2, 10, 2);
      ctx.fillStyle = '#fb7185';
      for (const ax of [8, 16, 24, 32, 40]) {
        ctx.fillRect(ax - 2, 8, 4, 3);
      }
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(22, 21, 5, 3);
      ctx.fillRect(24, 19, 1, 2);
      ctx.fillStyle = '#34d399';
      ctx.fillRect(24, 13, 1, 4);
    }
  }
  return finalizePixelTexture(canvas);
}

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

export interface OfficeSharedPalette {
  matPlinth: THREE.MeshToonMaterial;
  matPedestalTop: THREE.MeshToonMaterial;
  matPedestalSide: THREE.MeshToonMaterial;
  matWall: THREE.MeshToonMaterial;
  matWallTrim: THREE.MeshToonMaterial;
  matWallCove: THREE.MeshBasicMaterial;
  matDeskTop: THREE.MeshToonMaterial;
  matDeskPad: THREE.MeshToonMaterial;
  matChair: THREE.MeshToonMaterial;
  matChairWarm: THREE.MeshToonMaterial;
  matSofa: THREE.MeshToonMaterial;
  matSofaCushion: THREE.MeshToonMaterial;
  matFrameDark: THREE.MeshToonMaterial;
  matMonitorBody: THREE.MeshToonMaterial;
  matPlanter: THREE.MeshToonMaterial;
  matFoliage: THREE.MeshToonMaterial;
  matContainerSky: THREE.MeshToonMaterial;
  matContainerEmerald: THREE.MeshToonMaterial;
  matPingPongTop: THREE.MeshToonMaterial;
  matLampShade: THREE.MeshBasicMaterial;
  matSky: THREE.MeshBasicMaterial;
  matEmerald: THREE.MeshBasicMaterial;
  matAmber: THREE.MeshBasicMaterial;
  matRose: THREE.MeshBasicMaterial;
  matTeal: THREE.MeshBasicMaterial;
  matPlatinum: THREE.MeshBasicMaterial;
  matGlass: THREE.MeshToonMaterial;
  matShieldGlass: THREE.MeshBasicMaterial;
  matHoloGlass: THREE.MeshBasicMaterial;
  matFloorSlate: THREE.MeshToonMaterial;
  matFloorLounge: THREE.MeshToonMaterial;
  matScreenCode: THREE.MeshBasicMaterial;
  matScreenDiff: THREE.MeshBasicMaterial;
  matScreenRadar: THREE.MeshBasicMaterial;
  matScreenKanban: THREE.MeshBasicMaterial;
  matScreenDocker: THREE.MeshBasicMaterial;
  matScreenScoreboard: THREE.MeshBasicMaterial;
  matScreenPrLaunch: THREE.MeshBasicMaterial;
  matScreenArcade: THREE.MeshBasicMaterial;
  matWhiteboard: THREE.MeshBasicMaterial;
  matWindows: THREE.MeshBasicMaterial[];
}

export function createOfficeSharedPalette(
  gradientMap: THREE.DataTexture,
  tracker: ResourceTracker,
): OfficeSharedPalette {
  const toon = (color: string, extra?: THREE.MeshToonMaterialParameters) =>
    tracker.trackMat(new THREE.MeshToonMaterial({ color, gradientMap, ...extra }));
  const basic = (color: string, extra?: THREE.MeshBasicMaterialParameters) =>
    tracker.trackMat(new THREE.MeshBasicMaterial({ color, ...extra }));

  const floorSlateTex = tracker.trackTex(createSlateFloorTexture(8, 6));
  const floorLoungeTex = tracker.trackTex(createLoungeFloorTexture(8, 6));

  return {
    matPlinth: toon('#1d1e27'),
    matPedestalTop: toon('#272834'),
    matPedestalSide: toon('#1c1d26'),
    matWall: toon('#3b3d4c'),
    matWallTrim: toon('#787a8c'),
    matWallCove: basic('#b4b6c4'),
    matDeskTop: toon('#505264'),
    matDeskPad: toon('#292b36'),
    matChair: toon('#393b4b'),
    matChairWarm: toon('#4b4244'),
    matSofa: toon('#424556'),
    matSofaCushion: toon('#56596e'),
    matFrameDark: toon('#262834'),
    matMonitorBody: toon('#23242e'),
    matPlanter: toon('#323442'),
    matFoliage: toon('#1f7a5c'),
    matContainerSky: toon('#234e6b'),
    matContainerEmerald: toon('#1d5444'),
    matPingPongTop: toon('#215748'),
    matLampShade: basic('#fef3c7'),
    matSky: basic('#38bdf8'),
    matEmerald: basic('#34d399'),
    matAmber: basic('#fbbf24'),
    matRose: basic('#fb7185'),
    matTeal: basic('#2dd4bf'),
    matPlatinum: basic('#e4e4e7'),
    matGlass: toon('#f4f4f5', { transparent: true, opacity: 0.25 }),
    matShieldGlass: basic('#fbbf24', { transparent: true, opacity: 0.24, side: THREE.DoubleSide }),
    matHoloGlass: basic('#38bdf8', { transparent: true, opacity: 0.24, side: THREE.DoubleSide }),
    matFloorSlate: tracker.trackMat(
      new THREE.MeshToonMaterial({ map: floorSlateTex, color: 0xffffff, gradientMap }),
    ),
    matFloorLounge: tracker.trackMat(
      new THREE.MeshToonMaterial({ map: floorLoungeTex, color: 0xffffff, gradientMap }),
    ),
    matScreenCode: tracker.trackMat(
      new THREE.MeshBasicMaterial({ map: tracker.trackTex(createScreenTexture('code')) }),
    ),
    matScreenDiff: tracker.trackMat(
      new THREE.MeshBasicMaterial({ map: tracker.trackTex(createScreenTexture('diff')) }),
    ),
    matScreenRadar: tracker.trackMat(
      new THREE.MeshBasicMaterial({ map: tracker.trackTex(createScreenTexture('radar')) }),
    ),
    matScreenKanban: tracker.trackMat(
      new THREE.MeshBasicMaterial({ map: tracker.trackTex(createScreenTexture('kanban')) }),
    ),
    matScreenDocker: tracker.trackMat(
      new THREE.MeshBasicMaterial({ map: tracker.trackTex(createScreenTexture('docker')) }),
    ),
    matScreenScoreboard: tracker.trackMat(
      new THREE.MeshBasicMaterial({ map: tracker.trackTex(createScreenTexture('scoreboard')) }),
    ),
    matScreenPrLaunch: tracker.trackMat(
      new THREE.MeshBasicMaterial({ map: tracker.trackTex(createScreenTexture('pr_launch')) }),
    ),
    matScreenArcade: tracker.trackMat(
      new THREE.MeshBasicMaterial({ map: tracker.trackTex(createScreenTexture('arcade')) }),
    ),
    matWhiteboard: tracker.trackMat(
      new THREE.MeshBasicMaterial({ map: tracker.trackTex(createWhiteboardTexture()) }),
    ),
    matWindows: [0, 1, 2].map((idx) =>
      tracker.trackMat(
        new THREE.MeshBasicMaterial({
          map: tracker.trackTex(createWindowSkylineTexture(idx)),
        }),
      ),
    ),
  };
}
