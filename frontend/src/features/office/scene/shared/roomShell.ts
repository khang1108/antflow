import * as THREE from 'three';
import {
  DOORWAY_HALF_SPAN,
  type CampusBridgeSpec,
  type CampusRoomSpec,
} from '../../simulation/campusLayout';
import type { OfficeSharedPalette } from './paletteAndTextures';
import type { ResourceTracker } from './resourceTracker';

function createChamferedRectPath(
  halfW: number,
  halfD: number,
  chamfer: number,
): THREE.Path {
  const c = Math.min(chamfer, halfW * 0.4, halfD * 0.4);
  const path = new THREE.Path();
  path.moveTo(-halfW + c, -halfD);
  path.lineTo(halfW - c, -halfD);
  path.lineTo(halfW, -halfD + c);
  path.lineTo(halfW, halfD - c);
  path.lineTo(halfW - c, halfD);
  path.lineTo(-halfW + c, halfD);
  path.lineTo(-halfW, halfD - c);
  path.lineTo(-halfW, -halfD + c);
  path.closePath();
  return path;
}

export function createChamferedSlabGeometry(
  width: number,
  height: number,
  depth: number,
  chamfer: number,
): THREE.ExtrudeGeometry {
  const halfW = width / 2;
  const halfD = depth / 2;
  const c = Math.min(chamfer, halfW * 0.4, halfD * 0.4);
  const shape = new THREE.Shape();
  shape.moveTo(-halfW + c, -halfD);
  shape.lineTo(halfW - c, -halfD);
  shape.lineTo(halfW, -halfD + c);
  shape.lineTo(halfW, halfD - c);
  shape.lineTo(halfW - c, halfD);
  shape.lineTo(-halfW + c, halfD);
  shape.lineTo(-halfW, halfD - c);
  shape.lineTo(-halfW, -halfD + c);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    steps: 1,
    bevelEnabled: false,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -height / 2, 0);
  geo.computeVertexNormals();
  return geo;
}

export function createChamferedRingGeometry(
  outerW: number,
  outerD: number,
  innerW: number,
  innerD: number,
  height: number,
  outerChamfer: number,
  innerChamfer: number,
): THREE.ExtrudeGeometry {
  const halfW = outerW / 2;
  const halfD = outerD / 2;
  const c = Math.min(outerChamfer, halfW * 0.4, halfD * 0.4);
  const shape = new THREE.Shape();
  shape.moveTo(-halfW + c, -halfD);
  shape.lineTo(halfW - c, -halfD);
  shape.lineTo(halfW, -halfD + c);
  shape.lineTo(halfW, halfD - c);
  shape.lineTo(halfW - c, halfD);
  shape.lineTo(-halfW + c, halfD);
  shape.lineTo(-halfW, halfD - c);
  shape.lineTo(-halfW, -halfD + c);
  shape.closePath();

  shape.holes.push(createChamferedRectPath(innerW / 2, innerD / 2, innerChamfer));

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    steps: 1,
    bevelEnabled: false,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -height / 2, 0);
  geo.computeVertexNormals();
  return geo;
}

export interface StageRoomShellHandle {
  group: THREE.Group;
  statusMat: THREE.MeshBasicMaterial;
  accentColor: string;
}

export interface BuildStageRoomShellOptions {
  useLoungeFloor?: boolean;
  wallStyle?: 'windows' | 'ribs' | 'open';
  gradientMap: THREE.DataTexture;
}

