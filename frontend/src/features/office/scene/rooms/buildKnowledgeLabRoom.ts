import * as THREE from 'three';
import type { CampusRoomSpec } from '../../simulation/campusLayout';
import {
  addHoloGraphTable,
  addOfficeChair,
  addPlanter,
  addServerRackUnit,
  addWallScreen,
  addWorkstationDesk,
} from '../shared/furniturePrimitives';
import type { OfficeSharedPalette } from '../shared/paletteAndTextures';
import type { ResourceTracker } from '../shared/resourceTracker';
import { buildStageRoomShell, type StageRoomShellHandle } from '../shared/roomShell';

export interface KnowledgeLabRoomHandle extends StageRoomShellHandle {
  holoCluster: THREE.Group;
}

export function buildKnowledgeLabRoom(
  room: CampusRoomSpec,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
  gradientMap: THREE.DataTexture,
): KnowledgeLabRoomHandle {
  const shell = buildStageRoomShell(room, palette, tracker, {
    wallStyle: 'ribs',
    gradientMap,
  });
  const root = shell.group;

  // Central CPG / Fleet Topology Hologram Table + Floor Mat at (0, 0) local
  const holoPad = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(2.85, 2.92, 0.016, 12)),
    palette.matDeskPad,
  );
  holoPad.position.set(0, 0.013, 0);
  holoPad.receiveShadow = true;
  root.add(holoPad);
  const holoCluster = addHoloGraphTable(root, palette, tracker, 0, 0, 1.28);

  // North Wall Fleet & CPG Architecture Screens
  addWallScreen(root, palette, tracker, -4.8, 1.75, -7.08, 3.0, 1.3, palette.matWhiteboard);
  addWallScreen(root, palette, tracker, 3.6, 1.75, -7.08, 3.0, 1.3, palette.matScreenCode);

  // 2 AST Analysis Terminals
  addWorkstationDesk(root, palette, tracker, -5.2, -5.0, {
    dualMonitor: true,
    screenMatLeft: palette.matScreenCode,
    screenMatRight: palette.matWhiteboard,
    accentMat: palette.matTeal,
    withLamp: true,
  });
  addOfficeChair(root, palette, tracker, -5.2, -3.15, Math.PI);

  addWorkstationDesk(root, palette, tracker, 3.6, -5.0, {
    dualMonitor: true,
    screenMatLeft: palette.matScreenDiff,
    screenMatRight: palette.matScreenCode,
    accentMat: palette.matTeal,
  });
  addOfficeChair(root, palette, tracker, 3.6, -3.15, Math.PI);

  // .env AES-256-GCM Encrypted Vault Racks in NE
  addServerRackUnit(root, palette, tracker, 7.85, -5.5, -Math.PI / 2, true);
  addServerRackUnit(root, palette, tracker, 7.85, -3.7, -Math.PI / 2, false);
  const vaultSeal = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.14, 0.72, 0.72)),
    palette.matTeal,
  );
  vaultSeal.position.set(7.1, 1.38, -4.6);
  root.add(vaultSeal);

  addPlanter(root, palette, tracker, -8.8, 6.2, 0.85);
  addPlanter(root, palette, tracker, 8.8, 6.2, 0.85);

  return { ...shell, holoCluster };
}
