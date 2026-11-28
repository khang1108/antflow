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
    tracker.trackGeo(new THREE.BoxGeometry(0.36, 0.05, 0.36)),
    palette.matFrameDark,
  );
  base.position.y = 0.03;

  const pole = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.08, 0.28, 0.08)),
    palette.matWallTrim,
  );
  pole.position.y = 0.18;

  const seatMat = warm ? palette.matChairWarm : palette.matChair;
  const seat = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.5, 0.07, 0.48)),
    seatMat,
  );
  seat.position.y = 0.34;
  seat.castShadow = true;

  const back = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.46, 0.46, 0.07)),
    seatMat,
  );
  back.position.set(0, 0.6, -0.21);
  back.castShadow = true;

  chair.add(base, pole, seat, back);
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
    tracker.trackGeo(new THREE.BoxGeometry(0.06, 0.26, 0.06)),
    palette.matFrameDark,
  );
  stem.position.set(x, y + 0.13, z);
  const shade = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.22, 0.11, 0.22)),
    palette.matLampShade,
  );
  shade.position.set(x, y + 0.28, z);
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
  const pot = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.52 * scale, 0.44 * scale, 0.52 * scale)),
    palette.matPlanter,
  );
  pot.position.set(x, 0.22 * scale, z);
  pot.castShadow = true;

  const leaf1 = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.64 * scale, 0.46 * scale, 0.64 * scale)),
    palette.matFoliage,
  );
  leaf1.position.set(x, 0.66 * scale, z);
  leaf1.castShadow = true;

  const leaf2 = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.42 * scale, 0.34 * scale, 0.42 * scale)),
    palette.matFoliage,
  );
  leaf2.position.set(x, 1.02 * scale, z);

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
  const group = new THREE.Group();
  group.position.set(x, y, z);
  group.rotation.y = rotationY;

  const bezel = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(width + 0.22, height + 0.2, 0.12)),
    palette.matMonitorBody,
  );
  bezel.castShadow = true;

  const screen = new THREE.Mesh(
    tracker.trackGeo(new THREE.PlaneGeometry(width, height)),
    screenMat,
  );
  screen.position.z = 0.068;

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
    tracker.trackGeo(new THREE.BoxGeometry(1.78, 0.08, 0.88)),
    palette.matDeskTop,
  );
  top.position.y = 0.72;
  top.castShadow = true;
  top.receiveShadow = true;

  const legGeo = tracker.trackGeo(new THREE.BoxGeometry(0.08, 0.7, 0.78));
  const legL = new THREE.Mesh(legGeo, palette.matFrameDark);
  legL.position.set(-0.8, 0.35, 0);
  legL.castShadow = true;
  const legR = new THREE.Mesh(legGeo, palette.matFrameDark);
  legR.position.set(0.8, 0.35, 0);
  legR.castShadow = true;

  const pad = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.12, 0.015, 0.44)),
    palette.matDeskPad,
  );
  pad.position.set(-0.04, 0.768, 0.14);

  const keyboard = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.48, 0.024, 0.16)),
    palette.matMonitorBody,
  );
  keyboard.position.set(-0.04, 0.785, 0.16);

  const addMonitor = (mx: number, mz: number, yaw: number, mat: THREE.Material) => {
    const mon = new THREE.Group();
    mon.position.set(mx, 0.76, mz);
    mon.rotation.y = yaw;
    const stand = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.11, 0.14, 0.1)),
      palette.matFrameDark,
    );
    stand.position.y = 0.07;
    const bezel = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.66, 0.4, 0.05)),
      palette.matMonitorBody,
    );
    bezel.position.y = 0.28;
    bezel.castShadow = true;
    const screen = new THREE.Mesh(
      tracker.trackGeo(new THREE.PlaneGeometry(0.58, 0.32)),
      mat,
    );
    screen.position.set(0, 0.28, 0.028);
    mon.add(stand, bezel, screen);
    group.add(mon);
  };

  if (options.dualMonitor) {
    addMonitor(-0.34, -0.18, 0.18, options.screenMatLeft ?? palette.matScreenCode);
    addMonitor(0.34, -0.18, -0.18, options.screenMatRight ?? palette.matScreenDiff);
  } else {
    addMonitor(0, -0.18, 0, options.screenMatLeft ?? palette.matScreenCode);
  }

  const mug = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.1, 0.12, 0.1)),
    options.accentMat ?? palette.matPlatinum,
  );
  mug.position.set(-0.68, 0.82, 0.18);

  if (options.withLamp) {
    addDeskLamp(group, palette, tracker, -0.72, 0.76, -0.16);
  }

  if (options.withTower) {
    const tower = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.24, 0.44, 0.44)),
      palette.matMonitorBody,
    );
    tower.position.set(0.7, 0.98, -0.1);
    const towerStrip = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.04, 0.32, 0.03)),
      options.accentMat ?? palette.matEmerald,
    );
    towerStrip.position.set(0.7, 0.98, 0.13);
    group.add(tower, towerStrip);
  }

  group.add(top, legL, legR, pad, keyboard, mug);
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
  const border = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(radius, radius + 0.04, 0.016, 8)),
    accentMat,
  );
  border.position.set(x, 0.008, z);

  const inner = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(radius - 0.08, radius - 0.06, 0.02, 8)),
    palette.matDeskPad,
  );
  inner.position.set(x, 0.01, z);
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
    tracker.trackGeo(new THREE.BoxGeometry(0.86, 1.98, 0.9)),
    palette.matFrameDark,
  );
  body.position.y = 0.99;
  body.castShadow = true;

  const door = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.74, 1.74, 0.06)),
    palette.matMonitorBody,
  );
  door.position.set(0, 0.99, 0.44);

  for (let i = 0; i < 5; i++) {
    const mat =
      (i + (ledAlt ? 1 : 0)) % 3 === 0
        ? palette.matAmber
        : (i + (ledAlt ? 1 : 0)) % 2 === 0
          ? palette.matSky
          : palette.matEmerald;
    const led = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.46, 0.045, 0.025)),
      mat,
    );
    led.position.set(0, 0.36 + i * 0.31, 0.48);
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
  const group = new THREE.Group();
  group.position.set(x, 0, z);

  const base = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.85 * scale, 0.95 * scale, 0.18, 8)),
    palette.matFrameDark,
  );
  base.position.y = 0.09;
  base.castShadow = true;

  const column = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.5 * scale, 0.62 * scale, 0.44, 8)),
    palette.matChair,
  );
  column.position.y = 0.4;

  const deck = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.92 * scale, 0.86 * scale, 0.14, 8)),
    palette.matWallTrim,
  );
  deck.position.y = 0.69;
  deck.castShadow = true;

  const rim = new THREE.Mesh(
    tracker.trackGeo(new THREE.TorusGeometry(0.88 * scale, 0.024, 6, 8)),
    palette.matTeal,
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.77;

  const lens = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.78 * scale, 0.78 * scale, 0.02, 8)),
    palette.matHoloGlass,
  );
  lens.position.y = 0.77;

  const cluster = new THREE.Group();
  cluster.position.y = 1.28;
  const nodeGeo = tracker.trackGeo(new THREE.OctahedronGeometry(1, 0));
  const nodes: readonly { pos: [number, number, number]; mat: THREE.Material; r: number }[] = [
    { pos: [0, 0.06, 0], mat: palette.matSky, r: 0.14 * scale },
    { pos: [-0.46 * scale, -0.1, 0.24 * scale], mat: palette.matEmerald, r: 0.1 * scale },
    { pos: [0.48 * scale, -0.04, -0.2 * scale], mat: palette.matAmber, r: 0.1 * scale },
    { pos: [-0.28 * scale, 0.24, -0.28 * scale], mat: palette.matTeal, r: 0.09 * scale },
    { pos: [0.32 * scale, 0.22, 0.28 * scale], mat: palette.matRose, r: 0.105 * scale },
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
      tracker.trackGeo(new THREE.CylinderGeometry(0.014, 0.014, dir.length(), 6)),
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
