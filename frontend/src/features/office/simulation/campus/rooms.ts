import type { StageRoomId } from '../../model/types';
import { STAGE_ROOM_META } from '../../model/tokens';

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
