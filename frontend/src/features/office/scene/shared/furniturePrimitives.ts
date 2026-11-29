import * as THREE from 'three';
import type { OfficeSharedPalette } from './paletteAndTextures';
import type { ResourceTracker } from './resourceTracker';

/** Standard office / briefing / operator chair with seat top at y = 0.34u to match Chibi sit/work pose. */
export function addOfficeChair(
  parent: THREE.Object3D,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
  x: number,
  z: number,
  rotationY: number,
  warm = false,
): THREE.Group {
  const chair = new THREE.Group();
  chair.position.set(x, 0, z);
  chair.rotation.y = rotationY;

  const base = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.78, 0.07, 0.78)),
    palette.matFrameDark,
  );
  base.position.y = 0.035;

  const pole = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.14, 0.34, 0.14)),
    palette.matWallTrim,
  );
  pole.position.y = 0.2;

  const seatMat = warm ? palette.matChairWarm : palette.matChair;
  const seat = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.92, 0.11, 0.86)),
    seatMat,
  );
  seat.position.y = 0.4;
  seat.castShadow = true;

  const back = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.86, 0.76, 0.11)),
    seatMat,
  );
  back.position.set(0, 0.82, -0.37);
  back.castShadow = true;

  const armGeo = tracker.trackGeo(new THREE.BoxGeometry(0.11, 0.26, 0.6));
  const armL = new THREE.Mesh(armGeo, palette.matFrameDark);
  armL.position.set(-0.46, 0.58, -0.02);
  const armR = new THREE.Mesh(armGeo, palette.matFrameDark);
  armR.position.set(0.46, 0.58, -0.02);

  chair.add(base, pole, seat, back, armL, armR);
  parent.add(chair);
  return chair;
}

export function addDeskLamp(
  parent: THREE.Object3D,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
  x: number,
  y: number,
  z: number,
): void {
  const stem = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.1, 0.44, 0.1)),
    palette.matFrameDark,
  );
  stem.position.set(x, y + 0.22, z);
  const shade = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.4, 0.18, 0.4)),
    palette.matLampShade,
  );
  shade.position.set(x, y + 0.46, z);
  parent.add(stem, shade);
}

export function addPlanter(
  parent: THREE.Object3D,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
  x: number,
  z: number,
  scale = 1,
): void {
  const s = scale * 1.62;
  const pot = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.52 * s, 0.44 * s, 0.52 * s)),
    palette.matPlanter,
  );
  pot.position.set(x, 0.22 * s, z);
  pot.castShadow = true;

  const leaf1 = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.66 * s, 0.48 * s, 0.66 * s)),
    palette.matFoliage,
  );
  leaf1.position.set(x, 0.68 * s, z);
  leaf1.castShadow = true;

  const leaf2 = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.44 * s, 0.36 * s, 0.44 * s)),
    palette.matFoliage,
  );
  leaf2.position.set(x, 1.05 * s, z);

  parent.add(pot, leaf1, leaf2);
}

export function addWallScreen(
  parent: THREE.Object3D,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  screenMat: THREE.Material,
  rotationY = 0,
): THREE.Group {
  const w = width * 1.32;
  const h = Math.min(height * 1.36, 1.88);
  const group = new THREE.Group();
  group.position.set(x, Math.min(y + 0.14, 1.88), z);
  group.rotation.y = rotationY;

  const bezel = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(w + 0.32, h + 0.3, 0.16)),
    palette.matMonitorBody,
  );
  bezel.castShadow = true;

  const screen = new THREE.Mesh(
    tracker.trackGeo(new THREE.PlaneGeometry(w, h)),
    screenMat,
  );
  screen.position.z = 0.086;

  group.add(bezel, screen);
  parent.add(group);
  return group;
}

