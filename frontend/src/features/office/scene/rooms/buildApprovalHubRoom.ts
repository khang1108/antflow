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

  // Ceremonial Human-in-the-Loop Sign-Off Desk at (+5.1, -3.8) local
  const signBase = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(5.6, 1.12, 1.82)),
    palette.matFrameDark,
  );
  signBase.position.set(5.1, 0.56, -3.8);
  signBase.castShadow = true;
  const signTop = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(5.84, 0.12, 1.96)),
    palette.matDeskTop,
  );
  signTop.position.set(5.1, 1.18, -3.8);
  const signTrim = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(5.88, 0.08, 0.14)),
    palette.matAmber,
  );
  signTrim.position.set(5.1, 1.18, -2.82);
  root.add(signBase, signTop, signTrim);

  // Twin PR Review Screens on Sign-Off Desk
  for (const sx of [3.9, 6.3]) {
    const bezel = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(1.38, 0.82, 0.08)),
      palette.matMonitorBody,
    );
    bezel.position.set(sx, 1.62, -3.92);
    const screen = new THREE.Mesh(
      tracker.trackGeo(new THREE.PlaneGeometry(1.24, 0.7)),
      palette.matScreenPrLaunch,
    );
    screen.position.set(sx, 1.62, -3.87);
    root.add(bezel, screen);
  }
  addDeskLamp(root, palette, tracker, 2.6, 1.24, -3.8);
  addOperatorFloorPad(root, palette, tracker, 4.4, -2.0, palette.matAmber, 0.65);
  addOperatorFloorPad(root, palette, tracker, 6.4, -2.0, palette.matEmerald, 0.65);

  // SE GitHub Draft PR Launchpad Pylon at (+6.9, +4.0) local
  const padPlinth = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(1.95, 2.15, 0.28, 8)),
    palette.matFrameDark,
  );
  padPlinth.position.set(6.9, 0.14, 4.0);
  const padPillar = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(1.04, 1.2, 1.56, 8)),
    palette.matWallTrim,
  );
  padPillar.position.set(6.9, 0.98, 4.0);
  padPillar.castShadow = true;
  const launchBeaconRing = new THREE.Mesh(
    tracker.trackGeo(new THREE.TorusGeometry(1.42, 0.07, 8, 16)),
    palette.matEmerald,
  );
  launchBeaconRing.rotation.x = Math.PI / 2;
  launchBeaconRing.position.set(6.9, 1.84, 4.0);
  const launchBeam = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.42, 0.42, 2.1, 8)),
    tracker.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#34d399',
        transparent: true,
        opacity: 0.28,
      }),
    ),
  );
  launchBeam.position.set(6.9, 2.58, 4.0);
  root.add(padPlinth, padPillar, launchBeaconRing, launchBeam);
  addOperatorFloorPad(root, palette, tracker, 4.4, 3.8, palette.matEmerald, 0.65);

  // SW Compliance Review Consoles & Chairs (paired desks)
  addWorkstationDesk(root, palette, tracker, -6.8, 4.25, {
    rotationY: Math.PI,
    dualMonitor: true,
    screenMatLeft: palette.matScreenPrLaunch,
    screenMatRight: palette.matScreenDiff,
    accentMat: palette.matEmerald,
  });
  addWorkstationDesk(root, palette, tracker, -3.6, 4.25, {
    rotationY: Math.PI,
    screenMatLeft: palette.matScreenScoreboard,
    accentMat: palette.matAmber,
  });
  addOfficeChair(root, palette, tracker, -6.8, 2.25, 0, true);
  addOfficeChair(root, palette, tracker, -3.6, 2.25, 0, true);

  addPlanter(root, palette, tracker, -8.8, -6.2, 0.85);
  addPlanter(root, palette, tracker, -8.8, 6.2, 0.85);

  return { ...shell, launchBeaconRing };
}
