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
    tracker.trackGeo(new THREE.BoxGeometry(2.4, 1.6, 2.4)),
    palette.matFrameDark,
  );
  towerPlinth.position.set(-7.7, 0.8, -5.3);
  towerPlinth.castShadow = true;
  const towerCap = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(2.54, 0.14, 2.54)),
    palette.matWallTrim,
  );
  towerCap.position.set(-7.7, 1.66, -5.3);
  const mast = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.18, 0.24, 1.2, 8)),
    palette.matWallTrim,
  );
  mast.position.set(-7.7, 2.26, -5.3);
  root.add(towerPlinth, towerCap, mast);

  const radarDishGroup = new THREE.Group();
  radarDishGroup.position.set(-7.7, 2.86, -5.3);
  const dishBacking = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(1.15, 0.35, 0.42, 12)),
    palette.matDeskTop,
  );
  dishBacking.rotation.x = Math.PI / 3;
  dishBacking.castShadow = true;
  const dishRim = new THREE.Mesh(
    tracker.trackGeo(new THREE.TorusGeometry(1.15, 0.045, 6, 12)),
    palette.matSky,
  );
  dishRim.rotation.x = Math.PI / 3 + Math.PI / 2;
  dishRim.position.set(0, 0.11, 0.18);
  const feedNeedle = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 0.8, 6)),
    palette.matSky,
  );
  feedNeedle.rotation.x = Math.PI / 3;
  feedNeedle.position.set(0, 0.34, 0.46);
  radarDishGroup.add(dishBacking, dishRim, feedNeedle);
  root.add(radarDishGroup);

  // North-wall Dual Radar Telemetry Displays
  addWallScreen(root, palette, tracker, -1.6, 1.75, -7.08, 3.2, 1.35, palette.matScreenRadar);
  addWallScreen(root, palette, tracker, 3.2, 1.75, -7.08, 3.2, 1.35, palette.matScreenRadar);

  // 3 Watchdog Operator Workstations
  for (const dx of [-4.2, -1.0, 2.2]) {
    addWorkstationDesk(root, palette, tracker, dx, -4.8, {
      dualMonitor: true,
      screenMatLeft: palette.matScreenRadar,
      screenMatRight: palette.matScreenCode,
      accentMat: palette.matSky,
      withLamp: dx === 2.2,
    });
  }
  addOfficeChair(root, palette, tracker, -4.2, -2.4, Math.PI);
  addOfficeChair(root, palette, tracker, -1.0, -2.4, Math.PI);
  addOfficeChair(root, palette, tracker, 2.2, -2.4, Math.PI);

  // Threat Globe Table at (-5.4, +1.4) local -> (-33.4, -21.6) world
  const globeBase = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.9, 1.05, 0.76, 8)),
    palette.matFrameDark,
  );
  globeBase.position.set(-5.4, 0.38, 1.4);
  globeBase.castShadow = true;
  const globeOrb = new THREE.Mesh(
    tracker.trackGeo(new THREE.OctahedronGeometry(0.45, 1)),
    palette.matHoloGlass,
  );
  globeOrb.position.set(-5.4, 1.24, 1.4);
  const threatRingMesh = new THREE.Mesh(
    tracker.trackGeo(new THREE.TorusGeometry(0.75, 0.025, 6, 16)),
    palette.matSky,
  );
  threatRingMesh.rotation.x = Math.PI / 2;
  threatRingMesh.position.set(-5.4, 0.82, 1.4);
  root.add(globeBase, globeOrb, threatRingMesh);

  addPlanter(root, palette, tracker, 8.8, -6.2, 0.85);
  addPlanter(root, palette, tracker, -8.8, 6.2, 0.85);

  return { ...shell, radarDishGroup, threatRingMesh };
}
