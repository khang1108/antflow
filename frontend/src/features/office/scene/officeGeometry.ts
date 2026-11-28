import * as THREE from 'three';
import {
  FLOOR_DEPTH,
  FLOOR_WIDTH,
  OFFICE_ANCHORS_BY_ID,
  OFFICE_ZONES,
  WORKSTATION_PAIRS,
} from '../simulation/floorPlan';
import { OFFICE_TOKENS } from '../model/tokens';

const STUDIO_BACKGROUND = '#0d0d12';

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

function createPodDiagnosticsTexture(
  languageAccent: string,
  statusAccent: string,
): THREE.CanvasTexture {
  const w = 64;
  const h = 24;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#101016';
    ctx.fillRect(0, 0, w, h);

    // Header chrome + language badge + status indicator
    ctx.fillStyle = '#272836';
    ctx.fillRect(1, 1, w - 2, 4);
    ctx.fillStyle = languageAccent;
    ctx.fillRect(3, 2, 8, 2);
    ctx.fillStyle = '#e4e4e7';
    ctx.fillRect(13, 2, 14, 2);
    ctx.fillStyle = statusAccent;
    ctx.fillRect(w - 7, 2, 4, 2);

    // Left panel: AST mini-graph nodes
    ctx.fillStyle = '#1c1d27';
    ctx.fillRect(2, 7, 20, 15);
    ctx.fillStyle = '#525466';
    ctx.fillRect(6, 10, 12, 1);
    ctx.fillRect(11, 10, 1, 7);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(4, 9, 3, 3);
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(16, 9, 3, 3);
    ctx.fillStyle = '#fb7185';
    ctx.fillRect(10, 16, 3, 3);

    // Center panel: Sandbox / Oracle telemetry waveforms
    ctx.fillStyle = '#1c1d27';
    ctx.fillRect(24, 7, 22, 15);
    const bars: readonly [number, number, string][] = [
      [26, 6, '#34d399'],
      [30, 10, '#38bdf8'],
      [34, 8, '#34d399'],
      [38, 12, '#fbbf24'],
      [42, 7, '#fb7185'],
    ];
    for (const [bx, bh, color] of bars) {
      ctx.fillStyle = color;
      ctx.fillRect(bx, 20 - bh, 2, bh);
    }

    // Right panel: Gatekeeper check strips
    ctx.fillStyle = '#1c1d27';
    ctx.fillRect(48, 7, 14, 15);
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = i === 3 ? statusAccent : '#34d399';
      ctx.fillRect(50, 9 + i * 3, 10 - i, 1);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

function createWorktreeDiffTexture(): THREE.CanvasTexture {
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

function createCanaryGateTexture(): THREE.CanvasTexture {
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

export interface BuildOfficeSceneOptions {
  includeLights?: boolean;
  setSceneBackground?: boolean;
  accentColor?: string;
}

export function buildModernTechOfficeScene(
  scene: THREE.Object3D,
  gradientMap: THREE.DataTexture,
  options?: BuildOfficeSceneOptions,
): { dispose: () => void } {
  const includeLights = options?.includeLights ?? true;
  const setSceneBackground = options?.setSceneBackground ?? true;

  if (setSceneBackground !== false && 'background' in scene) {
    (scene as THREE.Scene).background = new THREE.Color(STUDIO_BACKGROUND);
  }

  const root = new THREE.Group();
  root.name = 'ObsidianSecurityHQRoot';
  scene.add(root);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  // Balanced studio lighting + restrained warm interior fill so Chibis never over-expose
  if (includeLights !== false) {
    const hemiLight = new THREE.HemisphereLight(0xe4e4e7, 0x3f3f4a, 1.12);
    const keyLight = new THREE.DirectionalLight(0xf4f4f5, 1.18);
    keyLight.position.set(18, 28, 14);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -18;
    keyLight.shadow.camera.right = 18;
    keyLight.shadow.camera.top = 14;
    keyLight.shadow.camera.bottom = -14;
    keyLight.shadow.camera.near = 5;
    keyLight.shadow.camera.far = 65;
    keyLight.shadow.bias = -0.001;
    keyLight.shadow.normalBias = 0.04;
    keyLight.shadow.intensity = 0.28;

    const frontFillLight = new THREE.DirectionalLight(0xf4f4f5, 0.28);
    frontFillLight.position.set(-14, 22, 22);

    const rimLight = new THREE.DirectionalLight(0xe4e4e7, 0.45);
    rimLight.position.set(-18, 18, -18);

    const warmWorkLight = new THREE.PointLight(0xfff7ed, 18, 30, 1.4);
    warmWorkLight.position.set(-3, 5.5, 1.5);

    const silverMeetingLight = new THREE.PointLight(0xf4f4f5, 16, 26, 1.4);
    silverMeetingLight.position.set(7.5, 5.0, -3.5);

    root.add(
      hemiLight,
      keyLight,
      frontFillLight,
      rimLight,
      warmWorkLight,
      silverMeetingLight,
    );
  }

  // Materials
  const floorTex = trackTex(createPixelFloorTexture());
  const screenCodeTex = trackTex(createPixelScreenTexture('code'));
  const screenChartTex = trackTex(createPixelScreenTexture('chart'));
  const screenReviewTex = trackTex(createPixelScreenTexture('review'));
  const whiteboardTex = trackTex(createPixelWhiteboardTexture());
  const winTextures = [0, 1, 2].map((idx) => trackTex(createNightWindowTexture(idx)));

  const matFloor = trackMat(
    new THREE.MeshToonMaterial({ map: floorTex, color: 0xffffff, gradientMap }),
  );
  const matPlinth = trackMat(
    new THREE.MeshToonMaterial({ color: '#24252f', gradientMap }),
  );
  const matWall = trackMat(
    new THREE.MeshToonMaterial({ color: '#3e404f', gradientMap }),
  );
  const matWallTrim = trackMat(
    new THREE.MeshToonMaterial({ color: '#787a8c', gradientMap }),
  );
  const matWallCove = trackMat(
    new THREE.MeshBasicMaterial({ color: '#b4b6c4' }),
  );
  const matDeskTop = trackMat(
    new THREE.MeshToonMaterial({ color: '#505264', gradientMap }),
  );
  const matDeskPad = trackMat(
    new THREE.MeshToonMaterial({ color: '#2b2d38', gradientMap }),
  );
  const matChair = trackMat(
    new THREE.MeshToonMaterial({ color: '#393b4b', gradientMap }),
  );
  const matChairMeeting = trackMat(
    new THREE.MeshToonMaterial({ color: '#3f4152', gradientMap }),
  );
  const matFrameDark = trackMat(
    new THREE.MeshToonMaterial({ color: '#282a35', gradientMap }),
  );
  const matCounterTop = trackMat(
    new THREE.MeshToonMaterial({ color: '#393b4b', gradientMap }),
  );
  const matBorderTrim = trackMat(
    new THREE.MeshToonMaterial({ color: '#64667a', gradientMap }),
  );
  const matMonitorBody = trackMat(
    new THREE.MeshToonMaterial({ color: '#252630', gradientMap }),
  );
  const matPlanter = trackMat(
    new THREE.MeshToonMaterial({ color: '#323442', gradientMap }),
  );
  const matFoliage = trackMat(
    new THREE.MeshToonMaterial({ color: '#1f7a5c', gradientMap }),
  );
  const matNeonAccent = trackMat(
    new THREE.MeshBasicMaterial({ color: options?.accentColor ?? OFFICE_TOKENS.accent }),
  );
  const matSuccessBar = trackMat(
    new THREE.MeshBasicMaterial({ color: OFFICE_TOKENS.success }),
  );
  const matLampShade = trackMat(
    new THREE.MeshBasicMaterial({ color: '#fef3c7' }),
  );
  const matGlass = trackMat(
    new THREE.MeshToonMaterial({
      color: '#f4f4f5',
      gradientMap,
      transparent: true,
      opacity: 0.26,
    }),
  );
  const matScreenCode = trackMat(new THREE.MeshBasicMaterial({ map: screenCodeTex }));
  const matScreenChart = trackMat(new THREE.MeshBasicMaterial({ map: screenChartTex }));
  const matScreenReview = trackMat(new THREE.MeshBasicMaterial({ map: screenReviewTex }));
  const matWhiteboard = trackMat(new THREE.MeshBasicMaterial({ map: whiteboardTex }));

  // 1. Main isometric floor slab + obsidian plinth
  const floorGeo = trackGeo(new THREE.BoxGeometry(FLOOR_WIDTH, 0.45, FLOOR_DEPTH));
  const floorMesh = new THREE.Mesh(floorGeo, matFloor);
  floorMesh.position.set(0, -0.225, 0);
  floorMesh.receiveShadow = true;
  root.add(floorMesh);

  const plinthGeo = trackGeo(
    new THREE.BoxGeometry(FLOOR_WIDTH + 0.3, 0.24, FLOOR_DEPTH + 0.3),
  );
  const plinthMesh = new THREE.Mesh(plinthGeo, matPlinth);
  plinthMesh.position.set(0, -0.52, 0);
  root.add(plinthMesh);

  // 2. Zone floor pads
  for (const zone of OFFICE_ZONES) {
    if (zone.id === 'entrance_corridor') continue;
    const w = zone.bounds.maxX - zone.bounds.minX;
    const d = zone.bounds.maxZ - zone.bounds.minZ;
    const cx = (zone.bounds.minX + zone.bounds.maxX) / 2;
    const cz = (zone.bounds.minZ + zone.bounds.maxZ) / 2;

    const borderMat = trackMat(
      new THREE.MeshToonMaterial({
        color: zone.borderTint,
        gradientMap,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    const fillMat = trackMat(
      new THREE.MeshToonMaterial({
        color: zone.floorTint,
        gradientMap,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );

    const outer = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, 0.02, d)), borderMat);
    outer.position.set(cx, 0.01, cz);
    outer.receiveShadow = true;
    root.add(outer);

    const inner = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(Math.max(0.2, w - 0.16), 0.022, Math.max(0.2, d - 0.16))),
      fillMat,
    );
    inner.position.set(cx, 0.012, cz);
    inner.receiveShadow = true;
    root.add(inner);
  }

  // 3. Cut-away North & West walls + #8e90a2 brushed trim + soft-ivory cove lip + night skyline windows
  const northWall = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(FLOOR_WIDTH, 2.75, 0.35)),
    matWall,
  );
  northWall.position.set(0, 1.375, -8.82);
  northWall.receiveShadow = true;
  root.add(northWall);

  const northBeltTrim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(FLOOR_WIDTH + 0.05, 0.1, 0.42)),
    matWallTrim,
  );
  northBeltTrim.position.set(0, 0.92, -8.8);
  const northCapTrim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(FLOOR_WIDTH + 0.06, 0.06, 0.44)),
    matWallTrim,
  );
  northCapTrim.position.set(0, 2.77, -8.82);
  const northCoveStrip = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(FLOOR_WIDTH + 0.04, 0.032, 0.06)),
    matWallCove,
  );
  northCoveStrip.position.set(0, 2.724, -8.63);
  root.add(northBeltTrim, northCapTrim, northCoveStrip);

  const westWall = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.35, 2.75, FLOOR_DEPTH)),
    matWall,
  );
  westWall.position.set(-12.82, 1.375, 0);
  westWall.receiveShadow = true;
  root.add(westWall);

  const westBeltTrim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.42, 0.1, FLOOR_DEPTH + 0.05)),
    matWallTrim,
  );
  westBeltTrim.position.set(-12.8, 0.92, 0);
  const westCapTrim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.44, 0.06, FLOOR_DEPTH + 0.06)),
    matWallTrim,
  );
  westCapTrim.position.set(-12.82, 2.77, 0);
  const westCoveStrip = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.06, 0.032, FLOOR_DEPTH + 0.04)),
    matWallCove,
  );
  westCoveStrip.position.set(-12.63, 2.724, 0);
  root.add(westBeltTrim, westCapTrim, westCoveStrip);

  // Night city skyline panoramic windows
  const winFrameGeo = trackGeo(new THREE.BoxGeometry(3.0, 1.3, 0.14));
  const winPaneGeo = trackGeo(new THREE.PlaneGeometry(2.8, 1.12));
  const winXCoords = [-9.4, -5.2, -1.0] as const;
  winXCoords.forEach((wx, idx) => {
    const frame = new THREE.Mesh(winFrameGeo, matMonitorBody);
    frame.position.set(wx, 1.85, -8.63);
    const winMat = trackMat(new THREE.MeshBasicMaterial({ map: winTextures[idx] }));
    const pane = new THREE.Mesh(winPaneGeo, winMat);
    pane.position.set(wx, 1.85, -8.55);
    root.add(frame, pane);
  });

  // Wall-mounted crisp telemetry KPI display in Meeting Room
  const wallTvFrame = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.2, 1.5, 0.14)),
    matMonitorBody,
  );
  wallTvFrame.position.set(7.5, 1.82, -8.6);
  const wallTvScreen = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(2.9, 1.25)),
    matScreenChart,
  );
  wallTvScreen.position.set(7.5, 1.82, -8.52);
  root.add(wallTvFrame, wallTvScreen);

  // 4. Shared Workstation Furniture Geometries (10 desks + 10 chairs)
  const deskTopGeo = trackGeo(new THREE.BoxGeometry(1.75, 0.08, 0.88));
  const deskLegGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.7, 0.78));
  const deskPadGeo = trackGeo(new THREE.BoxGeometry(1.1, 0.015, 0.44));
  const keyboardGeo = trackGeo(new THREE.BoxGeometry(0.48, 0.025, 0.16));
  const monitorStandGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.14, 0.1));
  const monitorBezelGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.42, 0.05));
  const monitorScreenGeo = trackGeo(new THREE.PlaneGeometry(0.6, 0.34));
  const mugGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.13, 0.11));

  const lampStemGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.28, 0.06));
  const lampShadeGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.12, 0.22));

  const addDeskLamp = (parent: THREE.Object3D, x: number, y: number, z: number) => {
    const stem = new THREE.Mesh(lampStemGeo, matFrameDark);
    stem.position.set(x, y + 0.14, z);
    const shade = new THREE.Mesh(lampShadeGeo, matLampShade);
    shade.position.set(x, y + 0.3, z);
    parent.add(stem, shade);
  };

  const chairBaseGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.06, 0.38));
  const chairPoleGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.28, 0.08));
  const chairSeatGeo = trackGeo(new THREE.BoxGeometry(0.5, 0.07, 0.48));
  const chairBackGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.48, 0.07));

  const buildChair = (x: number, z: number, rotationY: number, isMeeting = false) => {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = rotationY;

    const base = new THREE.Mesh(chairBaseGeo, matFrameDark);
    base.position.y = 0.03;
    const pole = new THREE.Mesh(chairPoleGeo, matBorderTrim);
    pole.position.y = 0.18;
    const seatMat = isMeeting ? matChairMeeting : matChair;
    const seat = new THREE.Mesh(chairSeatGeo, seatMat);
    seat.position.y = 0.34;
    seat.castShadow = true;
    const back = new THREE.Mesh(chairBackGeo, seatMat);
    back.position.set(0, 0.61, -0.21);
    back.castShadow = true;

    group.add(base, pole, seat, back);
    root.add(group);
  };

  WORKSTATION_PAIRS.forEach((pair, idx) => {
    const deskAnchor = OFFICE_ANCHORS_BY_ID.get(pair.deskAnchorId);
    const seatAnchor = OFFICE_ANCHORS_BY_ID.get(pair.seatAnchorId);
    if (!deskAnchor || !seatAnchor) return;

    const dx = deskAnchor.position.x;
    const dz = deskAnchor.position.z;

    const deskGroup = new THREE.Group();
    deskGroup.position.set(dx, 0, dz);

    const top = new THREE.Mesh(deskTopGeo, matDeskTop);
    top.position.y = 0.72;
    top.castShadow = true;
    top.receiveShadow = true;

    const legL = new THREE.Mesh(deskLegGeo, matFrameDark);
    legL.position.set(-0.78, 0.35, 0);
    legL.castShadow = true;
    const legR = new THREE.Mesh(deskLegGeo, matFrameDark);
    legR.position.set(0.78, 0.35, 0);
    legR.castShadow = true;

    const pad = new THREE.Mesh(deskPadGeo, matDeskPad);
    pad.position.set(-0.08, 0.768, -0.1);

    const keyboard = new THREE.Mesh(keyboardGeo, matMonitorBody);
    keyboard.position.set(-0.08, 0.785, -0.14);

    // Offset glowing pixel monitor keeping seated character silhouette clear
    const monitorGroup = new THREE.Group();
    monitorGroup.position.set(0.42, 0.76, 0.16);
    monitorGroup.rotation.y = Math.PI - 0.35;

    const stand = new THREE.Mesh(monitorStandGeo, matFrameDark);
    stand.position.y = 0.07;
    const bezel = new THREE.Mesh(monitorBezelGeo, matMonitorBody);
    bezel.position.y = 0.28;
    bezel.castShadow = true;
    const screen = new THREE.Mesh(monitorScreenGeo, matScreenCode);
    screen.position.set(0, 0.28, 0.028);

    monitorGroup.add(stand, bezel, screen);

    const mug = new THREE.Mesh(mugGeo, matNeonAccent);
    mug.position.set(-0.62, 0.82, 0.14);

    // Warm ivory task lamps on end workstations
    if (idx === 0 || idx === 4 || idx === 5 || idx === 9) {
      addDeskLamp(deskGroup, -0.66, 0.76, -0.2);
    }

    deskGroup.add(top, legL, legR, pad, keyboard, monitorGroup, mug);
    root.add(deskGroup);

    buildChair(seatAnchor.position.x, seatAnchor.position.z, seatAnchor.rotationY);
  });

  // 5. Meeting Room smoked glass partitions, concise doorway status bar, table & 10 chairs
  const addGlassSegment = (minX: number, maxX: number, minZ: number, maxZ: number) => {
    const w = maxX - minX;
    const d = maxZ - minZ;
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;

    const frameBottom = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, 0.14, d)), matFrameDark);
    frameBottom.position.set(cx, 0.07, cz);
    const glass = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, 1.45, d)), matGlass);
    glass.position.set(cx, 0.86, cz);
    const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, 0.07, d)), matBorderTrim);
    cap.position.set(cx, 1.62, cz);

    root.add(frameBottom, glass, cap);
  };

  addGlassSegment(3.15, 3.3, -8.4, -4.65);
  addGlassSegment(3.15, 3.3, -1.55, 1.25);
  addGlassSegment(3.15, 5.95, 1.15, 1.3);
  addGlassSegment(9.05, 12.15, 1.15, 1.3);

  // Concise doorway status bar spanning the south Meeting Room threshold
  const doorwayLintel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.1, 0.08, 0.16)),
    matBorderTrim,
  );
  doorwayLintel.position.set(7.5, 1.62, 1.225);
  const doorwayStatusLed = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.1, 0.028, 0.18)),
    matSuccessBar,
  );
  doorwayStatusLed.position.set(7.5, 1.62, 1.225);
  const doorwayThreshold = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.0, 0.012, 0.12)),
    matBorderTrim,
  );
  doorwayThreshold.position.set(7.5, 0.008, 1.225);
  root.add(doorwayLintel, doorwayStatusLed, doorwayThreshold);

  const confTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.9, 0.1, 4.5)), matDeskTop);
  confTop.position.set(7.5, 0.72, -3.5);
  confTop.castShadow = true;
  confTop.receiveShadow = true;
  const confStrip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.45, 0.02, 3.8)), matNeonAccent);
  confStrip.position.set(7.5, 0.78, -3.5);
  const confLeg1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.4, 0.67, 0.35)), matFrameDark);
  confLeg1.position.set(7.5, 0.335, -4.7);
  const confLeg2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.4, 0.67, 0.35)), matFrameDark);
  confLeg2.position.set(7.5, 0.335, -2.3);
  root.add(confTop, confStrip, confLeg1, confLeg2);

  for (let i = 1; i <= 10; i++) {
    const mAnchor = OFFICE_ANCHORS_BY_ID.get(`meeting-${String(i).padStart(2, '0')}`);
    if (mAnchor) {
      buildChair(mAnchor.position.x, mAnchor.position.z, mAnchor.rotationY, true);
    }
  }

  // 6. Collaboration Hub (standing huddle island + obsidian glassboard)
  const huddleTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.1, 0.1, 1.3)), matDeskTop);
  huddleTop.position.set(0.8, 0.94, 5.8);
  huddleTop.castShadow = true;
  const huddleTrim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.14, 0.05, 1.34)), matNeonAccent);
  huddleTrim.position.set(0.8, 0.88, 5.8);
  const huddlePedestal = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.9, 0.86, 0.55)), matFrameDark);
  huddlePedestal.position.set(0.8, 0.43, 5.8);
  root.add(huddleTop, huddleTrim, huddlePedestal);

  const wbStand = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.72, 1.4)), matFrameDark);
  wbStand.position.set(2.5, 0.36, 5.8);
  const wbBoard = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 1.35, 1.7)), matBorderTrim);
  wbBoard.position.set(2.5, 1.35, 5.8);
  wbBoard.castShadow = true;
  const wbArt = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.52, 1.15)), matWhiteboard);
  wbArt.position.set(2.41, 1.35, 5.8);
  wbArt.rotation.y = -Math.PI / 2;
  root.add(wbStand, wbBoard, wbArt);

  // 7. Review / Approval Corner podium + twin approval displays
  const revBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.2, 0.88, 0.88)), matDeskTop);
  revBase.position.set(-8.4, 0.44, 6.25);
  revBase.castShadow = true;
  const revAccent = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.24, 0.09, 0.92)), matSuccessBar);
  revAccent.position.set(-8.4, 0.9, 6.25);
  root.add(revBase, revAccent);

  for (const sx of [-8.95, -7.85]) {
    const revBezel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.75, 0.48, 0.06)), matMonitorBody);
    revBezel.position.set(sx, 1.24, 6.32);
    const revScreen = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.67, 0.4)), matScreenReview);
    revScreen.position.set(sx, 1.24, 6.285);
    revScreen.rotation.y = Math.PI;
    root.add(revBezel, revScreen);
  }

  // 8. Coffee & Break Corner with warm ivory task lamps
  const barBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.3, 0.92, 2.7)), matDeskTop);
  barBase.position.set(11.1, 0.46, 5.85);
  barBase.castShadow = true;
  const barTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.38, 0.08, 2.78)), matCounterTop);
  barTop.position.set(11.1, 0.96, 5.85);
  const espressoBody = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.52, 0.52, 0.68)), matMonitorBody);
  espressoBody.position.set(11.1, 1.26, 5.2);
  const espressoTrim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.55, 0.12, 0.7)), matNeonAccent);
  espressoTrim.position.set(11.1, 1.44, 5.2);
  const coolerBody = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.46, 1.0, 0.46)), matWall);
  coolerBody.position.set(11.1, 0.5, 7.6);
  const coolerBottle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.44, 0.32)), matGlass);
  coolerBottle.position.set(11.1, 1.22, 7.6);

  const cafeTop = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.64, 0.64, 0.08, 8)), matDeskTop);
  cafeTop.position.set(8.2, 0.72, 6.2);
  cafeTop.castShadow = true;
  const cafeLeg = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.1, 0.14, 0.7, 6)), matFrameDark);
  cafeLeg.position.set(8.2, 0.35, 6.2);

  addDeskLamp(root, 11.1, 1.0, 6.65);
  addDeskLamp(root, 8.2, 0.76, 6.2);

  root.add(barBase, barTop, espressoBody, espressoTrim, coolerBody, coolerBottle, cafeTop, cafeLeg);

  // Corner architectural planters
  const potGeo = trackGeo(new THREE.BoxGeometry(0.52, 0.44, 0.52));
  const leafBigGeo = trackGeo(new THREE.BoxGeometry(0.64, 0.48, 0.64));
  const leafTopGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.36, 0.42));
  const plantCoords: readonly [number, number][] = [
    [-11.9, -7.9],
    [-11.9, 7.8],
    [11.8, -7.9],
    [2.55, -7.85],
  ];
  for (const [px, pz] of plantCoords) {
    const pot = new THREE.Mesh(potGeo, matPlanter);
    pot.position.set(px, 0.22, pz);
    pot.castShadow = true;
    const leaf1 = new THREE.Mesh(leafBigGeo, matFoliage);
    leaf1.position.set(px, 0.68, pz);
    leaf1.castShadow = true;
    const leaf2 = new THREE.Mesh(leafTopGeo, matFoliage);
    leaf2.position.set(px, 1.04, pz);
    root.add(pot, leaf1, leaf2);
  }

  return {
    dispose: () => {
      scene.remove(root);
      for (const geo of geometries) geo.dispose();
      for (const mat of materials) mat.dispose();
      for (const tex of textures) tex.dispose();
    },
  };
}