export function addWorkstationDesk(
  parent: THREE.Object3D,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
  x: number,
  z: number,
  options: {
    rotationY?: number;
    dualMonitor?: boolean;
    screenMatLeft?: THREE.Material;
    screenMatRight?: THREE.Material;
    accentMat?: THREE.Material;
    withLamp?: boolean;
    withTower?: boolean;
  } = {},
): THREE.Group {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.rotation.y = options.rotationY ?? 0;

  const top = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(2.8, 0.12, 1.38)),
    palette.matDeskTop,
  );
  top.position.y = 0.84;
  top.castShadow = true;
  top.receiveShadow = true;

  const legGeo = tracker.trackGeo(new THREE.BoxGeometry(0.15, 0.82, 1.22));
  const legL = new THREE.Mesh(legGeo, palette.matFrameDark);
  legL.position.set(-1.24, 0.41, 0);
  legL.castShadow = true;
  const legR = new THREE.Mesh(legGeo, palette.matFrameDark);
  legR.position.set(1.24, 0.41, 0);
  legR.castShadow = true;

  const modesty = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(2.46, 0.44, 0.07)),
    palette.matFrameDark,
  );
  modesty.position.set(0, 0.58, -0.54);

  const pad = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.88, 0.02, 0.68)),
    palette.matDeskPad,
  );
  pad.position.set(-0.04, 0.908, 0.22);

  const keyboard = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.82, 0.036, 0.28)),
    palette.matMonitorBody,
  );
  keyboard.position.set(-0.1, 0.928, 0.24);

  const mouse = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.17, 0.032, 0.24)),
    palette.matMonitorBody,
  );
  mouse.position.set(0.48, 0.928, 0.24);

  const addMonitor = (
    mx: number,
    mz: number,
    yaw: number,
    mat: THREE.Material,
    wide = false,
  ) => {
    const mon = new THREE.Group();
    mon.position.set(mx, 0.9, mz);
    mon.rotation.y = yaw;
    const stand = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.19, 0.22, 0.16)),
      palette.matFrameDark,
    );
    stand.position.y = 0.11;
    const bw = wide ? 1.66 : 1.2;
    const bh = wide ? 0.78 : 0.74;
    const sw = wide ? 1.52 : 1.08;
    const sh = wide ? 0.66 : 0.62;
    const bezel = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(bw, bh, 0.08)),
      palette.matMonitorBody,
    );
    bezel.position.y = 0.48;
    bezel.castShadow = true;
    const screen = new THREE.Mesh(
      tracker.trackGeo(new THREE.PlaneGeometry(sw, sh)),
      mat,
    );
    screen.position.set(0, 0.48, 0.044);
    mon.add(stand, bezel, screen);
    group.add(mon);
  };

  if (options.dualMonitor) {
    addMonitor(-0.6, -0.28, 0.18, options.screenMatLeft ?? palette.matScreenCode, false);
    addMonitor(0.6, -0.28, -0.18, options.screenMatRight ?? palette.matScreenDiff, false);
  } else {
    addMonitor(0, -0.28, 0, options.screenMatLeft ?? palette.matScreenCode, true);
  }

  const mug = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.17, 0.2, 0.17)),
    options.accentMat ?? palette.matPlatinum,
  );
  mug.position.set(-1.04, 1.0, 0.26);

  if (options.withLamp) {
    addDeskLamp(group, palette, tracker, -1.08, 0.9, -0.26);
  }

  if (options.withTower) {
    const tower = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.42, 0.72, 0.66)),
      palette.matMonitorBody,
    );
    tower.position.set(1.1, 1.26, -0.16);
    const towerStrip = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.06, 0.54, 0.05)),
      options.accentMat ?? palette.matEmerald,
    );
    towerStrip.position.set(1.1, 1.26, 0.18);
    group.add(tower, towerStrip);
  }

  group.add(top, legL, legR, modesty, pad, keyboard, mouse, mug);
  parent.add(group);
  return group;
}

export function addOperatorFloorPad(
  parent: THREE.Object3D,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
  x: number,
  z: number,
  accentMat: THREE.Material,
  radius = 0.72,
): void {
  const r = radius * 1.48;
  const border = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(r, r + 0.05, 0.018, 8)),
    accentMat,
  );
  border.position.set(x, 0.009, z);

  const inner = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(r - 0.1, r - 0.08, 0.022, 8)),
    palette.matDeskPad,
  );
  inner.position.set(x, 0.011, z);
  inner.receiveShadow = true;
  parent.add(border, inner);
}

