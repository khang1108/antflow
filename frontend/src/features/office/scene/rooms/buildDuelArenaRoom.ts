import * as THREE from 'three';
import type { CampusRoomSpec } from '../../simulation/campusLayout';
import {
  addOfficeChair,
  addOperatorFloorPad,
  addPlanter,
  addWallScreen,
  addWorkstationDesk,
} from '../shared/furniturePrimitives';
import type { OfficeSharedPalette } from '../shared/paletteAndTextures';
import type { ResourceTracker } from '../shared/resourceTracker';
import { buildStageRoomShell, type StageRoomShellHandle } from '../shared/roomShell';

export interface DuelArenaRoomHandle extends StageRoomShellHandle {
  oraclePrism: THREE.Mesh;
}

export function buildDuelArenaRoom(
  room: CampusRoomSpec,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
  gradientMap: THREE.DataTexture,
): DuelArenaRoomHandle {
  const shell = buildStageRoomShell(room, palette, tracker, {
    wallStyle: 'ribs',
    gradientMap,
  });
  const root = shell.group;

  // 1. Split Tactical Court Floor: Red (West) vs Blue (East) + Center Duel Divider
  const redCourtMat = tracker.trackMat(
    new THREE.MeshToonMaterial({
      color: '#2c1720',
      gradientMap,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
  );
  const blueCourtMat = tracker.trackMat(
    new THREE.MeshToonMaterial({
      color: '#142a24',
      gradientMap,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
  );
  const redHalf = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(10.6, 0.02, 9.0)),
    redCourtMat,
  );
  redHalf.position.set(-5.4, 0.014, 1.7);
  redHalf.receiveShadow = true;

  const blueHalf = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(10.6, 0.02, 9.0)),
    blueCourtMat,
  );
  blueHalf.position.set(5.4, 0.014, 1.7);
  blueHalf.receiveShadow = true;

  const centerLine = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.18, 0.024, 9.0)),
    palette.matPlatinum,
  );
  centerLine.position.set(0, 0.016, 1.7);

  const duelRing = new THREE.Mesh(
    tracker.trackGeo(new THREE.RingGeometry(2.45, 2.72, 16)),
    palette.matPlatinum,
  );
  duelRing.rotation.x = -Math.PI / 2;
  duelRing.position.set(0, 0.022, 1.2);
  root.add(redHalf, blueHalf, centerLine, duelRing);

  // 2. Elevated Center Referee Podium at (0, 0, -2.8) local -> (0, 0.28, 20.2) global
  const daisGroup = new THREE.Group();
  daisGroup.position.set(0, 0, -2.8);

  const stepBase = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(6.4, 0.15, 3.8)),
    palette.matFrameDark,
  );
  stepBase.position.y = 0.075;
  stepBase.receiveShadow = true;

  const daisTop = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(5.4, 0.15, 2.95)),
    palette.matPedestalTop,
  );
  daisTop.position.y = 0.22;
  daisTop.castShadow = true;
  daisTop.receiveShadow = true;

  const daisTrim = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(5.52, 0.05, 3.06)),
    palette.matAmber,
  );
  daisTrim.position.y = 0.285;

  // Referee standing pads at y = 0.28u
  const refPadGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.84, 0.88, 0.02, 8));
  const refPadL = new THREE.Mesh(refPadGeo, palette.matPlatinum);
  refPadL.position.set(-1.22, 0.295, 0);
  const refPadR = new THREE.Mesh(refPadGeo, palette.matSky);
  refPadR.position.set(1.22, 0.295, 0);

  // Center FrozenImpactOracle Pedestal & Crystal Prism
  const oraclePedestal = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.16, 0.96, 1.04)),
    palette.matFrameDark,
  );
  oraclePedestal.position.set(0, 0.76, 0.05);
  oraclePedestal.castShadow = true;
  const oracleRim = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.26, 0.08, 1.14)),
    palette.matPlatinum,
  );
  oracleRim.position.set(0, 1.26, 0.05);
  const oraclePrism = new THREE.Mesh(
    tracker.trackGeo(new THREE.OctahedronGeometry(0.46, 0)),
    palette.matSky,
  );
  oraclePrism.position.set(0, 1.76, 0.05);

  daisGroup.add(
    stepBase,
    daisTop,
    daisTrim,
    refPadL,
    refPadR,
    oraclePedestal,
    oracleRim,
    oraclePrism,
  );
  root.add(daisGroup);

  // 3. West Red Team Bastion (-9.1, -3.7) local + Red Duel Pad (-4.4, +1.2)
  addWorkstationDesk(root, palette, tracker, -9.1, -3.7, {
    rotationY: Math.PI / 2,
    dualMonitor: true,
    screenMatLeft: palette.matScreenCode,
    screenMatRight: palette.matScreenScoreboard,
    accentMat: palette.matRose,
    withTower: true,
  });
  addOfficeChair(root, palette, tracker, -6.6, -3.7, -Math.PI / 2);

  const redPylon = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.82, 2.38, 0.82)),
    palette.matFrameDark,
  );
  redPylon.position.set(-7.6, 1.19, 1.2);
  const redBeacon = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.9, 0.54, 0.9)),
    palette.matRose,
  );
  redBeacon.position.set(-7.6, 2.18, 1.2);
  root.add(redPylon, redBeacon);
  addOperatorFloorPad(root, palette, tracker, -4.4, 1.2, palette.matRose, 0.8);

  // 4. East Blue Team Bastion (+9.1, -3.7) local + Blue Duel Pad (+4.4, +1.2)
  addWorkstationDesk(root, palette, tracker, 9.1, -3.7, {
    rotationY: -Math.PI / 2,
    dualMonitor: true,
    screenMatLeft: palette.matScreenDiff,
    screenMatRight: palette.matScreenCode,
    accentMat: palette.matEmerald,
    withTower: true,
  });
  addOfficeChair(root, palette, tracker, 6.6, -3.7, Math.PI / 2);

  const blueShield = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.12, 2.05, 3.3)),
    tracker.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#34d399',
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
      }),
    ),
  );
  blueShield.position.set(3.2, 1.06, 1.2);
  const bluePylon = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.82, 2.38, 0.82)),
    palette.matFrameDark,
  );
  bluePylon.position.set(7.6, 1.19, 1.2);
  const blueBeacon = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.9, 0.54, 0.9)),
    palette.matEmerald,
  );
  blueBeacon.position.set(7.6, 2.18, 1.2);
  root.add(blueShield, bluePylon, blueBeacon);
  addOperatorFloorPad(root, palette, tracker, 4.4, 1.2, palette.matEmerald, 0.8);

  // Observer pads along South edge
  addOperatorFloorPad(root, palette, tracker, -2.8, 4.8, palette.matPlatinum, 0.6);
  addOperatorFloorPad(root, palette, tracker, 2.8, 4.8, palette.matPlatinum, 0.6);

  // Twin Red vs Blue + G1-G7 Scoreboards on North Wall flanking doorway
  addWallScreen(root, palette, tracker, -5.8, 1.75, -7.08, 3.8, 1.38, palette.matScreenScoreboard);
  addWallScreen(root, palette, tracker, 5.8, 1.75, -7.08, 3.8, 1.38, palette.matScreenScoreboard);

  addPlanter(root, palette, tracker, -10.9, 6.4, 0.8);
  addPlanter(root, palette, tracker, 10.9, 6.4, 0.8);

  return { ...shell, oraclePrism };
}
