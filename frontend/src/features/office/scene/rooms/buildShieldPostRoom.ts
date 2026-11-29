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

export interface ShieldPostRoomHandle extends StageRoomShellHandle {
  shieldBarrierMat: THREE.MeshBasicMaterial;
}

export function buildShieldPostRoom(
  room: CampusRoomSpec,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
  gradientMap: THREE.DataTexture,
): ShieldPostRoomHandle {
  const shell = buildStageRoomShell(room, palette, tracker, {
    wallStyle: 'ribs',
    gradientMap,
  });
  const root = shell.group;

  // East Shield Gateway :4330 Firewall Archway at (+7.35, 0) local
  const archGroup = new THREE.Group();
  archGroup.position.set(7.35, 0, 0);

  const plinth = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(2.05, 0.2, 6.4)),
    palette.matFrameDark,
  );
  plinth.position.y = 0.1;

  const pylonGeo = tracker.trackGeo(new THREE.BoxGeometry(1.18, 2.74, 1.12));
  const pylonN = new THREE.Mesh(pylonGeo, palette.matWallTrim);
  pylonN.position.set(0, 1.44, -2.65);
  pylonN.castShadow = true;
  const pylonS = new THREE.Mesh(pylonGeo, palette.matWallTrim);
  pylonS.position.set(0, 1.44, 2.65);
  pylonS.castShadow = true;

  const coreGeo = tracker.trackGeo(new THREE.BoxGeometry(1.22, 2.22, 0.22));
  const coreN = new THREE.Mesh(coreGeo, palette.matAmber);
  coreN.position.set(0, 1.44, -2.65);
  const coreS = new THREE.Mesh(coreGeo, palette.matAmber);
  coreS.position.set(0, 1.44, 2.65);

  const topBeam = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.18, 0.3, 6.36)),
    palette.matFrameDark,
  );
  topBeam.position.set(0, 2.78, 0);
  const topLed = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.22, 0.12, 4.9)),
    palette.matAmber,
  );
  topLed.position.set(0, 2.78, 0);

  const shieldBarrierMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({
      color: '#fbbf24',
      transparent: true,
      opacity: 0.25,
      side: THREE.DoubleSide,
    }),
  );
  const shieldWall = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.12, 2.54, 4.4)),
    shieldBarrierMat,
  );
  shieldWall.position.set(0, 1.38, 0);

  archGroup.add(plinth, pylonN, pylonS, coreN, coreS, topBeam, topLed, shieldWall);
  root.add(archGroup);

  addOperatorFloorPad(root, palette, tracker, 5.4, -1.8, palette.matAmber, 0.65);
  addOperatorFloorPad(root, palette, tracker, 5.4, 1.8, palette.matAmber, 0.65);

  // NW Firewall Rule Consoles at (-5.4, -5.0) local
  addWorkstationDesk(root, palette, tracker, -7.0, -5.0, {
    dualMonitor: true,
    screenMatLeft: palette.matScreenRadar,
    screenMatRight: palette.matScreenCode,
    accentMat: palette.matAmber,
  });
  addWorkstationDesk(root, palette, tracker, -3.8, -5.0, {
    screenMatLeft: palette.matScreenScoreboard,
    accentMat: palette.matAmber,
  });
  addOfficeChair(root, palette, tracker, -7.0, -3.05, Math.PI);
  addOfficeChair(root, palette, tracker, -3.8, -3.05, Math.PI);

  // SW Historical Traffic Hunt Consoles at (-5.4, +5.0) local
  addWorkstationDesk(root, palette, tracker, -7.0, 5.0, {
    rotationY: Math.PI,
    dualMonitor: true,
    screenMatLeft: palette.matScreenRadar,
    screenMatRight: palette.matScreenDocker,
    accentMat: palette.matSky,
  });
  addWorkstationDesk(root, palette, tracker, -3.8, 5.0, {
    rotationY: Math.PI,
    screenMatLeft: palette.matScreenDiff,
    accentMat: palette.matSky,
  });
  addOfficeChair(root, palette, tracker, -7.0, 3.05, 0);
  addOfficeChair(root, palette, tracker, -3.8, 3.05, 0);

  addWallScreen(root, palette, tracker, -5.4, 1.75, -7.08, 3.6, 1.32, palette.matScreenRadar);
  addPlanter(root, palette, tracker, 8.8, -6.2, 0.85);
  addPlanter(root, palette, tracker, 8.8, 6.2, 0.85);

  return { ...shell, shieldBarrierMat };
}
