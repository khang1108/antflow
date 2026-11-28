import type { WorldAnchor, ZoneId } from '../model/types';
import {
  BRIDGE_WALK_HALF_WIDTH,
  CAMPUS_ANCHORS,
  CAMPUS_BRIDGES,
  CAMPUS_GRID_CELL_SIZE,
  CAMPUS_GRID_COLS,
  CAMPUS_GRID_ROWS,
  CAMPUS_MAX_X,
  CAMPUS_MAX_Z,
  CAMPUS_MIN_X,
  CAMPUS_MIN_Z,
  CAMPUS_OBSTACLES,
  CAMPUS_ROOMS,
} from './campusLayout';

export const FLOOR_WIDTH = 26;
export const FLOOR_DEPTH = 18;
export const FLOOR_MIN_X = -FLOOR_WIDTH / 2;
export const FLOOR_MAX_X = FLOOR_WIDTH / 2;
export const FLOOR_MIN_Z = -FLOOR_DEPTH / 2;
export const FLOOR_MAX_Z = FLOOR_DEPTH / 2;
export const GRID_CELL_SIZE = 0.5;
export const GRID_COLS = Math.round(FLOOR_WIDTH / GRID_CELL_SIZE);
export const GRID_ROWS = Math.round(FLOOR_DEPTH / GRID_CELL_SIZE);

export interface OfficeZoneMeta {
  id: ZoneId;
  label: string;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  floorTint: string;
  borderTint: string;
}

export const OFFICE_ZONES: readonly OfficeZoneMeta[] = [
  {
    id: 'workstations_a',
    label: 'Workstations Pod A',
    bounds: { minX: -11.4, maxX: 0.9, minZ: -7.2, maxZ: -4.1 },
    floorTint: '#292b36',
    borderTint: '#525568',
  },
  {
    id: 'workstations_b',
    label: 'Workstations Pod B',
    bounds: { minX: -11.4, maxX: 0.9, minZ: -2.4, maxZ: 0.7 },
    floorTint: '#292b36',
    borderTint: '#525568',
  },
  {
    id: 'meeting_room',
    label: 'Meeting Room',
    bounds: { minX: 3.2, maxX: 12.1, minZ: -8.3, maxZ: 1.2 },
    floorTint: '#262b37',
    borderTint: '#38bdf8',
  },
  {
    id: 'review_corner',
    label: 'Review & Approval Corner',
    bounds: { minX: -11.2, maxX: -5.4, minZ: 4.1, maxZ: 7.7 },
    floorTint: '#1f302c',
    borderTint: '#34d399',
  },
  {
    id: 'collab_hub',
    label: 'Collaboration Hub',
    bounds: { minX: -2.4, maxX: 3.5, minZ: 3.7, maxZ: 8.1 },
    floorTint: '#282a38',
    borderTint: '#8e90a2',
  },
  {
    id: 'coffee_corner',
    label: 'Coffee & Break Corner',
    bounds: { minX: 5.8, maxX: 12.2, minZ: 3.9, maxZ: 8.0 },
    floorTint: '#2f2a22',
    borderTint: '#fbbf24',
  },
  {
    id: 'entrance_corridor',
    label: 'Main Corridor',
    bounds: { minX: -11.5, maxX: 11.5, minZ: 1.6, maxZ: 3.6 },
    floorTint: '#23252f',
    borderTint: '#3f4152',
  },
];

export const POD_X_POSITIONS = [-10.0, -7.6, -5.2, -2.8, -0.4] as const;
export const POD_A_DESK_Z = -5.0;
export const POD_A_SEAT_Z = -6.05;
export const POD_B_DESK_Z = -0.2;
export const POD_B_SEAT_Z = -1.25;

const podADesks: WorldAnchor[] = POD_X_POSITIONS.map((x, idx) => {
  const n = String(idx + 1).padStart(2, '0');
  return {
    id: `desk-a-${n}`,
    zoneId: 'workstations_a',
    position: { x, y: 0, z: POD_A_DESK_Z },
    rotationY: 0,
    interactionType: 'desk',
    pairedAnchorId: `seat-a-${n}`,
  };
});

