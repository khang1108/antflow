import * as THREE from 'three';
import type { CampusRoomSpec } from '../../simulation/campusLayout';
import {
  addOfficeChair,
  addPlanter,
  addWallScreen,
  addWorkstationDesk,
} from '../shared/furniturePrimitives';
import type { OfficeSharedPalette } from '../shared/paletteAndTextures';
import type { ResourceTracker } from '../shared/resourceTracker';
import { buildStageRoomShell, type StageRoomShellHandle } from '../shared/roomShell';

export interface RadarTowerRoomHandle extends StageRoomShellHandle {
  radarDishGroup: THREE.Group;
  threatRingMesh: THREE.Mesh;
}

export function buildRadarTowerRoom(
  room: CampusRoomSpec,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
  gradientMap: THREE.DataTexture,
): RadarTowerRoomHandle {
  const shell = buildStageRoomShell(room, palette, tracker, {
    wallStyle: 'ribs',
    gradientMap,
  });
  const root = shell.group;

  // NW Corner Radar Antenna Mast + Rotating Dish
  const towerPlinth = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(3.2, 1.98, 3.2)),
    palette.matFrameDark,
  );
  towerPlinth.position.set(-7.5, 0.99, -5.1);
  towerPlinth.castShadow = true;
  const towerCap = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(3.4, 0.18, 3.4)),
    palette.matWallTrim,
  );
  towerCap.position.set(-7.5, 2.06, -5.1);
  const mast = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.28, 0.38, 1.45, 8)),
    palette.matWallTrim,
  );
  mast.position.set(-7.5, 2.72, -5.1);
  root.add(towerPlinth, towerCap, mast);

  const radarDishGroup = new THREE.Group();
  radarDishGroup.position.set(-7.5, 3.32, -5.1);
  const dishBacking = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(1.82, 0.54, 0.64, 12)),
    palette.matDeskTop,
  );
  dishBacking.rotation.x = Math.PI / 3;
  dishBacking.castShadow = true;
  const dishRim = new THREE.Mesh(
    tracker.trackGeo(new THREE.TorusGeometry(1.82, 0.075, 6, 12)),
    palette.matSky,
  );
  dishRim.rotation.x = Math.PI / 3 + Math.PI / 2;
  dishRim.position.set(0, 0.16, 0.26);
  const feedNeedle = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.085, 0.085, 1.18, 6)),
    palette.matSky,
  );
  feedNeedle.rotation.x = Math.PI / 3;
  feedNeedle.position.set(0, 0.52, 0.68);
  radarDishGroup.add(dishBacking, dishRim, feedNeedle);
  root.add(radarDishGroup);

  // Subtle console bank floor mat
  const consoleMat = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(10.4, 0.016, 3.9)),
    palette.matDeskPad,
  );
  consoleMat.position.set(-0.6, 0.013, -3.7);
  consoleMat.receiveShadow = true;
  root.add(consoleMat);

  // North-wall Dual Radar Telemetry Displays
  addWallScreen(root, palette, tracker, -1.6, 1.75, -7.08, 3.2, 1.35, palette.matScreenRadar);
  addWallScreen(root, palette, tracker, 3.2, 1.75, -7.08, 3.2, 1.35, palette.matScreenRadar);

  // 3 Watchdog Operator Workstations
  for (const dx of [-3.9, -0.6, 2.7]) {
    addWorkstationDesk(root, palette, tracker, dx, -4.8, {
      dualMonitor: true,
      screenMatLeft: palette.matScreenRadar,
      screenMatRight: palette.matScreenCode,
      accentMat: palette.matSky,
      withLamp: dx === 2.7,
    });
  }
  addOfficeChair(root, palette, tracker, -3.9, -2.15, Math.PI);
  addOfficeChair(root, palette, tracker, -0.6, -2.15, Math.PI);
  addOfficeChair(root, palette, tracker, 2.7, -2.15, Math.PI);

  // Threat Globe Table
  const globeBase = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(1.52, 1.72, 0.96, 8)),
    palette.matFrameDark,
  );
  globeBase.position.set(-5.3, 0.48, 1.5);
  globeBase.castShadow = true;
  const globeOrb = new THREE.Mesh(
    tracker.trackGeo(new THREE.OctahedronGeometry(0.78, 1)),
    palette.matHoloGlass,
  );
  globeOrb.position.set(-5.3, 1.62, 1.5);
  const threatRingMesh = new THREE.Mesh(
    tracker.trackGeo(new THREE.TorusGeometry(1.28, 0.045, 6, 16)),
    palette.matSky,
  );
  threatRingMesh.rotation.x = Math.PI / 2;
  threatRingMesh.position.set(-5.3, 1.06, 1.5);
  root.add(globeBase, globeOrb, threatRingMesh);

  addPlanter(root, palette, tracker, 8.8, -6.2, 0.85);
  addPlanter(root, palette, tracker, -8.8, 6.2, 0.85);

  return { ...shell, radarDishGroup, threatRingMesh };
}
