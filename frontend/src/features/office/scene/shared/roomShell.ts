import { addRoomWallDetails } from './shell/wallDetails';
import { addRoomDoorwayWalls } from './shell/doorwayWalls';
import * as THREE from 'three';
import { type CampusRoomSpec } from '../../simulation/campusLayout';
import type { OfficeSharedPalette } from './paletteAndTextures';
import type { ResourceTracker } from './resourceTracker';
import {
  createChamferedSlabGeometry,
  createChamferedRingGeometry,
} from './shell/chamferedGeometry';

export {
  createChamferedSlabGeometry,
  createChamferedRingGeometry,
} from './shell/chamferedGeometry';

export { buildCampusWalkwayBridge } from './shell/walkwayBridge';

export interface StageRoomShellHandle {
  group: THREE.Group;
  statusMat: THREE.MeshBasicMaterial;
  accentColor: string;
}

export interface BuildStageRoomShellOptions {
  useLoungeFloor?: boolean;
  wallStyle?: 'windows' | 'ribs' | 'open';
  gradientMap: THREE.DataTexture;
}

export function buildStageRoomShell(
  room: CampusRoomSpec,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
  options: BuildStageRoomShellOptions,
): StageRoomShellHandle {
  const group = new THREE.Group();
  group.name = `StageRoom_${room.id}`;
  group.position.set(room.centerX, 0, room.centerZ);

  const w = room.width;
  const d = room.depth;
  const hw = w / 2;
  const hd = d / 2;
  const wallH = 2.95;
  const wallT = 0.35;

  // 1. Floor slab + chamfered island pedestal
  const floorMat = options.useLoungeFloor ? palette.matFloorLounge : palette.matFloorSlate;
  const floorMesh = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(w, 0.45, d)),
    floorMat,
  );
  floorMesh.position.set(0, -0.225, 0);
  floorMesh.receiveShadow = true;
  group.add(floorMesh);

  const pedW = w + 1.5;
  const pedD = d + 1.5;
  const pedestal = new THREE.Mesh(
    tracker.trackGeo(createChamferedSlabGeometry(pedW, 0.28, pedD, 0.72)),
    [palette.matPedestalTop, palette.matPedestalSide],
  );
  pedestal.position.set(0, -0.52, 0);
  pedestal.castShadow = true;
  pedestal.receiveShadow = true;
  group.add(pedestal);

  const statusMat = tracker.trackMat(
    new THREE.MeshBasicMaterial({ color: room.accentColor }),
  );
  const perimeterFrame = new THREE.Mesh(
    tracker.trackGeo(
      createChamferedRingGeometry(
        pedW + 0.3,
        pedD + 0.3,
        pedW + 0.06,
        pedD + 0.06,
        0.06,
        0.84,
        0.74,
      ),
    ),
    statusMat,
  );
  perimeterFrame.position.set(0, -0.35, 0);
  group.add(perimeterFrame);

  // Subtle floor zone pad inside perimeter
  const zoneBorderMat = tracker.trackMat(
    new THREE.MeshToonMaterial({
      color: room.borderTint,
      gradientMap: options.gradientMap,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const zoneFillMat = tracker.trackMat(
    new THREE.MeshToonMaterial({
      color: room.floorTint,
      gradientMap: options.gradientMap,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const padOuter = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(w - 1.4, 0.016, d - 1.4)),
    zoneBorderMat,
  );
  padOuter.position.set(0, 0.008, 0);
  padOuter.receiveShadow = true;
  const padInner = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(w - 1.64, 0.018, d - 1.64)),
    zoneFillMat,
  );
  padInner.position.set(0, 0.01, 0);
  padInner.receiveShadow = true;
  group.add(padOuter, padInner);

  // 2. Corner status bollards outside room walls
  const bollardBaseGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.14, 0.18, 0.32, 8));
  const bollardBeaconGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.13, 0.13, 0.1, 8));
  const bollardCapGeo = tracker.trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 0.1, 8));
  const cornerOffsets: readonly [number, number][] = [
    [-hw - 0.45, -hd - 0.45],
    [hw + 0.45, -hd - 0.45],
    [-hw - 0.45, hd + 0.45],
    [hw + 0.45, hd + 0.45],
  ];
  for (const [bx, bz] of cornerOffsets) {
    const bollard = new THREE.Group();
    bollard.position.set(bx, 0, bz);
    const post = new THREE.Mesh(bollardBaseGeo, palette.matFrameDark);
    post.position.y = -0.2;
    const beacon = new THREE.Mesh(bollardBeaconGeo, statusMat);
    beacon.position.y = 0.01;
    const cap = new THREE.Mesh(bollardCapGeo, palette.matWallTrim);
    cap.position.y = 0.11;
    bollard.add(post, beacon, cap);
    group.add(bollard);
  }

  addRoomDoorwayWalls(hd, wallT, tracker, wallH, palette, group, room, hw, statusMat);

  addRoomWallDetails(options, room, tracker, w, palette, hd, wallT, group, wallH, hw);

  return { group, statusMat, accentColor: room.accentColor };
}
