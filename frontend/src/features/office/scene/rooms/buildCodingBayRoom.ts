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

  // Subtle workstation bank floor mats
  for (const [mx, mz] of [
    [-5.75, -4.55],
    [5.75, -4.55],
    [-5.75, 4.35],
    [5.75, 4.35],
  ] as const) {
    const mat = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(7.5, 0.016, 3.8)),
      palette.matDeskPad,
    );
    mat.position.set(mx, 0.013, mz);
    mat.receiveShadow = true;
    root.add(mat);
  }

  // 8 Dual-Monitor Engineering Workstations (4 pods of 2 desks, leaving central N-S & E-W aisles open)
  const deskSpecs: readonly { x: number; z: number; seatZ: number; lamp?: boolean; tower?: boolean }[] = [
    { x: -7.35, z: -5.35, seatZ: -3.75, lamp: true, tower: true },
    { x: -4.15, z: -5.35, seatZ: -3.75 },
    { x: 4.15, z: -5.35, seatZ: -3.75, tower: true },
    { x: 7.35, z: -5.35, seatZ: -3.75, lamp: true },
    { x: -7.35, z: 3.55, seatZ: 5.15, lamp: true },
    { x: -4.15, z: 3.55, seatZ: 5.15, tower: true },
    { x: 4.15, z: 3.55, seatZ: 5.15 },
    { x: 7.35, z: 3.55, seatZ: 5.15, lamp: true, tower: true },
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