const podASeats: WorldAnchor[] = POD_X_POSITIONS.map((x, idx) => {
  const n = String(idx + 1).padStart(2, '0');
  return {
    id: `seat-a-${n}`,
    zoneId: 'workstations_a',
    position: { x, y: 0, z: POD_A_SEAT_Z },
    rotationY: 0,
    interactionType: 'seat',
    pairedAnchorId: `desk-a-${n}`,
  };
});

const podBDesks: WorldAnchor[] = POD_X_POSITIONS.map((x, idx) => {
  const n = String(idx + 1).padStart(2, '0');
  return {
    id: `desk-b-${n}`,
    zoneId: 'workstations_b',
    position: { x, y: 0, z: POD_B_DESK_Z },
    rotationY: 0,
    interactionType: 'desk',
    pairedAnchorId: `seat-b-${n}`,
  };
});

const podBSeats: WorldAnchor[] = POD_X_POSITIONS.map((x, idx) => {
  const n = String(idx + 1).padStart(2, '0');
  return {
    id: `seat-b-${n}`,
    zoneId: 'workstations_b',
    position: { x, y: 0, z: POD_B_SEAT_Z },
    rotationY: 0,
    interactionType: 'seat',
    pairedAnchorId: `desk-b-${n}`,
  };
});

const meetingSlots: WorldAnchor[] = [
  ...[-5.1, -4.05, -3.0, -1.95].map((z, idx) => ({
    id: `meeting-0${idx + 1}`,
    zoneId: 'meeting_room' as const,
    position: { x: 5.15, y: 0, z },
    rotationY: Math.PI / 2,
    interactionType: 'meeting' as const,
  })),
  ...[-5.1, -4.05, -3.0, -1.95].map((z, idx) => ({
    id: `meeting-0${idx + 5}`,
    zoneId: 'meeting_room' as const,
    position: { x: 9.85, y: 0, z },
    rotationY: -Math.PI / 2,
    interactionType: 'meeting' as const,
  })),
  {
    id: 'meeting-09',
    zoneId: 'meeting_room',
    position: { x: 7.5, y: 0, z: -6.65 },
    rotationY: 0,
    interactionType: 'meeting',
  },
  {
    id: 'meeting-10',
    zoneId: 'meeting_room',
    position: { x: 7.5, y: 0, z: -0.35 },
    rotationY: Math.PI,
    interactionType: 'meeting',
  },
];

const collabSlots: WorldAnchor[] = [
  {
    id: 'collab-01',
    zoneId: 'collab_hub',
    position: { x: -1.05, y: 0, z: 5.8 },
    rotationY: Math.PI / 2,
    interactionType: 'collab',
  },
  {
    id: 'collab-02',
    zoneId: 'collab_hub',
    position: { x: 0.2, y: 0, z: 4.35 },
    rotationY: 0,
    interactionType: 'collab',
  },
  {
    id: 'collab-03',
    zoneId: 'collab_hub',
    position: { x: 1.4, y: 0, z: 4.35 },
    rotationY: 0,
    interactionType: 'collab',
  },
  {
    id: 'collab-04',
    zoneId: 'collab_hub',
    position: { x: 0.8, y: 0, z: 7.25 },
    rotationY: Math.PI,
    interactionType: 'collab',
  },
];

const reviewSlots: WorldAnchor[] = [
  {
    id: 'review-01',
    zoneId: 'review_corner',
    position: { x: -9.1, y: 0, z: 4.95 },
    rotationY: 0,
    interactionType: 'review',
  },
  {
    id: 'review-02',
    zoneId: 'review_corner',
    position: { x: -7.7, y: 0, z: 4.95 },
    rotationY: 0,
    interactionType: 'review',
  },
];

