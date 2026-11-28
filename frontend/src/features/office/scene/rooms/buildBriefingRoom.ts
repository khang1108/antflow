import * as THREE from 'three';
import type { CampusRoomSpec } from '../../simulation/campusLayout';
import {
  addOfficeChair,
  addPlanter,
  addWallScreen,
} from '../shared/furniturePrimitives';
import type { OfficeSharedPalette } from '../shared/paletteAndTextures';
import type { ResourceTracker } from '../shared/resourceTracker';
import { buildStageRoomShell, type StageRoomShellHandle } from '../shared/roomShell';

export function buildBriefingRoom(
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

  // Panoramic 3-Screen North Wall (Bug Radar + Triage + Kanban)
  addWallScreen(root, palette, tracker, -5.2, 1.75, -7.08, 3.0, 1.32, palette.matScreenRadar);
  addWallScreen(root, palette, tracker, 0, 1.75, -7.08, 3.6, 1.42, palette.matScreenKanban);
  addWallScreen(root, palette, tracker, 5.2, 1.75, -7.08, 3.0, 1.32, palette.matScreenCode);

  // Head Briefing Lectern at (0, -4.7) local -> (0, -27.7) world
  const lecternBase = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.9, 0.94, 0.86)),
    palette.matFrameDark,
  );
  lecternBase.position.set(0, 0.47, -4.7);
  lecternBase.castShadow = true;
  const lecternTop = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(2.0, 0.08, 0.94)),
    palette.matDeskTop,
  );
  lecternTop.position.set(0, 0.98, -4.7);
  const lecternStrip = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.6, 0.04, 0.08)),
    palette.matPlatinum,
  );
  lecternStrip.position.set(0, 0.98, -4.22);
  root.add(lecternBase, lecternTop, lecternStrip);

  // Central Conference Table at (0, +0.2) local -> (0, -22.8) world
  const confTop = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(5.2, 0.1, 2.35)),
    palette.matDeskTop,
  );
  confTop.position.set(0, 0.72, 0.2);
  confTop.castShadow = true;
  confTop.receiveShadow = true;
  const confStrip = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(4.2, 0.02, 0.34)),
    palette.matPlatinum,
  );
  confStrip.position.set(0, 0.78, 0.2);
  const legGeo = tracker.trackGeo(new THREE.BoxGeometry(0.45, 0.67, 1.3));
  const legL = new THREE.Mesh(legGeo, palette.matFrameDark);
  legL.position.set(-1.6, 0.335, 0.2);
  const legR = new THREE.Mesh(legGeo, palette.matFrameDark);
  legR.position.set(1.6, 0.335, 0.2);
  root.add(confTop, confStrip, legL, legR);

  // Tabletop mini-laptops along conference table
  const laptopGeo = tracker.trackGeo(new THREE.BoxGeometry(0.42, 0.03, 0.3));
  for (const lx of [-1.8, 0, 1.8]) {
    const lapN = new THREE.Mesh(laptopGeo, palette.matMonitorBody);
    lapN.position.set(lx, 0.79, -0.45);
    const lapS = new THREE.Mesh(laptopGeo, palette.matMonitorBody);
    lapS.position.set(lx, 0.79, 0.85);
    root.add(lapN, lapS);
  }

  // 8 Briefing Chairs matching campusLayout.ts global coords
  for (const cx of [-1.8, 0, 1.8]) {
    addOfficeChair(root, palette, tracker, cx, -2.0, 0);
    addOfficeChair(root, palette, tracker, cx, 2.4, Math.PI);
  }
  addOfficeChair(root, palette, tracker, -3.7, 0.2, Math.PI / 2);
  addOfficeChair(root, palette, tracker, 3.7, 0.2, -Math.PI / 2);

  // Kanban Glassboard Stand at (+7.0, -4.6) local -> (+7.0, -27.6) world
  const wbStand = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.32, 0.72, 1.4)),
    palette.matFrameDark,
  );
  wbStand.position.set(7.0, 0.36, -4.6);
  const wbBoard = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.14, 1.36, 1.75)),
    palette.matWallTrim,
  );
  wbBoard.position.set(7.0, 1.35, -4.6);
  wbBoard.castShadow = true;
  const wbArt = new THREE.Mesh(
    tracker.trackGeo(new THREE.PlaneGeometry(1.56, 1.15)),
    palette.matWhiteboard,
  );
  wbArt.position.set(6.91, 1.35, -4.6);
  wbArt.rotation.y = -Math.PI / 2;
  root.add(wbStand, wbBoard, wbArt);

  addPlanter(root, palette, tracker, -8.8, -6.2, 0.85);
  addPlanter(root, palette, tracker, 8.8, -6.2, 0.85);

  return shell;
}
