import * as THREE from 'three';
import type { CampusRoomSpec } from '../../simulation/campusLayout';
import {
  addDeskLamp,
  addOfficeChair,
  addOperatorFloorPad,
  addPlanter,
  addWallScreen,
  addWorkstationDesk,
} from '../shared/furniturePrimitives';
import type { OfficeSharedPalette } from '../shared/paletteAndTextures';
import type { ResourceTracker } from '../shared/resourceTracker';
import { buildStageRoomShell, type StageRoomShellHandle } from '../shared/roomShell';

export interface ApprovalHubRoomHandle extends StageRoomShellHandle {
  launchBeaconRing: THREE.Mesh;
}

export function buildApprovalHubRoom(
  room: CampusRoomSpec,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
  gradientMap: THREE.DataTexture,
): ApprovalHubRoomHandle {
  const shell = buildStageRoomShell(room, palette, tracker, {
    wallStyle: 'ribs',
    gradientMap,
  });
  const root = shell.group;

  // North Wall TT-77 Compliance & Draft PR Release Status Displays
  addWallScreen(root, palette, tracker, -5.2, 1.75, -7.08, 3.6, 1.35, palette.matScreenPrLaunch);
  addWallScreen(root, palette, tracker, 5.2, 1.75, -7.08, 3.6, 1.35, palette.matScreenScoreboard);

  // Ceremonial Human-in-the-Loop Sign-Off Desk at (+5.4, -3.8) local
  const signBase = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(4.2, 0.88, 1.2)),
    palette.matFrameDark,
  );
  signBase.position.set(5.4, 0.44, -3.8);
  signBase.castShadow = true;
  const signTop = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(4.36, 0.08, 1.32)),
    palette.matDeskTop,
  );
  signTop.position.set(5.4, 0.92, -3.8);
  const signTrim = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(4.38, 0.06, 0.1)),
    palette.matAmber,
  );
  signTrim.position.set(5.4, 0.92, -3.14);
  root.add(signBase, signTop, signTrim);

  // Twin PR Review Screens on Sign-Off Desk
  for (const sx of [4.4, 6.4]) {
    const bezel = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.84, 0.5, 0.06)),
      palette.matMonitorBody,
    );
    bezel.position.set(sx, 1.25, -3.9);
    const screen = new THREE.Mesh(
      tracker.trackGeo(new THREE.PlaneGeometry(0.74, 0.42)),
      palette.matScreenPrLaunch,
    );
    screen.position.set(sx, 1.25, -3.86);
    root.add(bezel, screen);
  }
  addDeskLamp(root, palette, tracker, 3.6, 0.96, -3.8);
  addOperatorFloorPad(root, palette, tracker, 4.4, -2.0, palette.matAmber, 0.65);
  addOperatorFloorPad(root, palette, tracker, 6.4, -2.0, palette.matEmerald, 0.65);

  // SE GitHub Draft PR Launchpad Pylon at (+7.0, +4.0) local
  const padPlinth = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(1.15, 1.3, 0.2, 8)),
    palette.matFrameDark,
  );
  padPlinth.position.set(7.0, 0.1, 4.0);
  const padPillar = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.58, 0.68, 1.15, 8)),
    palette.matWallTrim,
  );
  padPillar.position.set(7.0, 0.75, 4.0);
  padPillar.castShadow = true;
  const launchBeaconRing = new THREE.Mesh(
    tracker.trackGeo(new THREE.TorusGeometry(0.82, 0.04, 8, 16)),
    palette.matEmerald,
  );
  launchBeaconRing.rotation.x = Math.PI / 2;
  launchBeaconRing.position.set(7.0, 1.46, 4.0);
  const launchBeam = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.22, 0.22, 1.6, 8)),
    tracker.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#34d399',
        transparent: true,
        opacity: 0.28,
      }),
    ),
  );
  launchBeam.position.set(7.0, 2.15, 4.0);
  root.add(padPlinth, padPillar, launchBeaconRing, launchBeam);
  addOperatorFloorPad(root, palette, tracker, 4.4, 3.8, palette.matEmerald, 0.65);

  // SW Compliance Review Consoles & Chairs
  addWorkstationDesk(root, palette, tracker, -5.0, 4.1, {
    rotationY: Math.PI,
    dualMonitor: true,
    screenMatLeft: palette.matScreenPrLaunch,
    screenMatRight: palette.matScreenDiff,
    accentMat: palette.matEmerald,
  });
  addOfficeChair(root, palette, tracker, -5.8, 2.4, 0, true);
  addOfficeChair(root, palette, tracker, -4.0, 2.4, 0, true);

  addPlanter(root, palette, tracker, -8.8, -6.2, 0.85);
  addPlanter(root, palette, tracker, -8.8, 6.2, 0.85);

  return { ...shell, launchBeaconRing };
}