export function addServerRackUnit(
  parent: THREE.Object3D,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
  x: number,
  z: number,
  rotationY = 0,
  ledAlt = false,
): THREE.Group {
  const rack = new THREE.Group();
  rack.position.set(x, 0, z);
  rack.rotation.y = rotationY;

  const body = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.3, 2.52, 1.36)),
    palette.matFrameDark,
  );
  body.position.y = 1.26;
  body.castShadow = true;

  const door = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.14, 2.24, 0.08)),
    palette.matMonitorBody,
  );
  door.position.set(0, 1.26, 0.67);

  for (let i = 0; i < 5; i++) {
    const mat =
      (i + (ledAlt ? 1 : 0)) % 3 === 0
        ? palette.matAmber
        : (i + (ledAlt ? 1 : 0)) % 2 === 0
          ? palette.matSky
          : palette.matEmerald;
    const led = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.82, 0.075, 0.035)),
      mat,
    );
    led.position.set(0, 0.46 + i * 0.4, 0.72);
    rack.add(led);
  }

  rack.add(body, door);
  parent.add(rack);
  return rack;
}

export function addHoloGraphTable(
  parent: THREE.Object3D,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
  x: number,
  z: number,
  scale = 1,
): THREE.Group {
  const s = scale * 1.62;
  const group = new THREE.Group();
  group.position.set(x, 0, z);

  const base = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.85 * s, 0.95 * s, 0.26, 8)),
    palette.matFrameDark,
  );
  base.position.y = 0.13;
  base.castShadow = true;

  const column = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.52 * s, 0.64 * s, 0.56, 8)),
    palette.matChair,
  );
  column.position.y = 0.52;

  const deck = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.94 * s, 0.88 * s, 0.18, 8)),
    palette.matWallTrim,
  );
  deck.position.y = 0.88;
  deck.castShadow = true;

  const rim = new THREE.Mesh(
    tracker.trackGeo(new THREE.TorusGeometry(0.9 * s, 0.032, 6, 8)),
    palette.matTeal,
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.98;

  const lens = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.8 * s, 0.8 * s, 0.026, 8)),
    palette.matHoloGlass,
  );
  lens.position.y = 0.98;

  const cluster = new THREE.Group();
  cluster.position.y = 1.58;
  const nodeGeo = tracker.trackGeo(new THREE.OctahedronGeometry(1, 0));
  const nodes: readonly { pos: [number, number, number]; mat: THREE.Material; r: number }[] = [
    { pos: [0, 0.06, 0], mat: palette.matSky, r: 0.14 * s },
    { pos: [-0.46 * s, -0.1, 0.24 * s], mat: palette.matEmerald, r: 0.1 * s },
    { pos: [0.48 * s, -0.04, -0.2 * s], mat: palette.matAmber, r: 0.1 * s },
    { pos: [-0.28 * s, 0.24, -0.28 * s], mat: palette.matTeal, r: 0.09 * s },
    { pos: [0.32 * s, 0.22, 0.28 * s], mat: palette.matRose, r: 0.105 * s },
  ];
  for (const n of nodes) {
    const m = new THREE.Mesh(nodeGeo, n.mat);
    m.position.set(n.pos[0], n.pos[1], n.pos[2]);
    m.scale.setScalar(n.r);
    cluster.add(m);
  }
  const up = new THREE.Vector3(0, 1, 0);
  const edges: readonly [number, number][] = [
    [0, 1],
    [0, 2],
    [0, 3],
    [0, 4],
    [1, 3],
    [2, 4],
  ];
  for (const [aIdx, bIdx] of edges) {
    const pA = new THREE.Vector3(...nodes[aIdx]!.pos);
    const pB = new THREE.Vector3(...nodes[bIdx]!.pos);
    const dir = pB.clone().sub(pA);
    const edge = new THREE.Mesh(
      tracker.trackGeo(new THREE.CylinderGeometry(0.028, 0.028, dir.length(), 6)),
      palette.matTeal,
    );
    edge.position.copy(pA).addScaledVector(dir, 0.5);
    edge.quaternion.setFromUnitVectors(up, dir.normalize());
    cluster.add(edge);
  }

  group.add(base, column, deck, rim, lens, cluster);
  parent.add(group);
  return cluster;
}