export function buildStageRoomShell(
  room: CampusRoomSpec,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
  options: BuildStageRoomShellOptions,
): StageRoomShellHandle {
  const group = new THREE.Group();
  group.name = `StageRoom_${room.id}`;
  group.position.set(room.centerX, 0, room.centerZ);

  const w = room.width;
  const d = room.depth;
  const hw = w / 2;
  const hd = d / 2;
  const wallH = 2.95;
  const wallT = 0.35;

  // 1. Floor slab + chamfered island pedestal
  const floorMat = options.useLoungeFloor ? palette.matFloorLounge : palette.matFloorSlate;
  const floorMesh = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(w, 0.45, d)),
    floorMat,
  );
  floorMesh.position.set(0, -0.225, 0);
  floorMesh.receiveShadow = true;
  group.add(floorMesh);

  const pedW = w + 1.5;
  const pedD = d + 1.5;
  const pedestal = new THREE.Mesh(
    tracker.trackGeo(createChamferedSlabGeometry(pedW, 0.28, pedD, 0.72)),
    [palette.matPedestalTop, palette.matPedestalSide],
  );
  pedestal.position.set(0, -0.52, 0);
  pedestal.castShadow = true;
  pedestal.receiveShadow = true;
  group.add(pedestal);

  const statusMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({ color: room.accentColor }),
  );
  const perimeterFrame = new THREE.Mesh(
    tracker.trackGeo(
      createChamferedRingGeometry(
        pedW + 0.3,
        pedD + 0.3,
        pedW + 0.06,
        pedD + 0.06,
        0.06,
        0.84,
        0.74,
      ),
    ),
    statusMat,
  );
  perimeterFrame.position.set(0, -0.35, 0);
  group.add(perimeterFrame);

  // Subtle floor zone pad inside perimeter
  const zoneBorderMat = tracker.trackMat(
    new THREE.MeshToonMaterial({
      color: room.borderTint,
      gradientMap: options.gradientMap,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const zoneFillMat = tracker.trackMat(
    new THREE.MeshToonMaterial({
      color: room.floorTint,
      gradientMap: options.gradientMap,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const padOuter = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(w - 1.4, 0.016, d - 1.4)),
    zoneBorderMat,
  );
  padOuter.position.set(0, 0.008, 0);
  padOuter.receiveShadow = true;
  const padInner = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(w - 1.64, 0.018, d - 1.64)),
    zoneFillMat,
  );
  padInner.position.set(0, 0.01, 0);
  padInner.receiveShadow = true;
  group.add(padOuter, padInner);

  // 2. Corner status bollards outside room walls
  const bollardBaseGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.14, 0.18, 0.32, 8));
  const bollardBeaconGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.13, 0.13, 0.1, 8));
  const bollardCapGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 0.1, 8));
  const cornerOffsets: readonly [number, number][] = [
    [-hw - 0.45, -hd - 0.45],
    [hw + 0.45, -hd - 0.45],
    [-hw - 0.45, hd + 0.45],
    [hw + 0.45, hd + 0.45],
  ];
  for (const [bx, bz] of cornerOffsets) {
    const bollard = new THREE.Group();
    bollard.position.set(bx, 0, bz);
    const post = new THREE.Mesh(bollardBaseGeo, palette.matFrameDark);
    post.position.y = -0.2;
    const beacon = new THREE.Mesh(bollardBeaconGeo, statusMat);
    beacon.position.y = 0.01;
    const cap = new THREE.Mesh(bollardCapGeo, palette.matWallTrim);
    cap.position.y = 0.11;
    bollard.add(post, beacon, cap);
    group.add(bollard);
  }

  // 3. Cut-away North & West walls (split around 3.6u doorways so paths never collide)
  const addNorthSegment = (segMinX: number, segMaxX: number) => {
    const segW = segMaxX - segMinX;
    if (segW <= 0.1) return;
    const cx = (segMinX + segMaxX) / 2;
    const z = -hd + wallT / 2;

    const wall = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(segW, wallH, wallT)),
      palette.matWall,
    );
    wall.position.set(cx, wallH / 2, z);
    wall.receiveShadow = true;

    const belt = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(segW + 0.04, 0.09, wallT + 0.06)),
      palette.matWallTrim,
    );
    belt.position.set(cx, 0.9, z);

    const cap = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(segW + 0.04, 0.06, wallT + 0.08)),
      palette.matWallTrim,
    );
    cap.position.set(cx, wallH + 0.02, z);

    const cove = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(segW + 0.02, 0.03, 0.06)),
      palette.matWallCove,
    );
    cove.position.set(cx, wallH - 0.03, z + wallT / 2 + 0.01);

    group.add(wall, belt, cap, cove);
  };

  if (room.doorways.north) {
    addNorthSegment(-hw, -DOORWAY_HALF_SPAN);
    addNorthSegment(DOORWAY_HALF_SPAN, hw);

    const lintel = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(DOORWAY_HALF_SPAN * 2 + 0.12, 0.24, wallT + 0.06)),
      palette.matWallTrim,
    );
    lintel.position.set(0, wallH - 0.12, -hd + wallT / 2);
    const led = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(DOORWAY_HALF_SPAN * 1.4, 0.05, wallT + 0.09)),
      statusMat,
    );
    led.position.set(0, wallH - 0.12, -hd + wallT / 2);
    const threshold = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(DOORWAY_HALF_SPAN * 1.85, 0.016, 0.2)),
      statusMat,
    );
    threshold.position.set(0, 0.01, -hd + wallT / 2);
    group.add(lintel, led, threshold);
  } else {
    addNorthSegment(-hw, hw);
  }

  const addWestSegment = (segMinZ: number, segMaxZ: number) => {
    const segD = segMaxZ - segMinZ;
    if (segD <= 0.1) return;
    const cz = (segMinZ + segMaxZ) / 2;
    const x = -hw + wallT / 2;

    const wall = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(wallT, wallH, segD)),
      palette.matWall,
    );
    wall.position.set(x, wallH / 2, cz);
    wall.receiveShadow = true;

    const belt = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(wallT + 0.06, 0.09, segD + 0.04)),
      palette.matWallTrim,
    );
    belt.position.set(x, 0.9, cz);

    const cap = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(wallT + 0.08, 0.06, segD + 0.04)),
      palette.matWallTrim,
    );
    cap.position.set(x, wallH + 0.02, cz);

    const cove = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.06, 0.03, segD + 0.02)),
      palette.matWallCove,
    );
    cove.position.set(x + wallT / 2 + 0.01, wallH - 0.03, cz);

    group.add(wall, belt, cap, cove);
  };

  if (room.doorways.west) {
    addWestSegment(-hd, -DOORWAY_HALF_SPAN);
    addWestSegment(DOORWAY_HALF_SPAN, hd);

    const lintel = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(wallT + 0.06, 0.24, DOORWAY_HALF_SPAN * 2 + 0.12)),
      palette.matWallTrim,
    );
    lintel.position.set(-hw + wallT / 2, wallH - 0.12, 0);
    const led = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(wallT + 0.09, 0.05, DOORWAY_HALF_SPAN * 1.4)),
      statusMat,
    );
    led.position.set(-hw + wallT / 2, wallH - 0.12, 0);
    const threshold = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.2, 0.016, DOORWAY_HALF_SPAN * 1.85)),
      statusMat,
    );
    threshold.position.set(-hw + wallT / 2, 0.01, 0);
    group.add(lintel, led, threshold);
  } else {
    addWestSegment(-hd, hd);
  }

  // East & South threshold bars where bridges attach
  if (room.doorways.east) {
    const threshold = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.2, 0.016, DOORWAY_HALF_SPAN * 1.85)),
      statusMat,
    );
    threshold.position.set(hw - 0.12, 0.01, 0);
    group.add(threshold);
  }
  if (room.doorways.south) {
    const threshold = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(DOORWAY_HALF_SPAN * 1.85, 0.016, 0.2)),
      statusMat,
    );
    threshold.position.set(0, 0.01, hd - 0.12);
    group.add(threshold);
  }

  // Optional skyline windows or architectural wall ribs
  if (options.wallStyle === 'windows' && !room.doorways.north) {
    const frameGeo = tracker.trackGeo(new THREE.BoxGeometry(3.12, 1.42, 0.12));
    const paneGeo = tracker.trackGeo(new THREE.PlaneGeometry(2.9, 1.22));
    const xs = w >= 22 ? [-6.5, 0, 6.5] : [-5.6, 5.6];
    xs.forEach((wx, idx) => {
      const frame = new THREE.Mesh(frameGeo, palette.matMonitorBody);
      frame.position.set(wx, 1.92, -hd + wallT + 0.02);
      const pane = new THREE.Mesh(
        paneGeo,
        palette.matWindows[idx % palette.matWindows.length]!,
      );
      pane.position.set(wx, 1.92, -hd + wallT + 0.09);
      group.add(frame, pane);
    });
  } else if (options.wallStyle === 'ribs') {
    const ribGeo = tracker.trackGeo(new THREE.BoxGeometry(0.16, wallH - 0.1, 0.12));
    for (const rx of [-hw + 1.4, -4.2, 4.2, hw - 1.4]) {
      if (room.doorways.north && Math.abs(rx) <= DOORWAY_HALF_SPAN + 0.3) continue;
      const rib = new THREE.Mesh(ribGeo, palette.matWallTrim);
      rib.position.set(rx, wallH / 2, -hd + wallT + 0.04);
      group.add(rib);
    }
  }

  return { group, statusMat, accentColor: room.accentColor };
}

