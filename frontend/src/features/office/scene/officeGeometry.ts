import * as THREE from 'three';
import {
  FLOOR_DEPTH,
  FLOOR_WIDTH,
  OFFICE_ANCHORS_BY_ID,
  OFFICE_ZONES,
  POD_A_DESK_Z,
  POD_A_SEAT_Z,
  POD_B_DESK_Z,
  POD_B_SEAT_Z,
  POD_X_POSITIONS,
  WORKSTATION_PAIRS,
} from '../simulation/floorPlan';
import { OFFICE_TOKENS } from '../model/tokens';

export function createToonGradientMap(): THREE.DataTexture {
  const steps = new Uint8Array([115, 185, 255]);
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
    ctx.fillStyle = '#172236';
    ctx.fillRect(0, 0, size, size);

    // Subtle 2x2 late-night pixel-tile checkerboard
    ctx.fillStyle = '#1B2840';
    ctx.fillRect(0, 0, size / 2, size / 2);
    ctx.fillRect(size / 2, size / 2, size / 2, size / 2);

    // Crisp midnight tile grout lines
    ctx.fillStyle = '#10192A';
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

export function createNightWindowTexture(variantIndex = 0): THREE.CanvasTexture {
  const w = 64;
  const h = 28;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Deep night sky
    ctx.fillStyle = '#091122';
    ctx.fillRect(0, 0, w, h);

    // Subtle horizon indigo band
    ctx.fillStyle = '#0E1A33';
    ctx.fillRect(0, 14, w, 14);

    // Crisp pixel stars
    ctx.fillStyle = '#CBD5E1';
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

    // Crescent moon pixel cluster on center/variant window
    if (variantIndex === 1) {
      ctx.fillStyle = '#F4BE69';
      ctx.fillRect(42, 3, 4, 5);
      ctx.fillStyle = '#091122';
      ctx.fillRect(44, 4, 3, 3);
    }

    // Distant midnight city skyline silhouettes
    ctx.fillStyle = '#132038';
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
      // Warm amber and cool blue lit office building windows
      ctx.fillStyle = bx % 2 === 0 ? '#F4BE69' : '#60A5FA';
      ctx.fillRect(bx + 2, by + 2, 1, 1);
      ctx.fillRect(bx + 5, by + 4, 1, 1);
      if (bh > 13) {
        ctx.fillStyle = '#60A5FA';
        ctx.fillRect(bx + 2, by + 7, 1, 1);
      }
      ctx.fillStyle = '#132038';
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
    ctx.fillStyle = '#0A1324';
    ctx.fillRect(0, 0, w, h);

    // Header bar
    ctx.fillStyle = '#1B2E4E';
    ctx.fillRect(1, 1, w - 2, 3);
    ctx.fillStyle = '#60A5FA';
    ctx.fillRect(2, 2, 2, 1);
    ctx.fillStyle = '#34D399';
    ctx.fillRect(5, 2, 2, 1);

    if (variant === 'code') {
      const lines = [
        { y: 6, len: 14, color: '#60A5FA' },
        { y: 8, len: 20, color: '#93C5FD' },
        { y: 10, len: 12, color: '#EDF3FF' },
        { y: 12, len: 18, color: '#34D399' },
        { y: 14, len: 9, color: '#F4BE69' },
        { y: 16, len: 16, color: '#60A5FA' },
      ];
      for (const line of lines) {
        ctx.fillStyle = '#3B82F6';
        ctx.fillRect(2, line.y, 2, 1);
        ctx.fillStyle = line.color;
        ctx.fillRect(6, line.y, line.len, 1);
      }
    } else if (variant === 'chart') {
      ctx.fillStyle = '#EDF3FF';
      ctx.fillRect(3, 6, 8, 2);
      ctx.fillStyle = '#60A5FA';
      ctx.fillRect(4, 13, 4, 4);
      ctx.fillStyle = '#3B82F6';
      ctx.fillRect(10, 10, 4, 7);
      ctx.fillStyle = '#34D399';
      ctx.fillRect(16, 8, 4, 9);
      ctx.fillStyle = '#F4BE69';
      ctx.fillRect(22, 11, 4, 6);
    } else {
      ctx.fillStyle = '#34D399';
      ctx.fillRect(3, 6, 12, 2);
      ctx.fillStyle = '#34D399';
      ctx.fillRect(3, 9, 18, 2);
      ctx.fillStyle = '#F87171';
      ctx.fillRect(3, 12, 10, 2);
      ctx.fillStyle = '#60A5FA';
      ctx.fillRect(21, 6, 8, 6);
      ctx.fillStyle = '#F4BE69';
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
    // Dark glassboard surface with luminous diagram nodes
    ctx.fillStyle = '#1E2D47';
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#60A5FA';
    ctx.fillRect(4, 5, 11, 7);
    ctx.fillStyle = '#3B82F6';
    ctx.fillRect(20, 5, 11, 7);
    ctx.fillStyle = '#34D399';
    ctx.fillRect(35, 14, 9, 8);
    ctx.fillStyle = '#F4BE69';
    ctx.fillRect(12, 20, 16, 7);

    // Connector arrows
    ctx.fillStyle = '#93C5FD';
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
    (scene as THREE.Scene).background = new THREE.Color(OFFICE_TOKENS.background);
  }

  const root = new THREE.Group();
  root.name = 'LateNightTechOfficeRoot';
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

  // Late-night moonlight fill + warm cozy studio task lighting
  if (includeLights !== false) {
    const hemiLight = new THREE.HemisphereLight(0x8bb8f0, 0x152138, 1.05);
    const keyLight = new THREE.DirectionalLight(0xdbeafe, 1.35);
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
    keyLight.shadow.intensity = 0.42;

    const warmWorkLight = new THREE.PointLight(0xf6c478, 36, 26, 1.6);
    warmWorkLight.position.set(-3, 5.5, 1.5);

    const coolMeetingLight = new THREE.PointLight(0x60a5fa, 24, 22, 1.6);
    coolMeetingLight.position.set(7.5, 5.0, -3.5);

    const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.35);
    rimLight.position.set(-14, 12, -14);

    root.add(hemiLight, keyLight, warmWorkLight, coolMeetingLight, rimLight);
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
    new THREE.MeshToonMaterial({ color: '#0B1220', gradientMap }),
  );
  const matWall = trackMat(
    new THREE.MeshToonMaterial({ color: OFFICE_TOKENS.surface, gradientMap }),
  );
  const matDeskTop = trackMat(
    new THREE.MeshToonMaterial({ color: OFFICE_TOKENS.deskSurface, gradientMap }),
  );
  const matDeskPad = trackMat(
    new THREE.MeshToonMaterial({ color: '#354A6B', gradientMap }),
  );
  const matChair = trackMat(
    new THREE.MeshToonMaterial({ color: '#2563EB', gradientMap }),
  );
  const matChairMeeting = trackMat(
    new THREE.MeshToonMaterial({ color: '#1E3A5F', gradientMap }),
  );
  const matFrameDark = trackMat(
    new THREE.MeshToonMaterial({ color: '#111B2E', gradientMap }),
  );
  const matBorderTrim = trackMat(
    new THREE.MeshToonMaterial({ color: OFFICE_TOKENS.border, gradientMap }),
  );
  const matMonitorBody = trackMat(
    new THREE.MeshToonMaterial({ color: '#0C1424', gradientMap }),
  );
  const matPlanter = trackMat(
    new THREE.MeshToonMaterial({ color: '#1A2842', gradientMap }),
  );
  const matFoliage = trackMat(
    new THREE.MeshToonMaterial({ color: '#237A57', gradientMap }),
  );
  const matNeonAccent = trackMat(
    new THREE.MeshBasicMaterial({ color: options?.accentColor ?? OFFICE_TOKENS.primary }),
  );
  const matSuccessBar = trackMat(
    new THREE.MeshBasicMaterial({ color: OFFICE_TOKENS.success }),
  );
  const matLampShade = trackMat(
    new THREE.MeshBasicMaterial({ color: OFFICE_TOKENS.warmLamp }),
  );
  const matGlass = trackMat(
    new THREE.MeshToonMaterial({
      color: OFFICE_TOKENS.primary,
      gradientMap,
      transparent: true,
      opacity: 0.22,
    }),
  );
  const matScreenCode = trackMat(new THREE.MeshBasicMaterial({ map: screenCodeTex }));
  const matScreenChart = trackMat(new THREE.MeshBasicMaterial({ map: screenChartTex }));
  const matScreenReview = trackMat(new THREE.MeshBasicMaterial({ map: screenReviewTex }));
  const matWhiteboard = trackMat(new THREE.MeshBasicMaterial({ map: whiteboardTex }));

  // 1. Main isometric floor slab + midnight plinth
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

  // 3. Cut-away North & West walls + blue LED trim + night skyline windows
  const northWall = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(FLOOR_WIDTH, 2.75, 0.35)),
    matWall,
  );
  northWall.position.set(0, 1.375, -8.82);
  northWall.receiveShadow = true;
  root.add(northWall);

  const northTrim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(FLOOR_WIDTH + 0.05, 0.1, 0.42)),
    matNeonAccent,
  );
  northTrim.position.set(0, 0.92, -8.8);
  root.add(northTrim);

  const westWall = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.35, 2.75, FLOOR_DEPTH)),
    matWall,
  );
  westWall.position.set(-12.82, 1.375, 0);
  westWall.receiveShadow = true;
  root.add(westWall);

  const westTrim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.42, 0.1, FLOOR_DEPTH + 0.05)),
    matNeonAccent,
  );
  westTrim.position.set(-12.8, 0.92, 0);
  root.add(westTrim);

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

  // Wall-mounted glowing KPI display in Meeting Room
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

    // Cozy warm late-night desk lamps on end workstations
    if (idx === 0 || idx === 4 || idx === 5 || idx === 9) {
      addDeskLamp(deskGroup, -0.66, 0.76, -0.2);
    }

    deskGroup.add(top, legL, legR, pad, keyboard, monitorGroup, mug);
    root.add(deskGroup);

    buildChair(seatAnchor.position.x, seatAnchor.position.z, seatAnchor.rotationY);
  });

  void POD_X_POSITIONS;
  void POD_A_DESK_Z;
  void POD_A_SEAT_Z;
  void POD_B_DESK_Z;
  void POD_B_SEAT_Z;

  // 5. Meeting Room tinted glass partitions, table & 10 chairs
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

  // 6. Collaboration Hub (standing huddle island + luminous dark whiteboard)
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

  // 8. Coffee & Break Corner with warm late-night counter & table lamps
  const barBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.3, 0.92, 2.7)), matDeskTop);
  barBase.position.set(11.1, 0.46, 5.85);
  barBase.castShadow = true;
  const barTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.38, 0.08, 2.78)), matFrameDark);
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

  // Corner 16-bit style potted plants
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
