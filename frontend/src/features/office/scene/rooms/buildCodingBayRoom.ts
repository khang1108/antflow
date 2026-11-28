import type * as THREE from 'three';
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

export function buildCodingBayRoom(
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

  // North wall Git Worktree Diff & Code Matrix flanking North doorway
  addWallScreen(root, palette, tracker, -5.6, 1.75, -7.08, 3.8, 1.35, palette.matScreenDiff);
  addWallScreen(root, palette, tracker, 5.6, 1.75, -7.08, 3.8, 1.35, palette.matScreenCode);

  // 8 Dual-Monitor Engineering Workstations (4 pods of 2 desks, leaving central N-S & E-W aisles open)
  const deskSpecs: readonly { x: number; z: number; seatZ: number; lamp?: boolean; tower?: boolean }[] = [
    { x: -7.2, z: -5.4, seatZ: -4.2, lamp: true, tower: true },
    { x: -4.2, z: -5.4, seatZ: -4.2 },
    { x: 4.2, z: -5.4, seatZ: -4.2, tower: true },
    { x: 7.2, z: -5.4, seatZ: -4.2, lamp: true },
    { x: -7.2, z: 3.6, seatZ: 4.8, lamp: true },
    { x: -4.2, z: 3.6, seatZ: 4.8, tower: true },
    { x: 4.2, z: 3.6, seatZ: 4.8 },
    { x: 7.2, z: 3.6, seatZ: 4.8, lamp: true, tower: true },
  ];

  deskSpecs.forEach((spec, idx) => {
    addWorkstationDesk(root, palette, tracker, spec.x, spec.z, {
      dualMonitor: true,
      screenMatLeft: palette.matScreenCode,
      screenMatRight: idx % 2 === 0 ? palette.matScreenDiff : palette.matScreenCode,
      accentMat: idx % 2 === 0 ? palette.matEmerald : palette.matSky,
      withLamp: spec.lamp,
      withTower: spec.tower,
    });
    addOfficeChair(root, palette, tracker, spec.x, spec.seatZ, Math.PI);
  });

  // Standing Pair-Review Pads in side aisles
  addOperatorFloorPad(root, palette, tracker, -5.7, 0.2, palette.matEmerald, 0.68);
  addOperatorFloorPad(root, palette, tracker, 5.7, 0.2, palette.matSky, 0.68);

  addPlanter(root, palette, tracker, -9.0, -6.5, 0.85);
  addPlanter(root, palette, tracker, 9.0, -6.5, 0.85);

  return shell;
}
