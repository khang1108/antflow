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

  // Central CPG / Fleet Topology Hologram Table at (0, 0) local
  const holoCluster = addHoloGraphTable(root, palette, tracker, 0, 0, 1.25);

  // North Wall Fleet & CPG Architecture Screens
  addWallScreen(root, palette, tracker, -4.8, 1.75, -7.08, 3.0, 1.3, palette.matWhiteboard);
  addWallScreen(root, palette, tracker, 3.6, 1.75, -7.08, 3.0, 1.3, palette.matScreenCode);

  // 2 AST Analysis Terminals
  addWorkstationDesk(root, palette, tracker, -5.0, -5.1, {
    dualMonitor: true,
    screenMatLeft: palette.matScreenCode,
    screenMatRight: palette.matWhiteboard,
    accentMat: palette.matTeal,
    withLamp: true,
  });
  addOfficeChair(root, palette, tracker, -5.0, -3.4, Math.PI);

  addWorkstationDesk(root, palette, tracker, 4.0, -5.1, {
    dualMonitor: true,
    screenMatLeft: palette.matScreenDiff,
    screenMatRight: palette.matScreenCode,
    accentMat: palette.matTeal,
  });
  addOfficeChair(root, palette, tracker, 4.0, -3.4, Math.PI);

  // .env AES-256-GCM Encrypted Vault Rack at (+8.1, -4.9) local
  addServerRackUnit(root, palette, tracker, 8.1, -4.9, -Math.PI / 2, true);
  const vaultSeal = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.1, 0.5, 0.5)),
    palette.matTeal,
  );
  vaultSeal.position.set(7.6, 1.2, -4.9);
  root.add(vaultSeal);

  addPlanter(root, palette, tracker, -8.8, 6.2, 0.85);
  addPlanter(root, palette, tracker, 8.8, 6.2, 0.85);

  return { ...shell, holoCluster };
}
