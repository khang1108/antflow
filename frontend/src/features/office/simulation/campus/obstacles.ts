import type { StageRoomId } from '../../model/types';
import {
  type CampusObstacleBox,
  type CampusRoomSpec,
  DOORWAY_HALF_SPAN,
  CAMPUS_ROOMS,
} from './rooms';

export function obstacleInRoom(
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

export function buildRoomWallObstacles(room: CampusRoomSpec): CampusObstacleBox[] {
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

export const BLUE_DESK_OFFSETS = [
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
