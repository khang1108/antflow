import type { StageRoomId, WorldAnchor } from '../model/types';
import { STAGE_ROOM_META } from '../model/tokens';

export const CAMPUS_MIN_X = -30;
export const CAMPUS_MAX_X = 30;
export const CAMPUS_MIN_Z = -24;
export const CAMPUS_MAX_Z = 24;
export const CAMPUS_GRID_CELL_SIZE = 0.5;
export const CAMPUS_GRID_COLS = Math.round((CAMPUS_MAX_X - CAMPUS_MIN_X) / CAMPUS_GRID_CELL_SIZE);
export const CAMPUS_GRID_ROWS = Math.round((CAMPUS_MAX_Z - CAMPUS_MIN_Z) / CAMPUS_GRID_CELL_SIZE);

export const DOORWAY_HALF_SPAN = 1.8;
export const BRIDGE_WALK_HALF_WIDTH = 1.4;

export interface CampusRoomDoorways {
  north?: boolean;
  south?: boolean;
  east?: boolean;
  west?: boolean;
}

export interface CampusRoomSpec {
  id: StageRoomId;
  centerX: number;
  centerZ: number;
  width: number;
  depth: number;
  accentColor: string;
  floorTint: string;
  borderTint: string;
  doorways: CampusRoomDoorways;
}

export interface CampusBridgeSpec {
  id: string;
  fromRoom: StageRoomId;
  toRoom: StageRoomId;
  orientation: 'horizontal' | 'vertical';
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  width: number;
}

