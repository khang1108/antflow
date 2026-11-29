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

  // Head Briefing Lectern at (0, -4.75) local
  const lecternBase = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(2.95, 1.16, 1.28)),
    palette.matFrameDark,
  );
  lecternBase.position.set(0, 0.58, -4.75);
  lecternBase.castShadow = true;
  const lecternTop = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(3.12, 0.12, 1.4)),
    palette.matDeskTop,
  );
  lecternTop.position.set(0, 1.2, -4.75);
  const lecternStrip = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(2.4, 0.06, 0.12)),
    palette.matPlatinum,
  );
  lecternStrip.position.set(0, 1.2, -4.04);
  root.add(lecternBase, lecternTop, lecternStrip);

  // Central Conference Floor Rug + Table at (0, +0.25) local
  const confRug = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(10.2, 0.016, 6.8)),
    palette.matDeskPad,
  );
  confRug.position.set(0, 0.013, 0.25);
  confRug.receiveShadow = true;
  root.add(confRug);

  const confTop = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(7.2, 0.14, 3.35)),
    palette.matDeskTop,
  );
  confTop.position.set(0, 0.84, 0.25);
  confTop.castShadow = true;
  confTop.receiveShadow = true;
  const confStrip = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(5.8, 0.03, 0.56)),
    palette.matPlatinum,
  );
  confStrip.position.set(0, 0.92, 0.25);
  const legGeo = tracker.trackGeo(new THREE.BoxGeometry(0.72, 0.78, 2.05));
  const legL = new THREE.Mesh(legGeo, palette.matFrameDark);
  legL.position.set(-2.3, 0.39, 0.25);
  const legR = new THREE.Mesh(legGeo, palette.matFrameDark);
  legR.position.set(2.3, 0.39, 0.25);
  root.add(confTop, confStrip, legL, legR);

  // Tabletop mini-laptops along conference table
  const laptopGeo = tracker.trackGeo(new THREE.BoxGeometry(0.72, 0.05, 0.48));
  for (const lx of [-2.35, 0, 2.35]) {
    const lapN = new THREE.Mesh(laptopGeo, palette.matMonitorBody);
    lapN.position.set(lx, 0.93, -0.72);
    const lapS = new THREE.Mesh(laptopGeo, palette.matMonitorBody);
    lapS.position.set(lx, 0.93, 1.22);
    root.add(lapN, lapS);
  }

  // 8 Briefing Chairs matching campusLayout.ts global coords
  for (const cx of [-2.35, 0, 2.35]) {
    addOfficeChair(root, palette, tracker, cx, -2.55, 0);
    addOfficeChair(root, palette, tracker, cx, 3.05, Math.PI);
  }
  addOfficeChair(root, palette, tracker, -4.55, 0.25, Math.PI / 2);
  addOfficeChair(root, palette, tracker, 4.55, 0.25, -Math.PI / 2);

  // Kanban Glassboard Stand at (+7.0, -4.5) local
  const wbStand = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.52, 0.86, 2.25)),
    palette.matFrameDark,
  );
  wbStand.position.set(7.0, 0.43, -4.5);
  const wbBoard = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.22, 1.92, 2.85)),
    palette.matWallTrim,
  );
  wbBoard.position.set(7.0, 1.66, -4.5);
  wbBoard.castShadow = true;
  const wbArt = new THREE.Mesh(
    tracker.trackGeo(new THREE.PlaneGeometry(2.6, 1.64)),
    palette.matWhiteboard,
  );
  wbArt.position.set(6.87, 1.66, -4.5);
  wbArt.rotation.y = -Math.PI / 2;
  root.add(wbStand, wbBoard, wbArt);

  addPlanter(root, palette, tracker, -8.8, -6.2, 0.85);
  addPlanter(root, palette, tracker, 8.8, -6.2, 0.85);

  return shell;
}