export interface BuildServicePodOptions {
  language?: 'node_ts' | 'python' | 'other';
  status?: string;
  includeLights?: boolean;
  setSceneBackground?: boolean;
}

export function buildServicePodScene(
  scene: THREE.Object3D,
  gradientMap: THREE.DataTexture,
  options?: BuildServicePodOptions,
): { dispose: () => void } {
  const includeLights = options?.includeLights ?? scene instanceof THREE.Scene;
  const setSceneBackground =
    options?.setSceneBackground ?? scene instanceof THREE.Scene;

  if (setSceneBackground && 'background' in scene) {
    (scene as THREE.Scene).background = new THREE.Color(STUDIO_BACKGROUND);
  }

  const root = new THREE.Group();
  root.name = 'ServiceExecutionPodRoot';
  scene.add(root);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  if (includeLights) {
    const hemiLight = new THREE.HemisphereLight(0xe4e4e7, 0x3f3f4a, 1.12);
    const keyLight = new THREE.DirectionalLight(0xf4f4f5, 1.18);
    keyLight.position.set(18, 28, 14);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -18;
    keyLight.shadow.camera.right = 18;
    keyLight.shadow.camera.top = 14;
    keyLight.shadow.camera.bottom = -14;
    keyLight.shadow.camera.near = 5;
    keyLight.shadow.camera.far = 65;
    keyLight.shadow.bias = -0.001;
    keyLight.shadow.normalBias = 0.04;
    keyLight.shadow.intensity = 0.28;

    const frontFillLight = new THREE.DirectionalLight(0xf4f4f5, 0.28);
    frontFillLight.position.set(-14, 22, 22);

    const rimLight = new THREE.DirectionalLight(0xe4e4e7, 0.45);
    rimLight.position.set(-18, 18, -18);

    const podCenterLight = new THREE.PointLight(0xfff7ed, 18, 30, 1.4);
    podCenterLight.position.set(-2, 5.5, 1);

    const podSideLight = new THREE.PointLight(0xf4f4f5, 16, 26, 1.4);
    podSideLight.position.set(5, 5.0, -1);

    root.add(
      hemiLight,
      keyLight,
      frontFillLight,
      rimLight,
      podCenterLight,
      podSideLight,
    );
  }

  const languageAccent =
    options?.language === 'node_ts'
      ? '#34d399'
      : options?.language === 'python'
        ? '#fbbf24'
        : '#38bdf8';

  const statusAccent =
    options?.status === 'negotiating'
      ? '#fbbf24'
      : options?.status === 'active'
        ? '#34d399'
        : '#717386';

  const podFloorTex = trackTex(createPodFloorTexture());
  const diagTex = trackTex(createPodDiagnosticsTexture(languageAccent, statusAccent));
  const worktreeDiffTex = trackTex(createWorktreeDiffTexture());
  const canaryGateTex = trackTex(createCanaryGateTexture());

  const matFloor = trackMat(
    new THREE.MeshToonMaterial({ map: podFloorTex, color: 0xffffff, gradientMap }),
  );
  const matPlinth = trackMat(
    new THREE.MeshToonMaterial({ color: '#24252f', gradientMap }),
  );
  const matWall = trackMat(
    new THREE.MeshToonMaterial({ color: '#3b3d4c', gradientMap }),
  );
  const matTrim = trackMat(
    new THREE.MeshToonMaterial({ color: '#787a8c', gradientMap }),
  );
  const matChassis = trackMat(
    new THREE.MeshToonMaterial({ color: '#393b4a', gradientMap }),
  );
  const matHardware = trackMat(
    new THREE.MeshToonMaterial({ color: '#505264', gradientMap }),
  );
  const matCharcoalChair = trackMat(
    new THREE.MeshToonMaterial({ color: '#3f4152', gradientMap }),
  );
  const matDarkBezel = trackMat(
    new THREE.MeshToonMaterial({ color: '#252630', gradientMap }),
  );
  const matPadSurface = trackMat(
    new THREE.MeshToonMaterial({
      color: '#2b2d39',
      gradientMap,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const matTraceLine = trackMat(
    new THREE.MeshBasicMaterial({ color: '#56586b' }),
  );
  const matSky = trackMat(new THREE.MeshBasicMaterial({ color: '#38bdf8' }));
  const matEmerald = trackMat(new THREE.MeshBasicMaterial({ color: '#34d399' }));
  const matAmber = trackMat(new THREE.MeshBasicMaterial({ color: '#fbbf24' }));
  const matRose = trackMat(new THREE.MeshBasicMaterial({ color: '#fb7185' }));
  const matPlatinum = trackMat(new THREE.MeshBasicMaterial({ color: '#b4b6c4' }));
  const matStatusStrip = trackMat(new THREE.MeshBasicMaterial({ color: statusAccent }));
  const matLangStrip = trackMat(new THREE.MeshBasicMaterial({ color: languageAccent }));
  const matHoloGlass = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
    }),
  );
  const matShieldGlass = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#fbbf24',
      transparent: true,
      opacity: 0.26,
      side: THREE.DoubleSide,
    }),
  );
  const matDiagScreen = trackMat(new THREE.MeshBasicMaterial({ map: diagTex }));
  const matDiffScreen = trackMat(new THREE.MeshBasicMaterial({ map: worktreeDiffTex }));
  const matCanaryScreen = trackMat(new THREE.MeshBasicMaterial({ map: canaryGateTex }));

  // 1. 26x18 Execution Pod Deck + Plinth
  const floorMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(FLOOR_WIDTH, 0.45, FLOOR_DEPTH)),
    matFloor,
  );
  floorMesh.position.set(0, -0.225, 0);
  floorMesh.receiveShadow = true;
  root.add(floorMesh);

  const plinthMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(FLOOR_WIDTH + 0.3, 0.24, FLOOR_DEPTH + 0.3)),
    matPlinth,
  );
  plinthMesh.position.set(0, -0.52, 0);
  root.add(plinthMesh);

  // 2. Cut-away Bulkhead North & West Walls with Steel Ribs & Language Telemetry Strip
  const northWall = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(FLOOR_WIDTH, 2.65, 0.35)),
    matWall,
  );
  northWall.position.set(0, 1.325, -8.82);
  northWall.receiveShadow = true;
  root.add(northWall);

  const northCap = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(FLOOR_WIDTH + 0.06, 0.07, 0.44)),
    matTrim,
  );
  northCap.position.set(0, 2.66, -8.82);
  const northCoveStrip = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(FLOOR_WIDTH + 0.04, 0.032, 0.06)),
    matPlatinum,
  );
  northCoveStrip.position.set(0, 2.615, -8.63);
  const northRail = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(FLOOR_WIDTH + 0.04, 0.08, 0.4)),
    matTrim,
  );
  northRail.position.set(0, 0.88, -8.8);
  const northStatusBar = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(10.0, 0.035, 0.42)),
    matLangStrip,
  );
  northStatusBar.position.set(0, 0.94, -8.8);
  root.add(northCap, northCoveStrip, northRail, northStatusBar);

  const westWall = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.35, 2.65, FLOOR_DEPTH)),
    matWall,
  );
  westWall.position.set(-12.82, 1.325, 0);
  westWall.receiveShadow = true;
  root.add(westWall);

  const westCap = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.44, 0.07, FLOOR_DEPTH + 0.06)),
    matTrim,
  );
  westCap.position.set(-12.82, 2.66, 0);
  const westCoveStrip = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.06, 0.032, FLOOR_DEPTH + 0.04)),
    matPlatinum,
  );
  westCoveStrip.position.set(-12.63, 2.615, 0);
  const westRail = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.4, 0.08, FLOOR_DEPTH + 0.04)),
    matTrim,
  );
  westRail.position.set(-12.8, 0.88, 0);
  const westStatusBar = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.42, 0.035, 6.4)),
    matStatusStrip,
  );
  westStatusBar.position.set(-12.8, 0.94, 0);
  root.add(westCap, westCoveStrip, westRail, westStatusBar);

  // Structural vertical wall ribs
  const ribNorthGeo = trackGeo(new THREE.BoxGeometry(0.18, 2.6, 0.14));
  for (const rx of [-11.5, -6.2, 6.2, 11.5]) {
    const rib = new THREE.Mesh(ribNorthGeo, matTrim);
    rib.position.set(rx, 1.3, -8.62);
    root.add(rib);
  }
  const ribWestGeo = trackGeo(new THREE.BoxGeometry(0.14, 2.6, 0.18));
  for (const rz of [-6.0, 0, 6.0]) {
    const rib = new THREE.Mesh(ribWestGeo, matTrim);
    rib.position.set(-12.62, 1.3, rz);
    root.add(rib);
  }

  // North Wall Target Diagnostics Matrix
  const diagBezel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(5.6, 1.38, 0.14)),
    matDarkBezel,
  );
  diagBezel.position.set(0, 1.72, -8.62);
  const diagScreen = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(5.32, 1.14)),
    matDiagScreen,
  );
  diagScreen.position.set(0, 1.72, -8.54);
  root.add(diagBezel, diagScreen);

  // Flush floor bus traces radiating from central Graphify hub (0, -2.3)
  const addFloorTrace = (x1: number, z1: number, x2: number, z2: number, mat: THREE.Material) => {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const trace = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.08, 0.008, len)),
      mat,
    );
    trace.position.set((x1 + x2) / 2, 0.006, (z1 + z2) / 2);
    trace.rotation.y = Math.atan2(x2 - x1, z2 - z1);
    root.add(trace);
  };
  addFloorTrace(0, -2.3, -7.2, -4.2, matTraceLine);
  addFloorTrace(0, -2.3, 7.2, -4.2, matTraceLine);
  addFloorTrace(0, -2.3, 7.2, 4.2, matTraceLine);
  addFloorTrace(0, -2.3, -7.2, 4.2, matTraceLine);
  addFloorTrace(0, -2.3, 0, 4.2, matTraceLine);

  // Shared tactical chair & floor operator pad helpers
  const chairBaseGeo = trackGeo(new THREE.BoxGeometry(0.36, 0.05, 0.36));
  const chairPoleGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.28, 0.08));
  const chairSeatGeo = trackGeo(new THREE.BoxGeometry(0.48, 0.07, 0.46));
  const chairBackGeo = trackGeo(new THREE.BoxGeometry(0.44, 0.44, 0.07));

  const buildPodOperatorPad = (
    x: number,
    z: number,
    rotationY: number,
    accentMat: THREE.Material,
    withChair = true,
  ) => {
    const padBorder = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.76, 0.8, 0.016, 8)),
      accentMat,
    );
    padBorder.position.set(x, 0.008, z);
    const padInner = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.68, 0.7, 0.02, 8)),
      matPadSurface,
    );
    padInner.position.set(x, 0.01, z);
    padInner.receiveShadow = true;
    root.add(padBorder, padInner);

    if (withChair) {
      const chair = new THREE.Group();
      chair.position.set(x, 0, z);
      chair.rotation.y = rotationY;
      const base = new THREE.Mesh(chairBaseGeo, matChassis);
      base.position.y = 0.03;
      const pole = new THREE.Mesh(chairPoleGeo, matTrim);
      pole.position.y = 0.18;
      const seat = new THREE.Mesh(chairSeatGeo, matCharcoalChair);
      seat.position.y = 0.34;
      seat.castShadow = true;
      const back = new THREE.Mesh(chairBackGeo, matCharcoalChair);
      back.position.set(0, 0.59, -0.2);
      back.castShadow = true;
      chair.add(base, pole, seat, back);
      root.add(chair);
    }
  };

  // Station 1: pod-graphify (0, 0, -0.5) + central octagonal holo-table at (0, 0, -2.3)
  // Strictly contained within pod-center-holo obstacle [-1.5..1.5] x [-3.1..-1.5]
  const holoGroup = new THREE.Group();
  holoGroup.position.set(0, 0, -2.3);

  const holoBase = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.74, 0.82, 0.18, 8)),
    matChassis,
  );
  holoBase.position.y = 0.09;
  holoBase.scale.set(1.45, 1, 0.92);
  holoBase.castShadow = true;

  const holoColumn = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.46, 0.56, 0.44, 8)),
    matHardware,
  );
  holoColumn.position.y = 0.4;
  holoColumn.scale.set(1.35, 1, 0.88);
  holoColumn.castShadow = true;

  const holoDeck = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.76, 0.72, 0.14, 8)),
    matTrim,
  );
  holoDeck.position.y = 0.69;
  holoDeck.scale.set(1.48, 1, 0.94);
  holoDeck.castShadow = true;

  const holoRim = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.74, 0.02, 6, 8)),
    matSky,
  );
  holoRim.rotation.x = Math.PI / 2;
  holoRim.position.y = 0.77;
  holoRim.scale.set(1.45, 0.92, 1);

  const holoLens = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.64, 0.64, 0.02, 8)),
    matHoloGlass,
  );
  holoLens.position.y = 0.77;
  holoLens.scale.set(1.42, 1, 0.88);

  // Floating topological graph nodes & edges core
  const holoNodes: readonly { pos: [number, number, number]; mat: THREE.Material; size: number }[] = [
    { pos: [0, 1.38, 0], mat: matSky, size: 0.13 },
    { pos: [-0.52, 1.18, 0.22], mat: matEmerald, size: 0.095 },
    { pos: [0.54, 1.24, -0.18], mat: matAmber, size: 0.095 },
    { pos: [-0.36, 1.56, -0.24], mat: matPlatinum, size: 0.085 },
    { pos: [0.42, 1.52, 0.26], mat: matRose, size: 0.1 },
    { pos: [0, 1.12, 0.34], mat: matSky, size: 0.08 },
  ];
  const nodeGeoCache = trackGeo(new THREE.OctahedronGeometry(1, 0));
  for (const node of holoNodes) {
    const mesh = new THREE.Mesh(nodeGeoCache, node.mat);
    mesh.position.set(node.pos[0], node.pos[1], node.pos[2]);
    mesh.scale.setScalar(node.size);
    holoGroup.add(mesh);
  }
  const edgePairs: readonly [number, number][] = [
    [0, 1],
    [0, 2],
    [0, 3],
    [0, 4],
    [0, 5],
    [1, 3],
    [2, 4],
    [1, 5],
  ];
  const upAxis = new THREE.Vector3(0, 1, 0);
  for (const [aIdx, bIdx] of edgePairs) {
    const pA = new THREE.Vector3(...holoNodes[aIdx]!.pos);
    const pB = new THREE.Vector3(...holoNodes[bIdx]!.pos);
    const dir = pB.clone().sub(pA);
    const len = dir.length();
    const edgeMesh = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.013, 0.013, len, 6)),
      matSky,
    );
    edgeMesh.position.copy(pA).addScaledVector(dir, 0.5);
    edgeMesh.quaternion.setFromUnitVectors(upAxis, dir.normalize());
    holoGroup.add(edgeMesh);
  }
  holoGroup.add(holoBase, holoColumn, holoDeck, holoRim, holoLens);
  root.add(holoGroup);

  // Standing reader pad at pod-graphify (0, 0, -0.5)
  buildPodOperatorPad(0, -0.5, 0, matSky, false);

  // Station 2: pod-sandbox (-7.2, 0, -4.2) + isolated Docker rack bay inside pod-pad-nw (-9.7, 0, -6.4)
  const sandboxBay = new THREE.Group();
  sandboxBay.position.set(-9.7, 0, -6.4);
  sandboxBay.rotation.y = Math.PI / 4;

  const bayBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.55, 0.14, 1.35)),
    matTrim,
  );
  bayBase.position.y = 0.07;
  const rackL = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.62, 1.88, 0.92)),
    matChassis,
  );
  rackL.position.set(-0.38, 1.08, -0.1);
  rackL.castShadow = true;
  const rackR = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.62, 1.88, 0.92)),
    matChassis,
  );
  rackR.position.set(0.38, 1.08, -0.1);
  rackR.castShadow = true;

  const rackFaceGeo = trackGeo(new THREE.BoxGeometry(0.5, 1.56, 0.06));
  for (const rx of [-0.38, 0.38]) {
    const door = new THREE.Mesh(rackFaceGeo, matHardware);
    door.position.set(rx, 1.08, 0.36);
    sandboxBay.add(door);
  }
  // Amber/Emerald status LEDs & --network=none isolation airgap collar
  for (let row = 0; row < 4; row++) {
    const ledL = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.28, 0.05, 0.03)),
      row % 2 === 0 ? matAmber : matEmerald,
    );
    ledL.position.set(-0.38, 0.64 + row * 0.32, 0.4);
    const ledR = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.28, 0.05, 0.03)),
      row === 1 ? matAmber : matEmerald,
    );
    ledR.position.set(0.38, 0.64 + row * 0.32, 0.4);
    sandboxBay.add(ledL, ledR);
  }
  const airgapCollar = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.58, 0.04, 1.38)),
    matAmber,
  );
  airgapCollar.position.y = 0.15;
  sandboxBay.add(bayBase, rackL, rackR, airgapCollar);
  root.add(sandboxBay);
  buildPodOperatorPad(-7.2, -4.2, Math.PI / 4, matAmber, true);

  // Station 3: pod-worktree (7.2, 0, -4.2) + Git Worktree diff terminal station inside pod-pad-ne (9.7, 0, -6.4)
  const worktreeBay = new THREE.Group();
  worktreeBay.position.set(9.7, 0, -6.4);
  worktreeBay.rotation.y = -Math.PI / 4;

  const wtPlinth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.58, 0.1, 1.25)),
    matChassis,
  );
  wtPlinth.position.y = 0.05;
  const wtDesk = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.52, 0.1, 0.85)),
    matHardware,
  );
  wtDesk.position.set(0, 0.74, 0.05);
  wtDesk.castShadow = true;
  const wtLegL = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.1, 0.7, 0.75)),
    matTrim,
  );
  wtLegL.position.set(-0.68, 0.39, 0.05);
  const wtLegR = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.1, 0.7, 0.75)),
    matTrim,
  );
  wtLegR.position.set(0.68, 0.39, 0.05);

  const wtTower = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.34, 0.85, 0.56)),
    matChassis,
  );
  wtTower.position.set(0.56, 1.21, -0.1);
  const wtBranchStrip = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.05, 0.65, 0.05)),
    matEmerald,
  );
  wtBranchStrip.position.set(0.56, 1.21, 0.2);

  const wtBezel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.95, 0.58, 0.06)),
    matDarkBezel,
  );
  wtBezel.position.set(-0.14, 1.12, 0.05);
  const wtScreen = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.86, 0.48)),
    matDiffScreen,
  );
  wtScreen.position.set(-0.14, 1.12, 0.085);

  worktreeBay.add(wtPlinth, wtDesk, wtLegL, wtLegR, wtTower, wtBranchStrip, wtBezel, wtScreen);
  root.add(worktreeBay);
  buildPodOperatorPad(7.2, -4.2, -Math.PI / 4, matEmerald, true);

  // Station 4: pod-gateway (7.2, 0, 4.2) + Shield Gateway edge pylon inside pod-pad-se (9.7, 0, 6.4)
  const gatewayBay = new THREE.Group();
  gatewayBay.position.set(9.7, 0, 6.4);
  gatewayBay.rotation.y = (-3 * Math.PI) / 4;

  const gwPlinth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.5, 0.16, 1.3)),
    matChassis,
  );
  gwPlinth.position.y = 0.08;
  const gwPylon = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.76, 1.8, 0.64)),
    matHardware,
  );
  gwPylon.position.set(0, 1.06, -0.15);
  gwPylon.castShadow = true;
  const gwCap = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.84, 0.1, 0.72)),
    matTrim,
  );
  gwCap.position.set(0, 2.0, -0.15);
  const gwCoreStrip = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.16, 1.48, 0.06)),
    matAmber,
  );
  gwCoreStrip.position.set(0, 1.06, 0.19);
  const gwShieldBarrier = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.42, 1.18, 0.04)),
    matShieldGlass,
  );
  gwShieldBarrier.position.set(0, 0.85, 0.46);
  const gwBarrierFrame = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.48, 0.06, 0.08)),
    matAmber,
  );
  gwBarrierFrame.position.set(0, 1.45, 0.46);

  gatewayBay.add(gwPlinth, gwPylon, gwCap, gwCoreStrip, gwShieldBarrier, gwBarrierFrame);
  root.add(gatewayBay);
  buildPodOperatorPad(7.2, 4.2, (-3 * Math.PI) / 4, matAmber, true);

  // Station 5: pod-canary (-7.2, 0, 4.2) + Canary Telemetry & Trust Gate console inside pod-pad-sw (-9.7, 0, 6.4)
  const canaryBay = new THREE.Group();
  canaryBay.position.set(-9.7, 0, 6.4);
  canaryBay.rotation.y = (3 * Math.PI) / 4;

  const canPlinth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.52, 0.12, 1.25)),
    matChassis,
  );
  canPlinth.position.y = 0.06;
  const canConsole = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.38, 0.86, 0.76)),
    matHardware,
  );
  canConsole.position.set(0, 0.55, 0.05);
  canConsole.castShadow = true;
  const canAccent = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.42, 0.06, 0.8)),
    matSky,
  );
  canAccent.position.set(0, 0.99, 0.05);
  const canBezel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.06, 0.62, 0.08)),
    matDarkBezel,
  );
  canBezel.position.set(0, 1.38, -0.05);
  const canScreen = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.96, 0.52)),
    matCanaryScreen,
  );
  canScreen.position.set(0, 1.38, -0.005);
  const canSplitGauge = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.14, 0.52, 0.14)),
    matEmerald,
  );
  canSplitGauge.position.set(0.62, 1.28, -0.05);

  canaryBay.add(canPlinth, canConsole, canAccent, canBezel, canScreen, canSplitGauge);
  root.add(canaryBay);
  buildPodOperatorPad(-7.2, 4.2, (3 * Math.PI) / 4, matSky, true);

  // 6. Red / Blue Engagement Duel Pads at (±1.6, 0, 4.2) + Central Oracle Duel Console at (0, 0, 4.2)
  // Duel Console fits strictly inside pod-duel-console [-0.65..0.65] x [3.65..4.75]
  const duelConsole = new THREE.Group();
  duelConsole.position.set(0, 0, 4.2);

  const duelPedestal = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.05, 0.78, 0.86)),
    matChassis,
  );
  duelPedestal.position.y = 0.39;
  duelPedestal.castShadow = true;
  const duelTop = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.12, 0.08, 0.92)),
    matTrim,
  );
  duelTop.position.y = 0.82;
  const duelRedSide = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.08, 0.42, 0.64)),
    matRose,
  );
  duelRedSide.position.set(-0.54, 0.86, 0);
  const duelBlueSide = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.08, 0.42, 0.64)),
    matEmerald,
  );
  duelBlueSide.position.set(0.54, 0.86, 0);
  const duelOraclePrism = new THREE.Mesh(
    trackGeo(new THREE.OctahedronGeometry(0.16, 0)),
    matPlatinum,
  );
  duelOraclePrism.position.y = 1.15;
  duelConsole.add(duelPedestal, duelTop, duelRedSide, duelBlueSide, duelOraclePrism);
  root.add(duelConsole);

  // Red Team Duel Pad (-1.6, 4.2) & Blue Team Duel Pad (1.6, 4.2)
  buildPodOperatorPad(-1.6, 4.2, Math.PI / 2, matRose, false);
  buildPodOperatorPad(1.6, 4.2, -Math.PI / 2, matSky, false);
  addFloorTrace(-1.6, 4.2, -0.56, 4.2, matRose);
  addFloorTrace(0.56, 4.2, 1.6, 4.2, matEmerald);

  return {
    dispose: () => {
      scene.remove(root);
      for (const geo of geometries) geo.dispose();
      for (const mat of materials) mat.dispose();
      for (const tex of textures) tex.dispose();
    },
  };
}
