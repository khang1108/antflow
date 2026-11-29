import * as THREE from 'three';
import type { CampusRoomSpec } from '../../simulation/campusLayout';
import {
  addOfficeChair,
  addOperatorFloorPad,
  addPlanter,
  addServerRackUnit,
  addWallScreen,
  addWorkstationDesk,
} from '../shared/furniturePrimitives';
import type { OfficeSharedPalette } from '../shared/paletteAndTextures';
import type { ResourceTracker } from '../shared/resourceTracker';
import { buildStageRoomShell, type StageRoomShellHandle } from '../shared/roomShell';

export function buildDockerStationRoom(
  room: CampusRoomSpec,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
  gradientMap: THREE.DataTexture,
): StageRoomShellHandle {
  const shell = buildStageRoomShell(room, palette, tracker, {
    wallStyle: 'ribs',
    gradientMap,
  });
  const root = shell.group;

  // Corrugated Docker Container Sandbox Modules (NW & SW) with --network=none Amber Airgap Collar
  const addDockerContainerPod = (
    x: number,
    z: number,
    bodyMat: THREE.Material,
    accentMat: THREE.Material,
  ) => {
    const pod = new THREE.Group();
    pod.position.set(x, 0, z);

    const plinth = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(4.55, 0.18, 3.18)),
      palette.matFrameDark,
    );
    plinth.position.y = 0.09;

    const airgapCollar = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(4.72, 0.07, 3.35)),
      palette.matAmber,
    );
    airgapCollar.position.y = 0.19;

    const containerBody = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(4.2, 2.22, 2.78)),
      bodyMat,
    );
    containerBody.position.y = 1.28;
    containerBody.castShadow = true;

    // Corrugated steel ribs along front/back & top
    const ribGeo = tracker.trackGeo(new THREE.BoxGeometry(0.22, 2.04, 2.9));
    for (let rx = -1.6; rx <= 1.6; rx += 0.64) {
      const rib = new THREE.Mesh(ribGeo, bodyMat);
      rib.position.set(rx, 1.28, 0);
      pod.add(rib);
    }

    // Corner frame bars + status strip
    const topFrame = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(4.32, 0.14, 2.9)),
      palette.matWallTrim,
    );
    topFrame.position.y = 2.44;

    const statusBadge = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.14, 1.32, 1.8)),
      accentMat,
    );
    statusBadge.position.set(2.12, 1.3, 0);

    pod.add(plinth, airgapCollar, containerBody, topFrame, statusBadge);
    root.add(pod);
  };

  addDockerContainerPod(-6.3, -4.45, palette.matContainerSky, palette.matSky);
  addDockerContainerPod(-6.3, 4.15, palette.matContainerEmerald, palette.matEmerald);

  addOperatorFloorPad(root, palette, tracker, -3.5, -4.45, palette.matSky, 0.62);
  addOperatorFloorPad(root, palette, tracker, -3.5, 4.15, palette.matEmerald, 0.62);

  // NE 42U Server Rack Row (4 tall racks + overhead cable tray)
  for (let i = 0; i < 4; i++) {
    addServerRackUnit(root, palette, tracker, 3.1 + i * 1.52, -5.35, 0, i % 2 === 1);
  }
  const cableTray = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(6.2, 0.12, 1.28)),
    palette.matWallTrim,
  );
  cableTray.position.set(5.38, 2.6, -5.35);
  root.add(cableTray);
  addOperatorFloorPad(root, palette, tracker, 4.6, -3.5, palette.matAmber, 0.62);
  addOperatorFloorPad(root, palette, tracker, 7.2, -3.5, palette.matSky, 0.62);

  // SE Build & Staging Canary Consoles (2 desks facing South +Z)
  addWorkstationDesk(root, palette, tracker, 3.6, 4.35, {
    rotationY: Math.PI,
    dualMonitor: true,
    screenMatLeft: palette.matScreenDocker,
    screenMatRight: palette.matScreenScoreboard,
    accentMat: palette.matSky,
  });
  addWorkstationDesk(root, palette, tracker, 6.8, 4.35, {
    rotationY: Math.PI,
    screenMatLeft: palette.matScreenDocker,
    accentMat: palette.matEmerald,
    withLamp: true,
  });
  addOfficeChair(root, palette, tracker, 3.6, 2.25, 0);
  addOfficeChair(root, palette, tracker, 6.8, 2.25, 0);

  // Mid-West Sandbox Telemetry Terminal
  addWorkstationDesk(root, palette, tracker, -6.0, -0.3, {
    dualMonitor: true,
    screenMatLeft: palette.matScreenDocker,
    screenMatRight: palette.matScreenCode,
    accentMat: palette.matAmber,
  });
  addOfficeChair(root, palette, tracker, -6.0, -2.15, Math.PI);
  addOfficeChair(root, palette, tracker, -6.0, 1.65, 0);

  addWallScreen(root, palette, tracker, -5.6, 1.75, -7.08, 3.6, 1.32, palette.matScreenDocker);
  addWallScreen(root, palette, tracker, 5.6, 1.75, -7.08, 3.6, 1.32, palette.matScreenDocker);
  addPlanter(root, palette, tracker, -9.0, -6.5, 0.8);

  return shell;
}