const breakSlots: WorldAnchor[] = [
  {
    id: 'break-01',
    zoneId: 'coffee_corner',
    position: { x: 9.55, y: 0, z: 5.15 },
    rotationY: Math.PI / 2,
    interactionType: 'break',
  },
  {
    id: 'break-02',
    zoneId: 'coffee_corner',
    position: { x: 7.0, y: 0, z: 5.55 },
    rotationY: Math.PI / 3,
    interactionType: 'break',
  },
  {
    id: 'break-03',
    zoneId: 'coffee_corner',
    position: { x: 8.2, y: 0, z: 4.75 },
    rotationY: 0,
    interactionType: 'break',
  },
];

const queueSlots: WorldAnchor[] = [-8.0, -5.0, -2.0, 1.0, 4.0, 7.0].map((x, idx) => ({
  id: `queue-0${idx + 1}`,
  zoneId: 'entrance_corridor',
  position: { x, y: 0, z: 2.65 },
  rotationY: 0,
  interactionType: 'queue',
}));

export const WORKSTATION_PAIRS: readonly { deskAnchorId: string; seatAnchorId: string }[] = [
  ...podADesks.map((d, idx) => ({
    deskAnchorId: d.id,
    seatAnchorId: podASeats[idx]!.id,
  })),
  ...podBDesks.map((d, idx) => ({
    deskAnchorId: d.id,
    seatAnchorId: podBSeats[idx]!.id,
  })),
];

export const SERVICE_POD_STATIONS: readonly WorldAnchor[] = [
  {
    id: 'pod-graphify',
    zoneId: 'service_pod',
    position: { x: 0, y: 0, z: -0.5 },
    rotationY: 0,
    interactionType: 'collab',
  },
  {
    id: 'pod-sandbox',
    zoneId: 'service_pod',
    position: { x: -7.2, y: 0, z: -4.2 },
    rotationY: Math.PI / 4,
    interactionType: 'seat',
  },
  {
    id: 'pod-worktree',
    zoneId: 'service_pod',
    position: { x: 7.2, y: 0, z: -4.2 },
    rotationY: -Math.PI / 4,
    interactionType: 'seat',
  },
  {
    id: 'pod-gateway',
    zoneId: 'service_pod',
    position: { x: 7.2, y: 0, z: 4.2 },
    rotationY: (-3 * Math.PI) / 4,
    interactionType: 'seat',
  },
  {
    id: 'pod-canary',
    zoneId: 'service_pod',
    position: { x: -7.2, y: 0, z: 4.2 },
    rotationY: (3 * Math.PI) / 4,
    interactionType: 'seat',
  },
  {
    id: 'pod-duel-red',
    zoneId: 'service_pod',
    position: { x: -1.6, y: 0, z: 4.2 },
    rotationY: Math.PI / 2,
    interactionType: 'collab',
  },
  {
    id: 'pod-duel-blue',
    zoneId: 'service_pod',
    position: { x: 1.6, y: 0, z: 4.2 },
    rotationY: -Math.PI / 2,
    interactionType: 'collab',
  },
];

export const OFFICE_ANCHORS: readonly WorldAnchor[] = [
  ...podADesks,
  ...podASeats,
  ...podBDesks,
  ...podBSeats,
  ...meetingSlots,
  ...collabSlots,
  ...reviewSlots,
  ...breakSlots,
  ...queueSlots,
  ...SERVICE_POD_STATIONS,
  ...CAMPUS_ANCHORS,
];

export const OFFICE_ANCHORS_BY_ID: ReadonlyMap<string, WorldAnchor> = new Map(
  OFFICE_ANCHORS.map((anchor) => [anchor.id, anchor]),
);