export function buildCampusWalkwayBridge(
  bridge: CampusBridgeSpec,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
): THREE.Group {
  const group = new THREE.Group();
  group.name = `Bridge_${bridge.id}`;

  const cx = (bridge.x1 + bridge.x2) / 2;
  const cz = (bridge.z1 + bridge.z2) / 2;
  const len = Math.hypot(bridge.x2 - bridge.x1, bridge.z2 - bridge.z1);

  const deckW = bridge.orientation === 'horizontal' ? len + 0.2 : bridge.width;
  const deckD = bridge.orientation === 'horizontal' ? bridge.width : len + 0.2;

  const deck = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(deckW, 0.26, deckD)),
    palette.matPedestalTop,
  );
  deck.position.set(cx, -0.14, cz);
  deck.receiveShadow = true;
  deck.castShadow = true;
  group.add(deck);

  const sub = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(deckW + 0.3, 0.18, deckD + 0.3)),
    palette.matPedestalSide,
  );
  sub.position.set(cx, -0.34, cz);
  group.add(sub);

  // Subtle side curb rails leaving inner 3.0u clear for walking
  if (bridge.orientation === 'horizontal') {
    const railGeo = tracker.trackGeo(new THREE.BoxGeometry(len, 0.12, 0.16));
    for (const offsetZ of [-bridge.width / 2 + 0.08, bridge.width / 2 - 0.08]) {
      const rail = new THREE.Mesh(railGeo, palette.matWallTrim);
      rail.position.set(cx, 0.05, cz + offsetZ);
      group.add(rail);
    }
    const strip = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(len, 0.012, 0.18)),
      palette.matDeskPad,
    );
    strip.position.set(cx, 0.0, cz);
    group.add(strip);
  } else {
    const railGeo = tracker.trackGeo(new THREE.BoxGeometry(0.16, 0.12, len));
    for (const offsetX of [-bridge.width / 2 + 0.08, bridge.width / 2 - 0.08]) {
      const rail = new THREE.Mesh(railGeo, palette.matWallTrim);
      rail.position.set(cx + offsetX, 0.05, cz);
      group.add(rail);
    }
    const strip = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.18, 0.012, len)),
      palette.matDeskPad,
    );
    strip.position.set(cx, 0.0, cz);
    group.add(strip);
  }

  return group;
}