export interface CampusObstacleBox {
  id: string;
  roomId: StageRoomId;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const CAMPUS_ROOMS: readonly CampusRoomSpec[] = [
  {
    id: 'red',
    centerX: -15,
    centerZ: -12,
    width: 20,
    depth: 15,
    accentColor: STAGE_ROOM_META.red.accentColor,
    floorTint: STAGE_ROOM_META.red.floorTint,
    borderTint: STAGE_ROOM_META.red.borderTint,
    doorways: { east: true, south: true },
  },
  {
    id: 'blue',
    centerX: 15,
    centerZ: -12,
    width: 20,
    depth: 15,
    accentColor: STAGE_ROOM_META.blue.accentColor,
    floorTint: STAGE_ROOM_META.blue.floorTint,
    borderTint: STAGE_ROOM_META.blue.borderTint,
    doorways: { west: true, south: true },
  },
  {
    id: 'arbiter',
    centerX: -15,
    centerZ: 12,
    width: 20,
    depth: 15,
    accentColor: STAGE_ROOM_META.arbiter.accentColor,
    floorTint: STAGE_ROOM_META.arbiter.floorTint,
    borderTint: STAGE_ROOM_META.arbiter.borderTint,
    doorways: { north: true, east: true },
  },
  {
    id: 'intel',
    centerX: 15,
    centerZ: 12,
    width: 20,
    depth: 15,
    accentColor: STAGE_ROOM_META.intel.accentColor,
    floorTint: STAGE_ROOM_META.intel.floorTint,
    borderTint: STAGE_ROOM_META.intel.borderTint,
    doorways: { north: true, west: true },
  },
];

export const CAMPUS_ROOMS_BY_ID: ReadonlyMap<StageRoomId, CampusRoomSpec> = new Map(
  CAMPUS_ROOMS.map((room) => [room.id, room]),
);

export const CAMPUS_BRIDGES: readonly CampusBridgeSpec[] = [
  {
    id: 'bridge-red-blue',
    fromRoom: 'red',
    toRoom: 'blue',
    orientation: 'horizontal',
    x1: -5,
    z1: -12,
    x2: 5,
    z2: -12,
    width: 3.4,
  },
  {
    id: 'bridge-arbiter-intel',
    fromRoom: 'arbiter',
    toRoom: 'intel',
    orientation: 'horizontal',
    x1: -5,
    z1: 12,
    x2: 5,
    z2: 12,
    width: 3.4,
  },
  {
    id: 'bridge-red-arbiter',
    fromRoom: 'red',
    toRoom: 'arbiter',
    orientation: 'vertical',
    x1: -15,
    z1: -4.5,
    x2: -15,
    z2: 4.5,
    width: 3.4,
  },
  {
    id: 'bridge-blue-intel',
    fromRoom: 'blue',
    toRoom: 'intel',
    orientation: 'vertical',
    x1: 15,
    z1: -4.5,
    x2: 15,
    z2: 4.5,
    width: 3.4,
  },
];

function anchorInRoom(
  roomId: StageRoomId,
  centerX: number,
  centerZ: number,
  id: string,
  localX: number,
  localZ: number,
  rotationY: number,
  interactionType: WorldAnchor['interactionType'],
  pairedAnchorId?: string,
): WorldAnchor {
  return {
    id,
    zoneId: roomId,
    position: { x: centerX + localX, y: 0, z: centerZ + localZ },
    rotationY,
    interactionType,
    ...(pairedAnchorId ? { pairedAnchorId } : {}),
  };
}

function obstacleInRoom(
  roomId: StageRoomId,
  centerX: number,
  centerZ: number,
  id: string,
  minLx: number,
  maxLx: number,
  minLz: number,
  maxLz: number,
): CampusObstacleBox {
  return {
    id,
    roomId,
    minX: centerX + minLx,
    maxX: centerX + maxLx,
    minZ: centerZ + minLz,
    maxZ: centerZ + maxLz,
  };
}

export const CAMPUS_ANCHORS: readonly WorldAnchor[] = [
  // 1. Red Team Lab (-15, -12) — reused Docker Station interior (local coords match buildDockerStationRoom)
  anchorInRoom('red', -15, -12, 'red-console-01', 4.2, 2.4, 0, 'seat'),
  anchorInRoom('red', -15, -12, 'red-console-02', 6.8, 2.4, 0, 'seat'),
  anchorInRoom('red', -15, -12, 'red-console-03', -6.2, -2.1, 0, 'seat'),
  anchorInRoom('red', -15, -12, 'red-console-04', -6.2, 1.6, Math.PI, 'seat'),
  anchorInRoom('red', -15, -12, 'red-pod-01', -3.8, -4.4, -Math.PI / 2, 'review'),
  anchorInRoom('red', -15, -12, 'red-pod-02', -3.8, 4.1, -Math.PI / 2, 'review'),
  anchorInRoom('red', -15, -12, 'red-rack-01', 4.8, -3.6, Math.PI, 'review'),
  anchorInRoom('red', -15, -12, 'red-rack-02', 7.2, -3.6, Math.PI, 'review'),

  // 2. Blue Team Bay (+15, -12) — reused Coding Bay interior (8 desks + 8 seats + 2 collab stands)
  anchorInRoom('blue', 15, -12, 'blue-desk-01', -7.2, -5.4, 0, 'desk', 'blue-seat-01'),
  anchorInRoom('blue', 15, -12, 'blue-desk-02', -4.2, -5.4, 0, 'desk', 'blue-seat-02'),
  anchorInRoom('blue', 15, -12, 'blue-desk-03', 4.2, -5.4, 0, 'desk', 'blue-seat-03'),
  anchorInRoom('blue', 15, -12, 'blue-desk-04', 7.2, -5.4, 0, 'desk', 'blue-seat-04'),
  anchorInRoom('blue', 15, -12, 'blue-desk-05', -7.2, 3.6, 0, 'desk', 'blue-seat-05'),
  anchorInRoom('blue', 15, -12, 'blue-desk-06', -4.2, 3.6, 0, 'desk', 'blue-seat-06'),
  anchorInRoom('blue', 15, -12, 'blue-desk-07', 4.2, 3.6, 0, 'desk', 'blue-seat-07'),
  anchorInRoom('blue', 15, -12, 'blue-desk-08', 7.2, 3.6, 0, 'desk', 'blue-seat-08'),

  anchorInRoom('blue', 15, -12, 'blue-seat-01', -7.2, -4.2, Math.PI, 'seat', 'blue-desk-01'),
  anchorInRoom('blue', 15, -12, 'blue-seat-02', -4.2, -4.2, Math.PI, 'seat', 'blue-desk-02'),
  anchorInRoom('blue', 15, -12, 'blue-seat-03', 4.2, -4.2, Math.PI, 'seat', 'blue-desk-03'),
  anchorInRoom('blue', 15, -12, 'blue-seat-04', 7.2, -4.2, Math.PI, 'seat', 'blue-desk-04'),
  anchorInRoom('blue', 15, -12, 'blue-seat-05', -7.2, 4.8, Math.PI, 'seat', 'blue-desk-05'),
  anchorInRoom('blue', 15, -12, 'blue-seat-06', -4.2, 4.8, Math.PI, 'seat', 'blue-desk-06'),
  anchorInRoom('blue', 15, -12, 'blue-seat-07', 4.2, 4.8, Math.PI, 'seat', 'blue-desk-07'),
  anchorInRoom('blue', 15, -12, 'blue-seat-08', 7.2, 4.8, Math.PI, 'seat', 'blue-desk-08'),
  anchorInRoom('blue', 15, -12, 'blue-stand-01', -5.7, 0.2, 0, 'collab'),
  anchorInRoom('blue', 15, -12, 'blue-stand-02', 5.7, 0.2, 0, 'collab'),

  // 3. Arbiter Chamber (-15, +12) — reused Knowledge Lab interior
  anchorInRoom('arbiter', -15, 12, 'arbiter-holo-01', -2.3, 0, Math.PI / 2, 'collab'),
  anchorInRoom('arbiter', -15, 12, 'arbiter-holo-02', 2.3, 0, -Math.PI / 2, 'collab'),
  anchorInRoom('arbiter', -15, 12, 'arbiter-holo-03', 0, 2.3, Math.PI, 'collab'),
  anchorInRoom('arbiter', -15, 12, 'arbiter-seat-01', -5.0, -3.4, Math.PI, 'seat'),
  anchorInRoom('arbiter', -15, 12, 'arbiter-seat-02', 4.0, -3.4, Math.PI, 'seat'),
  anchorInRoom('arbiter', -15, 12, 'arbiter-vault-01', 6.2, -4.8, Math.PI / 2, 'review'),

  // 4. Threat Intel Tower (+15, +12) — reused Radar Tower interior
  anchorInRoom('intel', 15, 12, 'intel-console-01', -4.2, -2.4, Math.PI, 'seat'),
  anchorInRoom('intel', 15, 12, 'intel-console-02', -1.0, -2.4, Math.PI, 'seat'),
  anchorInRoom('intel', 15, 12, 'intel-console-03', 2.2, -2.4, Math.PI, 'seat'),
  anchorInRoom('intel', 15, 12, 'intel-map-01', -3.2, 1.4, -Math.PI / 2, 'collab'),
  anchorInRoom('intel', 15, 12, 'intel-map-02', -5.4, 3.5, Math.PI, 'collab'),
  anchorInRoom('intel', 15, 12, 'intel-watch-01', 5.4, 2.5, -Math.PI / 4, 'review'),
];

function buildRoomWallObstacles(room: CampusRoomSpec): CampusObstacleBox[] {
  const hw = room.width / 2;
  const hd = room.depth / 2;
  const minX = room.centerX - hw;
  const maxX = room.centerX + hw;
  const minZ = room.centerZ - hd;
  const maxZ = room.centerZ + hd;
  const wallT = 0.45;
  const out: CampusObstacleBox[] = [];

  if (room.doorways.north) {
    out.push(
      { id: `${room.id}-wall-n-w`, roomId: room.id, minX, maxX: room.centerX - DOORWAY_HALF_SPAN, minZ, maxZ: minZ + wallT },
      { id: `${room.id}-wall-n-e`, roomId: room.id, minX: room.centerX + DOORWAY_HALF_SPAN, maxX, minZ, maxZ: minZ + wallT },
    );
  } else {
    out.push({ id: `${room.id}-wall-n`, roomId: room.id, minX, maxX, minZ, maxZ: minZ + wallT });
  }

  if (room.doorways.west) {
    out.push(
      { id: `${room.id}-wall-w-n`, roomId: room.id, minX, maxX: minX + wallT, minZ, maxZ: room.centerZ - DOORWAY_HALF_SPAN },
      { id: `${room.id}-wall-w-s`, roomId: room.id, minX, maxX: minX + wallT, minZ: room.centerZ + DOORWAY_HALF_SPAN, maxZ },
    );
  } else {
    out.push({ id: `${room.id}-wall-w`, roomId: room.id, minX, maxX: minX + wallT, minZ, maxZ });
  }

  if (room.doorways.east) {
    out.push(
      { id: `${room.id}-edge-e-n`, roomId: room.id, minX: maxX - 0.3, maxX, minZ, maxZ: room.centerZ - DOORWAY_HALF_SPAN },
      { id: `${room.id}-edge-e-s`, roomId: room.id, minX: maxX - 0.3, maxX, minZ: room.centerZ + DOORWAY_HALF_SPAN, maxZ },
    );
  } else {
    out.push({ id: `${room.id}-edge-e`, roomId: room.id, minX: maxX - 0.3, maxX, minZ, maxZ });
  }

  if (room.doorways.south) {
    out.push(
      { id: `${room.id}-edge-s-w`, roomId: room.id, minX, maxX: room.centerX - DOORWAY_HALF_SPAN, minZ: maxZ - 0.3, maxZ },
      { id: `${room.id}-edge-s-e`, roomId: room.id, minX: room.centerX + DOORWAY_HALF_SPAN, maxX, minZ: maxZ - 0.3, maxZ },
    );
  } else {
    out.push({ id: `${room.id}-edge-s`, roomId: room.id, minX, maxX, minZ: maxZ - 0.3, maxZ });
  }

  return out;
}

const BLUE_DESK_OFFSETS = [
  { id: 'blue-desk-01', lx: -7.2, lz: -5.4 },
  { id: 'blue-desk-02', lx: -4.2, lz: -5.4 },
  { id: 'blue-desk-03', lx: 4.2, lz: -5.4 },
  { id: 'blue-desk-04', lx: 7.2, lz: -5.4 },
  { id: 'blue-desk-05', lx: -7.2, lz: 3.6 },
  { id: 'blue-desk-06', lx: -4.2, lz: 3.6 },
  { id: 'blue-desk-07', lx: 4.2, lz: 3.6 },
  { id: 'blue-desk-08', lx: 7.2, lz: 3.6 },
] as const;

export const CAMPUS_OBSTACLES: readonly CampusObstacleBox[] = [
  ...CAMPUS_ROOMS.flatMap(buildRoomWallObstacles),

  // Red Team Lab (-15, -12) furniture
  obstacleInRoom('red', -15, -12, 'red-pod-1', -8.4, -4.8, -5.8, -3.2),
  obstacleInRoom('red', -15, -12, 'red-pod-2', -8.4, -4.8, 2.8, 5.4),
  obstacleInRoom('red', -15, -12, 'red-rack-row', 3.6, 8.4, -6.2, -4.6),
  obstacleInRoom('red', -15, -12, 'red-console-se', 3.0, 8.4, 3.4, 5.2),
  obstacleInRoom('red', -15, -12, 'red-console-mid', -8.0, -4.4, -1.2, 0.6),

  // Blue Team Bay (+15, -12) desks
  ...BLUE_DESK_OFFSETS.map((d) =>
    obstacleInRoom('blue', 15, -12, `obs-${d.id}`, d.lx - 0.92, d.lx + 0.92, d.lz - 0.48, d.lz + 0.48),
  ),

  // Arbiter Chamber (-15, +12) furniture
  obstacleInRoom('arbiter', -15, 12, 'arbiter-holo-table', -1.4, 1.4, -1.4, 1.4),
  obstacleInRoom('arbiter', -15, 12, 'arbiter-desk-1', -6.4, -3.6, -5.8, -4.4),
  obstacleInRoom('arbiter', -15, 12, 'arbiter-desk-2', 2.6, 5.4, -5.8, -4.4),
  obstacleInRoom('arbiter', -15, 12, 'arbiter-vault-rack', 7.2, 9.0, -6.2, -3.6),

  // Threat Intel Tower (+15, +12) furniture
  obstacleInRoom('intel', 15, 12, 'intel-dish-plinth', -9.2, -6.2, -6.8, -3.8),
  obstacleInRoom('intel', 15, 12, 'intel-desk-curved', -5.6, 3.6, -5.8, -3.8),
  obstacleInRoom('intel', 15, 12, 'intel-threat-globe', -6.6, -4.2, 0.2, 2.6),
];

export const CAMPUS_ANCHORS_BY_ID: ReadonlyMap<string, WorldAnchor> = new Map(
  CAMPUS_ANCHORS.map((anchor) => [anchor.id, anchor]),
);

export function findCampusRoomAt(x: number, z: number): CampusRoomSpec | null {
  for (const room of CAMPUS_ROOMS) {
    const hw = room.width / 2;
    const hd = room.depth / 2;
    if (
      x >= room.centerX - hw &&
      x <= room.centerX + hw &&
      z >= room.centerZ - hd &&
      z <= room.centerZ + hd
    ) {
      return room;
    }
  }
  return null;
}