export interface ObstacleBox {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const OFFICE_OBSTACLES: readonly ObstacleBox[] = [
  // Perimeter walls (North & West walls + outer lip buffer)
  { id: 'wall-north', minX: -13.0, maxX: 13.0, minZ: -9.0, maxZ: -8.35 },
  { id: 'wall-west', minX: -13.0, maxX: -12.35, minZ: -9.0, maxZ: 9.0 },
  { id: 'edge-south', minX: -13.0, maxX: 13.0, minZ: 8.45, maxZ: 9.0 },
  { id: 'edge-east', minX: 12.45, maxX: 13.0, minZ: -9.0, maxZ: 9.0 },

  // Pod A desks
  ...POD_X_POSITIONS.map((x, idx) => ({
    id: `obs-desk-a-${idx + 1}`,
    minX: x - 0.88,
    maxX: x + 0.88,
    minZ: POD_A_DESK_Z - 0.44,
    maxZ: POD_A_DESK_Z + 0.44,
  })),

  // Pod B desks
  ...POD_X_POSITIONS.map((x, idx) => ({
    id: `obs-desk-b-${idx + 1}`,
    minX: x - 0.88,
    maxX: x + 0.88,
    minZ: POD_B_DESK_Z - 0.44,
    maxZ: POD_B_DESK_Z + 0.44,
  })),

  // Meeting room glass partitions (leaving wide 3.0u doorways)
  { id: 'meeting-glass-w-n', minX: 3.1, maxX: 3.35, minZ: -8.4, maxZ: -4.65 },
  { id: 'meeting-glass-w-s', minX: 3.1, maxX: 3.35, minZ: -1.55, maxZ: 1.35 },
  { id: 'meeting-glass-s-w', minX: 3.1, maxX: 5.95, minZ: 1.1, maxZ: 1.35 },
  { id: 'meeting-glass-s-e', minX: 9.05, maxX: 12.2, minZ: 1.1, maxZ: 1.35 },

  // Meeting conference table
  { id: 'meeting-table', minX: 6.0, maxX: 9.0, minZ: -5.8, maxZ: -1.2 },

  // Collaboration Hub huddle island & whiteboard
  { id: 'collab-table', minX: -0.3, maxX: 1.9, minZ: 5.1, maxZ: 6.5 },
  { id: 'collab-whiteboard', minX: 2.25, maxX: 2.75, minZ: 4.9, maxZ: 6.7 },

  // Review / Approval podium
  { id: 'review-podium', minX: -9.6, maxX: -7.2, minZ: 5.75, maxZ: 6.75 },

  // Coffee bar counter & lounge table
  { id: 'coffee-bar', minX: 10.4, maxX: 11.85, minZ: 4.4, maxZ: 7.3 },
  { id: 'coffee-lounge-table', minX: 7.55, maxX: 8.85, minZ: 5.55, maxZ: 6.85 },

  // Corner decorative planters (non-blocking corners)
  { id: 'plant-nw', minX: -12.3, maxX: -11.45, minZ: -8.35, maxZ: -7.45 },
  { id: 'plant-sw', minX: -12.3, maxX: -11.45, minZ: 7.35, maxZ: 8.25 },
  { id: 'plant-ne', minX: 11.35, maxX: 12.25, minZ: -8.35, maxZ: -7.45 },
  { id: 'plant-mid', minX: 2.15, maxX: 2.95, minZ: -8.25, maxZ: -7.45 },
];

export const SERVICE_POD_OBSTACLES: readonly ObstacleBox[] = [
  { id: 'wall-north', minX: -13.0, maxX: 13.0, minZ: -9.0, maxZ: -8.35 },
  { id: 'wall-west', minX: -13.0, maxX: -12.35, minZ: -9.0, maxZ: 9.0 },
  { id: 'edge-south', minX: -13.0, maxX: 13.0, minZ: 8.45, maxZ: 9.0 },
  { id: 'edge-east', minX: 12.45, maxX: 13.0, minZ: -9.0, maxZ: 9.0 },
  { id: 'pod-center-holo', minX: -1.5, maxX: 1.5, minZ: -3.1, maxZ: -1.5 },
  { id: 'pod-duel-console', minX: -0.65, maxX: 0.65, minZ: 3.65, maxZ: 4.75 },
  { id: 'pod-pad-nw', minX: -10.8, maxX: -8.6, minZ: -7.4, maxZ: -5.4 },
  { id: 'pod-pad-ne', minX: 8.6, maxX: 10.8, minZ: -7.4, maxZ: -5.4 },
  { id: 'pod-pad-sw', minX: -10.8, maxX: -8.6, minZ: 5.4, maxZ: 7.4 },
  { id: 'pod-pad-se', minX: 8.6, maxX: 10.8, minZ: 5.4, maxZ: 7.4 },
];

export type OfficeRoomKind = 'hq' | 'service_pod' | 'campus';

export interface WalkableGrid {
  cols: number;
  rows: number;
  cellSize: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  blocked: Uint8Array;
  worldToGrid: (x: number, z: number) => { col: number; row: number };
  gridToWorld: (col: number, row: number) => { x: number; z: number };
  isWalkable: (col: number, row: number) => boolean;
}

export function createCampusWalkableGrid(padding = 0.14): WalkableGrid {
  const blocked = new Uint8Array(CAMPUS_GRID_COLS * CAMPUS_GRID_ROWS);
  blocked.fill(1);

  const worldToGrid = (x: number, z: number) => {
    const col = Math.max(
      0,
      Math.min(
        CAMPUS_GRID_COLS - 1,
        Math.floor((x - CAMPUS_MIN_X) / CAMPUS_GRID_CELL_SIZE),
      ),
    );
    const row = Math.max(
      0,
      Math.min(
        CAMPUS_GRID_ROWS - 1,
        Math.floor((z - CAMPUS_MIN_Z) / CAMPUS_GRID_CELL_SIZE),
      ),
    );
    return { col, row };
  };

  const gridToWorld = (col: number, row: number) => ({
    x: CAMPUS_MIN_X + (col + 0.5) * CAMPUS_GRID_CELL_SIZE,
    z: CAMPUS_MIN_Z + (row + 0.5) * CAMPUS_GRID_CELL_SIZE,
  });

  for (let row = 0; row < CAMPUS_GRID_ROWS; row++) {
    for (let col = 0; col < CAMPUS_GRID_COLS; col++) {
      const { x, z } = gridToWorld(col, row);

      let insideRoomOrBridge = false;
      for (const room of CAMPUS_ROOMS) {
        const hw = room.width / 2 - 0.55;
        const hd = room.depth / 2 - 0.55;
        if (
          x >= room.centerX - hw &&
          x <= room.centerX + hw &&
          z >= room.centerZ - hd &&
          z <= room.centerZ + hd
        ) {
          insideRoomOrBridge = true;
          break;
        }
      }

      if (!insideRoomOrBridge) {
        for (const bridge of CAMPUS_BRIDGES) {
          const minBx = Math.min(bridge.x1, bridge.x2);
          const maxBx = Math.max(bridge.x1, bridge.x2);
          const minBz = Math.min(bridge.z1, bridge.z2);
          const maxBz = Math.max(bridge.z1, bridge.z2);
          if (bridge.orientation === 'horizontal') {
            if (
              x >= minBx - 1.4 &&
              x <= maxBx + 1.4 &&
              z >= minBz - BRIDGE_WALK_HALF_WIDTH &&
              z <= maxBz + BRIDGE_WALK_HALF_WIDTH
            ) {
              insideRoomOrBridge = true;
              break;
            }
          } else if (
            x >= minBx - BRIDGE_WALK_HALF_WIDTH &&
            x <= maxBx + BRIDGE_WALK_HALF_WIDTH &&
            z >= minBz - 1.4 &&
            z <= maxBz + 1.4
          ) {
            insideRoomOrBridge = true;
            break;
          }
        }
      }

      if (!insideRoomOrBridge) continue;

      const hitsObstacle = CAMPUS_OBSTACLES.some(
        (obs) =>
          x >= obs.minX - padding &&
          x <= obs.maxX + padding &&
          z >= obs.minZ - padding &&
          z <= obs.maxZ + padding,
      );
      if (!hitsObstacle) {
        blocked[row * CAMPUS_GRID_COLS + col] = 0;
      }
    }
  }

  for (const anchor of CAMPUS_ANCHORS) {
    if (anchor.interactionType === 'desk') continue;
    const { col, row } = worldToGrid(anchor.position.x, anchor.position.z);
    blocked[row * CAMPUS_GRID_COLS + col] = 0;
  }

  const isWalkable = (col: number, row: number) => {
    if (col < 0 || col >= CAMPUS_GRID_COLS || row < 0 || row >= CAMPUS_GRID_ROWS) {
      return false;
    }
    return blocked[row * CAMPUS_GRID_COLS + col] === 0;
  };

  return {
    cols: CAMPUS_GRID_COLS,
    rows: CAMPUS_GRID_ROWS,
    cellSize: CAMPUS_GRID_CELL_SIZE,
    minX: CAMPUS_MIN_X,
    maxX: CAMPUS_MAX_X,
    minZ: CAMPUS_MIN_Z,
    maxZ: CAMPUS_MAX_Z,
    blocked,
    worldToGrid,
    gridToWorld,
    isWalkable,
  };
}

export function createWalkableGrid(
  roomKind: OfficeRoomKind = 'hq',
  padding = 0.14,
): WalkableGrid {
  if (roomKind === 'campus') {
    return createCampusWalkableGrid(padding);
  }
  const blocked = new Uint8Array(GRID_COLS * GRID_ROWS);
  const obstacles = roomKind === 'service_pod' ? SERVICE_POD_OBSTACLES : OFFICE_OBSTACLES;

  const worldToGrid = (x: number, z: number) => {
    const col = Math.max(0, Math.min(GRID_COLS - 1, Math.floor((x - FLOOR_MIN_X) / GRID_CELL_SIZE)));
    const row = Math.max(0, Math.min(GRID_ROWS - 1, Math.floor((z - FLOOR_MIN_Z) / GRID_CELL_SIZE)));
    return { col, row };
  };

  const gridToWorld = (col: number, row: number) => ({
    x: FLOOR_MIN_X + (col + 0.5) * GRID_CELL_SIZE,
    z: FLOOR_MIN_Z + (row + 0.5) * GRID_CELL_SIZE,
  });

  for (let row = 0; row < GRID_ROWS; row++) {
    for (let col = 0; col < GRID_COLS; col++) {
      const { x, z } = gridToWorld(col, row);
      const hitsObstacle = obstacles.some(
        (obs) =>
          x >= obs.minX - padding &&
          x <= obs.maxX + padding &&
          z >= obs.minZ - padding &&
          z <= obs.maxZ + padding,
      );
      if (hitsObstacle) {
        blocked[row * GRID_COLS + col] = 1;
      }
    }
  }

  // Ensure every interactive walkable anchor cell for this room kind is explicitly open
  for (const anchor of OFFICE_ANCHORS) {
    if (anchor.interactionType === 'desk') continue;
    if (anchor.zoneId === 'lounge' || anchor.zoneId === 'radar_tower' || anchor.zoneId === 'briefing_room' || anchor.zoneId === 'knowledge_lab' || anchor.zoneId === 'shield_post' || anchor.zoneId === 'coding_bay' || anchor.zoneId === 'docker_station' || anchor.zoneId === 'duel_arena' || anchor.zoneId === 'approval_hub') {
      continue;
    }
    if (roomKind === 'hq' && anchor.zoneId === 'service_pod') continue;
    if (roomKind === 'service_pod' && anchor.zoneId !== 'service_pod') continue;
    const { col, row } = worldToGrid(anchor.position.x, anchor.position.z);
    blocked[row * GRID_COLS + col] = 0;
  }

  const isWalkable = (col: number, row: number) => {
    if (col < 0 || col >= GRID_COLS || row < 0 || row >= GRID_ROWS) return false;
    return blocked[row * GRID_COLS + col] === 0;
  };

  return {
    cols: GRID_COLS,
    rows: GRID_ROWS,
    cellSize: GRID_CELL_SIZE,
    minX: FLOOR_MIN_X,
    maxX: FLOOR_MAX_X,
    minZ: FLOOR_MIN_Z,
    maxZ: FLOOR_MAX_Z,
    blocked,
    worldToGrid,
    gridToWorld,
    isWalkable,
  };
}
