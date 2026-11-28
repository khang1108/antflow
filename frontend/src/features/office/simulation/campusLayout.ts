import type { StageRoomId, WorldAnchor } from '../model/types';
import { STAGE_ROOM_META } from '../model/tokens';

export const CAMPUS_MIN_X = -40;
export const CAMPUS_MAX_X = 40;
export const CAMPUS_MIN_Z = -32;
export const CAMPUS_MAX_Z = 32;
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
    id: 'radar_tower',
    centerX: -28,
    centerZ: -23,
    width: 20,
    depth: 15,
    accentColor: STAGE_ROOM_META.radar_tower.accentColor,
    floorTint: STAGE_ROOM_META.radar_tower.floorTint,
    borderTint: STAGE_ROOM_META.radar_tower.borderTint,
    doorways: { east: true, south: true },
  },
  {
    id: 'briefing_room',
    centerX: 0,
    centerZ: -23,
    width: 20,
    depth: 15,
    accentColor: STAGE_ROOM_META.briefing_room.accentColor,
    floorTint: STAGE_ROOM_META.briefing_room.floorTint,
    borderTint: STAGE_ROOM_META.briefing_room.borderTint,
    doorways: { west: true, east: true, south: true },
  },
  {
    id: 'knowledge_lab',
    centerX: 28,
    centerZ: -23,
    width: 20,
    depth: 15,
    accentColor: STAGE_ROOM_META.knowledge_lab.accentColor,
    floorTint: STAGE_ROOM_META.knowledge_lab.floorTint,
    borderTint: STAGE_ROOM_META.knowledge_lab.borderTint,
    doorways: { west: true, south: true },
  },
  {
    id: 'coding_bay',
    centerX: -28,
    centerZ: 0,
    width: 20,
    depth: 15,
    accentColor: STAGE_ROOM_META.coding_bay.accentColor,
    floorTint: STAGE_ROOM_META.coding_bay.floorTint,
    borderTint: STAGE_ROOM_META.coding_bay.borderTint,
    doorways: { north: true, east: true, south: true },
  },
  {
    id: 'lounge',
    centerX: 0,
    centerZ: 0,
    width: 20,
    depth: 15,
    accentColor: STAGE_ROOM_META.lounge.accentColor,
    floorTint: STAGE_ROOM_META.lounge.floorTint,
    borderTint: STAGE_ROOM_META.lounge.borderTint,
    doorways: { north: true, east: true, south: true, west: true },
  },
  {
    id: 'shield_post',
    centerX: 28,
    centerZ: 0,
    width: 20,
    depth: 15,
    accentColor: STAGE_ROOM_META.shield_post.accentColor,
    floorTint: STAGE_ROOM_META.shield_post.floorTint,
    borderTint: STAGE_ROOM_META.shield_post.borderTint,
    doorways: { north: true, west: true, south: true },
  },
  {
    id: 'docker_station',
    centerX: -28,
    centerZ: 23,
    width: 20,
    depth: 15,
    accentColor: STAGE_ROOM_META.docker_station.accentColor,
    floorTint: STAGE_ROOM_META.docker_station.floorTint,
    borderTint: STAGE_ROOM_META.docker_station.borderTint,
    doorways: { north: true, east: true },
  },
  {
    id: 'duel_arena',
    centerX: 0,
    centerZ: 23,
    width: 24,
    depth: 15,
    accentColor: STAGE_ROOM_META.duel_arena.accentColor,
    floorTint: STAGE_ROOM_META.duel_arena.floorTint,
    borderTint: STAGE_ROOM_META.duel_arena.borderTint,
    doorways: { north: true, west: true, east: true },
  },
  {
    id: 'approval_hub',
    centerX: 28,
    centerZ: 23,
    width: 20,
    depth: 15,
    accentColor: STAGE_ROOM_META.approval_hub.accentColor,
    floorTint: STAGE_ROOM_META.approval_hub.floorTint,
    borderTint: STAGE_ROOM_META.approval_hub.borderTint,
    doorways: { north: true, west: true },
  },
];

export const CAMPUS_ROOMS_BY_ID: ReadonlyMap<StageRoomId, CampusRoomSpec> = new Map(
  CAMPUS_ROOMS.map((room) => [room.id, room]),
);

export const CAMPUS_BRIDGES: readonly CampusBridgeSpec[] = [
  // Row North (Z = -23)
  {
    id: 'bridge-radar-briefing',
    fromRoom: 'radar_tower',
    toRoom: 'briefing_room',
    orientation: 'horizontal',
    x1: -18,
    z1: -23,
    x2: -10,
    z2: -23,
    width: 3.4,
  },
  {
    id: 'bridge-briefing-knowledge',
    fromRoom: 'briefing_room',
    toRoom: 'knowledge_lab',
    orientation: 'horizontal',
    x1: 10,
    z1: -23,
    x2: 18,
    z2: -23,
    width: 3.4,
  },
  // Row Middle (Z = 0)
  {
    id: 'bridge-coding-lounge',
    fromRoom: 'coding_bay',
    toRoom: 'lounge',
    orientation: 'horizontal',
    x1: -18,
    z1: 0,
    x2: -10,
    z2: 0,
    width: 3.4,
  },
  {
    id: 'bridge-lounge-shield',
    fromRoom: 'lounge',
    toRoom: 'shield_post',
    orientation: 'horizontal',
    x1: 10,
    z1: 0,
    x2: 18,
    z2: 0,
    width: 3.4,
  },
  // Row South (Z = +23)
  {
    id: 'bridge-docker-arena',
    fromRoom: 'docker_station',
    toRoom: 'duel_arena',
    orientation: 'horizontal',
    x1: -18,
    z1: 23,
    x2: -12,
    z2: 23,
    width: 3.4,
  },
  {
    id: 'bridge-arena-approval',
    fromRoom: 'duel_arena',
    toRoom: 'approval_hub',
    orientation: 'horizontal',
    x1: 12,
    z1: 23,
    x2: 18,
    z2: 23,
    width: 3.4,
  },
  // Column West (X = -28)
  {
    id: 'bridge-radar-coding',
    fromRoom: 'radar_tower',
    toRoom: 'coding_bay',
    orientation: 'vertical',
    x1: -28,
    z1: -15.5,
    x2: -28,
    z2: -7.5,
    width: 3.4,
  },
  {
    id: 'bridge-coding-docker',
    fromRoom: 'coding_bay',
    toRoom: 'docker_station',
    orientation: 'vertical',
    x1: -28,
    z1: 7.5,
    x2: -28,
    z2: 15.5,
    width: 3.4,
  },
  // Column Center (X = 0)
  {
    id: 'bridge-briefing-lounge',
    fromRoom: 'briefing_room',
    toRoom: 'lounge',
    orientation: 'vertical',
    x1: 0,
    z1: -15.5,
    x2: 0,
    z2: -7.5,
    width: 3.4,
  },
  {
    id: 'bridge-lounge-arena',
    fromRoom: 'lounge',
    toRoom: 'duel_arena',
    orientation: 'vertical',
    x1: 0,
    z1: 7.5,
    x2: 0,
    z2: 15.5,
    width: 3.4,
  },
  // Column East (X = +28)
  {
    id: 'bridge-knowledge-shield',
    fromRoom: 'knowledge_lab',
    toRoom: 'shield_post',
    orientation: 'vertical',
    x1: 28,
    z1: -15.5,
    x2: 28,
    z2: -7.5,
    width: 3.4,
  },
  {
    id: 'bridge-shield-approval',
    fromRoom: 'shield_post',
    toRoom: 'approval_hub',
    orientation: 'vertical',
    x1: 28,
    z1: 7.5,
    x2: 28,
    z2: 15.5,
    width: 3.4,
  },
];

export const CAMPUS_ANCHORS: readonly WorldAnchor[] = [
  // 0. Central Lounge (0, 0) — 14 anchors so all 8 idle workers always have space
  { id: 'lounge-sofa-01', zoneId: 'lounge', position: { x: -6.8, y: 0, z: -5.2 }, rotationY: 0, interactionType: 'seat' },
  { id: 'lounge-sofa-02', zoneId: 'lounge', position: { x: -5.2, y: 0, z: -5.2 }, rotationY: 0, interactionType: 'seat' },
  { id: 'lounge-sofa-03', zoneId: 'lounge', position: { x: -7.6, y: 0, z: -3.6 }, rotationY: Math.PI / 2, interactionType: 'seat' },
  { id: 'lounge-sofa-04', zoneId: 'lounge', position: { x: -3.6, y: 0, z: 4.1 }, rotationY: 0, interactionType: 'seat' },
  { id: 'lounge-armchair-01', zoneId: 'lounge', position: { x: -3.3, y: 0, z: -3.8 }, rotationY: -Math.PI / 2, interactionType: 'seat' },
  { id: 'lounge-armchair-02', zoneId: 'lounge', position: { x: -5.4, y: 0, z: -2.0 }, rotationY: Math.PI, interactionType: 'seat' },
  { id: 'lounge-beanbag-01', zoneId: 'lounge', position: { x: 3.4, y: 0, z: -4.8 }, rotationY: 0, interactionType: 'seat' },
  { id: 'lounge-beanbag-02', zoneId: 'lounge', position: { x: 4.7, y: 0, z: -5.7 }, rotationY: -0.4, interactionType: 'seat' },
  { id: 'lounge-arcade-01', zoneId: 'lounge', position: { x: -7.9, y: 0, z: 3.6 }, rotationY: 0, interactionType: 'review' },
  { id: 'lounge-arcade-02', zoneId: 'lounge', position: { x: -5.9, y: 0, z: 3.6 }, rotationY: 0, interactionType: 'review' },
  { id: 'lounge-pingpong-01', zoneId: 'lounge', position: { x: 5.9, y: 0, z: 2.5 }, rotationY: 0, interactionType: 'collab' },
  { id: 'lounge-pingpong-02', zoneId: 'lounge', position: { x: 5.9, y: 0, z: 6.4 }, rotationY: Math.PI, interactionType: 'collab' },
  { id: 'lounge-coffee-01', zoneId: 'lounge', position: { x: 5.9, y: 0, z: -4.8 }, rotationY: Math.PI / 2, interactionType: 'break' },
  { id: 'lounge-coffee-02', zoneId: 'lounge', position: { x: 5.9, y: 0, z: -3.4 }, rotationY: Math.PI / 2, interactionType: 'break' },

  // 1. Threat Radar Tower (-28, -23) — 6 anchors
  { id: 'radar-console-01', zoneId: 'radar_tower', position: { x: -32.2, y: 0, z: -25.4 }, rotationY: Math.PI, interactionType: 'seat' },
  { id: 'radar-console-02', zoneId: 'radar_tower', position: { x: -29.0, y: 0, z: -25.4 }, rotationY: Math.PI, interactionType: 'seat' },
  { id: 'radar-console-03', zoneId: 'radar_tower', position: { x: -25.8, y: 0, z: -25.4 }, rotationY: Math.PI, interactionType: 'seat' },
  { id: 'radar-map-01', zoneId: 'radar_tower', position: { x: -31.2, y: 0, z: -21.6 }, rotationY: -Math.PI / 2, interactionType: 'collab' },
  { id: 'radar-map-02', zoneId: 'radar_tower', position: { x: -33.4, y: 0, z: -19.5 }, rotationY: Math.PI, interactionType: 'collab' },
  { id: 'radar-watch-01', zoneId: 'radar_tower', position: { x: -22.6, y: 0, z: -20.5 }, rotationY: -Math.PI / 4, interactionType: 'review' },

  // 2. Briefing & Triage Room (0, -23) — 10 anchors
  { id: 'briefing-lead-01', zoneId: 'briefing_room', position: { x: 0, y: 0, z: -29.1 }, rotationY: 0, interactionType: 'meeting' },
  { id: 'briefing-seat-01', zoneId: 'briefing_room', position: { x: -1.8, y: 0, z: -25.0 }, rotationY: 0, interactionType: 'seat' },
  { id: 'briefing-seat-02', zoneId: 'briefing_room', position: { x: 0, y: 0, z: -25.0 }, rotationY: 0, interactionType: 'seat' },
  { id: 'briefing-seat-03', zoneId: 'briefing_room', position: { x: 1.8, y: 0, z: -25.0 }, rotationY: 0, interactionType: 'seat' },
  { id: 'briefing-seat-04', zoneId: 'briefing_room', position: { x: -1.8, y: 0, z: -20.6 }, rotationY: Math.PI, interactionType: 'seat' },
  { id: 'briefing-seat-05', zoneId: 'briefing_room', position: { x: 0, y: 0, z: -20.6 }, rotationY: Math.PI, interactionType: 'seat' },
  { id: 'briefing-seat-06', zoneId: 'briefing_room', position: { x: 1.8, y: 0, z: -20.6 }, rotationY: Math.PI, interactionType: 'seat' },
  { id: 'briefing-seat-07', zoneId: 'briefing_room', position: { x: -3.7, y: 0, z: -22.8 }, rotationY: Math.PI / 2, interactionType: 'seat' },
  { id: 'briefing-seat-08', zoneId: 'briefing_room', position: { x: 3.7, y: 0, z: -22.8 }, rotationY: -Math.PI / 2, interactionType: 'seat' },
  { id: 'briefing-kanban-01', zoneId: 'briefing_room', position: { x: 5.6, y: 0, z: -27.6 }, rotationY: Math.PI / 2, interactionType: 'collab' },

  // 3. Knowledge Graph Lab (+28, -23) — 6 anchors
  { id: 'knowledge-holo-01', zoneId: 'knowledge_lab', position: { x: 25.7, y: 0, z: -23.0 }, rotationY: Math.PI / 2, interactionType: 'collab' },
  { id: 'knowledge-holo-02', zoneId: 'knowledge_lab', position: { x: 30.3, y: 0, z: -23.0 }, rotationY: -Math.PI / 2, interactionType: 'collab' },
  { id: 'knowledge-holo-03', zoneId: 'knowledge_lab', position: { x: 28.0, y: 0, z: -20.7 }, rotationY: Math.PI, interactionType: 'collab' },
  { id: 'knowledge-seat-01', zoneId: 'knowledge_lab', position: { x: 23.0, y: 0, z: -26.4 }, rotationY: Math.PI, interactionType: 'seat' },
  { id: 'knowledge-seat-02', zoneId: 'knowledge_lab', position: { x: 32.0, y: 0, z: -26.4 }, rotationY: Math.PI, interactionType: 'seat' },
  { id: 'knowledge-vault-01', zoneId: 'knowledge_lab', position: { x: 34.2, y: 0, z: -27.8 }, rotationY: Math.PI / 2, interactionType: 'review' },

  // 4. Shield Gateway Post (+28, 0) — 6 anchors
  { id: 'shield-console-01', zoneId: 'shield_post', position: { x: 21.4, y: 0, z: -3.2 }, rotationY: Math.PI, interactionType: 'seat' },
  { id: 'shield-console-02', zoneId: 'shield_post', position: { x: 23.8, y: 0, z: -3.2 }, rotationY: Math.PI, interactionType: 'seat' },
  { id: 'shield-hunt-01', zoneId: 'shield_post', position: { x: 21.4, y: 0, z: 3.2 }, rotationY: 0, interactionType: 'seat' },
  { id: 'shield-hunt-02', zoneId: 'shield_post', position: { x: 23.8, y: 0, z: 3.2 }, rotationY: 0, interactionType: 'seat' },
  { id: 'shield-gate-01', zoneId: 'shield_post', position: { x: 33.4, y: 0, z: -1.8 }, rotationY: Math.PI / 2, interactionType: 'review' },
  { id: 'shield-gate-02', zoneId: 'shield_post', position: { x: 33.4, y: 0, z: 1.8 }, rotationY: Math.PI / 2, interactionType: 'review' },

  // 5. Engineering Coding Bay (-28, 0) — 8 desks + 8 seats + 2 review stands
  { id: 'coding-desk-01', zoneId: 'coding_bay', position: { x: -35.2, y: 0, z: -5.4 }, rotationY: 0, interactionType: 'desk', pairedAnchorId: 'coding-seat-01' },
  { id: 'coding-desk-02', zoneId: 'coding_bay', position: { x: -32.2, y: 0, z: -5.4 }, rotationY: 0, interactionType: 'desk', pairedAnchorId: 'coding-seat-02' },
  { id: 'coding-desk-03', zoneId: 'coding_bay', position: { x: -23.8, y: 0, z: -5.4 }, rotationY: 0, interactionType: 'desk', pairedAnchorId: 'coding-seat-03' },
  { id: 'coding-desk-04', zoneId: 'coding_bay', position: { x: -20.8, y: 0, z: -5.4 }, rotationY: 0, interactionType: 'desk', pairedAnchorId: 'coding-seat-04' },
  { id: 'coding-desk-05', zoneId: 'coding_bay', position: { x: -35.2, y: 0, z: 3.6 }, rotationY: 0, interactionType: 'desk', pairedAnchorId: 'coding-seat-05' },
  { id: 'coding-desk-06', zoneId: 'coding_bay', position: { x: -32.2, y: 0, z: 3.6 }, rotationY: 0, interactionType: 'desk', pairedAnchorId: 'coding-seat-06' },
  { id: 'coding-desk-07', zoneId: 'coding_bay', position: { x: -23.8, y: 0, z: 3.6 }, rotationY: 0, interactionType: 'desk', pairedAnchorId: 'coding-seat-07' },
  { id: 'coding-desk-08', zoneId: 'coding_bay', position: { x: -20.8, y: 0, z: 3.6 }, rotationY: 0, interactionType: 'desk', pairedAnchorId: 'coding-seat-08' },

  { id: 'coding-seat-01', zoneId: 'coding_bay', position: { x: -35.2, y: 0, z: -4.2 }, rotationY: Math.PI, interactionType: 'seat', pairedAnchorId: 'coding-desk-01' },
  { id: 'coding-seat-02', zoneId: 'coding_bay', position: { x: -32.2, y: 0, z: -4.2 }, rotationY: Math.PI, interactionType: 'seat', pairedAnchorId: 'coding-desk-02' },
  { id: 'coding-seat-03', zoneId: 'coding_bay', position: { x: -23.8, y: 0, z: -4.2 }, rotationY: Math.PI, interactionType: 'seat', pairedAnchorId: 'coding-desk-03' },
  { id: 'coding-seat-04', zoneId: 'coding_bay', position: { x: -20.8, y: 0, z: -4.2 }, rotationY: Math.PI, interactionType: 'seat', pairedAnchorId: 'coding-desk-04' },
  { id: 'coding-seat-05', zoneId: 'coding_bay', position: { x: -35.2, y: 0, z: 4.8 }, rotationY: Math.PI, interactionType: 'seat', pairedAnchorId: 'coding-desk-05' },
  { id: 'coding-seat-06', zoneId: 'coding_bay', position: { x: -32.2, y: 0, z: 4.8 }, rotationY: Math.PI, interactionType: 'seat', pairedAnchorId: 'coding-desk-06' },
  { id: 'coding-seat-07', zoneId: 'coding_bay', position: { x: -23.8, y: 0, z: 4.8 }, rotationY: Math.PI, interactionType: 'seat', pairedAnchorId: 'coding-desk-07' },
  { id: 'coding-seat-08', zoneId: 'coding_bay', position: { x: -20.8, y: 0, z: 4.8 }, rotationY: Math.PI, interactionType: 'seat', pairedAnchorId: 'coding-desk-08' },
  { id: 'coding-stand-01', zoneId: 'coding_bay', position: { x: -33.7, y: 0, z: 0.2 }, rotationY: 0, interactionType: 'collab' },
  { id: 'coding-stand-02', zoneId: 'coding_bay', position: { x: -22.3, y: 0, z: 0.2 }, rotationY: 0, interactionType: 'collab' },

  // 6. Docker & Server Station (-28, +23) — 8 anchors
  { id: 'docker-console-01', zoneId: 'docker_station', position: { x: -23.8, y: 0, z: 25.4 }, rotationY: 0, interactionType: 'seat' },
  { id: 'docker-console-02', zoneId: 'docker_station', position: { x: -21.2, y: 0, z: 25.4 }, rotationY: 0, interactionType: 'seat' },
  { id: 'docker-console-03', zoneId: 'docker_station', position: { x: -34.2, y: 0, z: 20.9 }, rotationY: 0, interactionType: 'seat' },
  { id: 'docker-console-04', zoneId: 'docker_station', position: { x: -34.2, y: 0, z: 24.6 }, rotationY: Math.PI, interactionType: 'seat' },
  { id: 'docker-pod-01', zoneId: 'docker_station', position: { x: -31.8, y: 0, z: 18.6 }, rotationY: -Math.PI / 2, interactionType: 'review' },
  { id: 'docker-pod-02', zoneId: 'docker_station', position: { x: -31.8, y: 0, z: 27.1 }, rotationY: -Math.PI / 2, interactionType: 'review' },
  { id: 'docker-rack-01', zoneId: 'docker_station', position: { x: -23.2, y: 0, z: 19.4 }, rotationY: Math.PI, interactionType: 'review' },
  { id: 'docker-rack-02', zoneId: 'docker_station', position: { x: -20.8, y: 0, z: 19.4 }, rotationY: Math.PI, interactionType: 'review' },

  // 7. Red vs Blue Duel Arena + Elevated Center Referee Dais (0, +23) — 8 anchors
  { id: 'arena-referee-arbiter', zoneId: 'duel_arena', position: { x: -0.95, y: 0.28, z: 20.2 }, rotationY: 0, interactionType: 'review' },
  { id: 'arena-referee-gatekeeper', zoneId: 'duel_arena', position: { x: 0.95, y: 0.28, z: 20.2 }, rotationY: 0, interactionType: 'review' },
  { id: 'arena-red-duelist', zoneId: 'duel_arena', position: { x: -4.4, y: 0, z: 24.2 }, rotationY: Math.PI / 2, interactionType: 'collab' },
  { id: 'arena-blue-duelist', zoneId: 'duel_arena', position: { x: 4.4, y: 0, z: 24.2 }, rotationY: -Math.PI / 2, interactionType: 'collab' },
  { id: 'arena-red-console', zoneId: 'duel_arena', position: { x: -6.8, y: 0, z: 19.5 }, rotationY: -Math.PI / 2, interactionType: 'seat' },
  { id: 'arena-blue-console', zoneId: 'duel_arena', position: { x: 6.8, y: 0, z: 19.5 }, rotationY: Math.PI / 2, interactionType: 'seat' },
  { id: 'arena-observer-01', zoneId: 'duel_arena', position: { x: -2.8, y: 0, z: 27.8 }, rotationY: Math.PI, interactionType: 'review' },
  { id: 'arena-observer-02', zoneId: 'duel_arena', position: { x: 2.8, y: 0, z: 27.8 }, rotationY: Math.PI, interactionType: 'review' },

  // 8. Approval & Release Hub (+28, +23) — 6 anchors
  { id: 'approval-sign-01', zoneId: 'approval_hub', position: { x: 32.4, y: 0, z: 21.0 }, rotationY: Math.PI, interactionType: 'review' },
  { id: 'approval-sign-02', zoneId: 'approval_hub', position: { x: 34.4, y: 0, z: 21.0 }, rotationY: Math.PI, interactionType: 'review' },
  { id: 'approval-launch-01', zoneId: 'approval_hub', position: { x: 32.4, y: 0, z: 26.8 }, rotationY: Math.PI / 2, interactionType: 'seat' },
  { id: 'approval-launch-02', zoneId: 'approval_hub', position: { x: 35.0, y: 0, z: 24.5 }, rotationY: 0, interactionType: 'seat' },
  { id: 'approval-seat-01', zoneId: 'approval_hub', position: { x: 22.2, y: 0, z: 25.4 }, rotationY: 0, interactionType: 'seat' },
  { id: 'approval-seat-02', zoneId: 'approval_hub', position: { x: 24.0, y: 0, z: 25.4 }, rotationY: 0, interactionType: 'seat' },
];

export const CODING_WORKSTATION_PAIRS: readonly { deskAnchorId: string; seatAnchorId: string }[] = [
  { deskAnchorId: 'coding-desk-01', seatAnchorId: 'coding-seat-01' },
  { deskAnchorId: 'coding-desk-02', seatAnchorId: 'coding-seat-02' },
  { deskAnchorId: 'coding-desk-03', seatAnchorId: 'coding-seat-03' },
  { deskAnchorId: 'coding-desk-04', seatAnchorId: 'coding-seat-04' },
  { deskAnchorId: 'coding-desk-05', seatAnchorId: 'coding-seat-05' },
  { deskAnchorId: 'coding-desk-06', seatAnchorId: 'coding-seat-06' },
  { deskAnchorId: 'coding-desk-07', seatAnchorId: 'coding-seat-07' },
  { deskAnchorId: 'coding-desk-08', seatAnchorId: 'coding-seat-08' },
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

  // North wall (split if doorway exists)
  if (room.doorways.north) {
    out.push(
      { id: `${room.id}-wall-n-w`, roomId: room.id, minX, maxX: room.centerX - DOORWAY_HALF_SPAN, minZ, maxZ: minZ + wallT },
      { id: `${room.id}-wall-n-e`, roomId: room.id, minX: room.centerX + DOORWAY_HALF_SPAN, maxX, minZ, maxZ: minZ + wallT },
    );
  } else {
    out.push({ id: `${room.id}-wall-n`, roomId: room.id, minX, maxX, minZ, maxZ: minZ + wallT });
  }

  // West wall (split if doorway exists)
  if (room.doorways.west) {
    out.push(
      { id: `${room.id}-wall-w-n`, roomId: room.id, minX, maxX: minX + wallT, minZ, maxZ: room.centerZ - DOORWAY_HALF_SPAN },
      { id: `${room.id}-wall-w-s`, roomId: room.id, minX, maxX: minX + wallT, minZ: room.centerZ + DOORWAY_HALF_SPAN, maxZ },
    );
  } else {
    out.push({ id: `${room.id}-wall-w`, roomId: room.id, minX, maxX: minX + wallT, minZ, maxZ });
  }

  // East edge curb (open at doorway)
  if (room.doorways.east) {
    out.push(
      { id: `${room.id}-edge-e-n`, roomId: room.id, minX: maxX - 0.3, maxX, minZ, maxZ: room.centerZ - DOORWAY_HALF_SPAN },
      { id: `${room.id}-edge-e-s`, roomId: room.id, minX: maxX - 0.3, maxX, minZ: room.centerZ + DOORWAY_HALF_SPAN, maxZ },
    );
  } else {
    out.push({ id: `${room.id}-edge-e`, roomId: room.id, minX: maxX - 0.3, maxX, minZ, maxZ });
  }

  // South edge curb (open at doorway)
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

export const CAMPUS_OBSTACLES: readonly CampusObstacleBox[] = [
  ...CAMPUS_ROOMS.flatMap(buildRoomWallObstacles),

  // Lounge (0, 0) furniture
  { id: 'lounge-sofa-back', roomId: 'lounge', minX: -8.8, maxX: -4.4, minZ: -6.4, maxZ: -5.65 },
  { id: 'lounge-sofa-side', roomId: 'lounge', minX: -8.8, maxX: -8.05, minZ: -5.8, maxZ: -2.8 },
  { id: 'lounge-coffee-table', roomId: 'lounge', minX: -6.4, maxX: -4.4, minZ: -4.1, maxZ: -2.8 },
  { id: 'lounge-espresso-bar', roomId: 'lounge', minX: 6.8, maxX: 8.8, minZ: -6.4, maxZ: -3.2 },
  { id: 'lounge-vending', roomId: 'lounge', minX: 7.4, maxX: 8.8, minZ: -2.8, maxZ: -1.9 },
  { id: 'lounge-arcade-1', roomId: 'lounge', minX: -8.6, maxX: -7.2, minZ: 4.4, maxZ: 5.8 },
  { id: 'lounge-arcade-2', roomId: 'lounge', minX: -6.6, maxX: -5.2, minZ: 4.4, maxZ: 5.8 },
  { id: 'lounge-bookshelf', roomId: 'lounge', minX: -4.4, maxX: -2.8, minZ: 5.2, maxZ: 6.3 },
  { id: 'lounge-pingpong', roomId: 'lounge', minX: 4.2, maxX: 7.6, minZ: 3.5, maxZ: 5.5 },

  // 1. Radar Tower (-28, -23)
  { id: 'radar-dish-plinth', roomId: 'radar_tower', minX: -37.2, maxX: -34.2, minZ: -29.8, maxZ: -26.8 },
  { id: 'radar-desk-curved', roomId: 'radar_tower', minX: -33.6, maxX: -24.4, minZ: -28.8, maxZ: -26.8 },
  { id: 'radar-threat-globe', roomId: 'radar_tower', minX: -34.6, maxX: -32.2, minZ: -22.8, maxZ: -20.4 },

  // 2. Briefing Room (0, -23)
  { id: 'briefing-lectern', roomId: 'briefing_room', minX: -1.2, maxX: 1.2, minZ: -28.4, maxZ: -27.1 },
  { id: 'briefing-table', roomId: 'briefing_room', minX: -2.8, maxX: 2.8, minZ: -24.1, maxZ: -21.5 },
  { id: 'briefing-kanban', roomId: 'briefing_room', minX: 6.5, maxX: 7.6, minZ: -28.6, maxZ: -26.6 },

  // 3. Knowledge Lab (+28, -23)
  { id: 'knowledge-holo-table', roomId: 'knowledge_lab', minX: 26.6, maxX: 29.4, minZ: -24.4, maxZ: -21.6 },
  { id: 'knowledge-desk-1', roomId: 'knowledge_lab', minX: 21.6, maxX: 24.4, minZ: -28.8, maxZ: -27.4 },
  { id: 'knowledge-desk-2', roomId: 'knowledge_lab', minX: 30.6, maxX: 33.4, minZ: -28.8, maxZ: -27.4 },
  { id: 'knowledge-vault-rack', roomId: 'knowledge_lab', minX: 35.2, maxX: 37.0, minZ: -29.2, maxZ: -26.6 },

  // 4. Shield Post (+28, 0)
  { id: 'shield-portal-arch', roomId: 'shield_post', minX: 34.6, maxX: 36.4, minZ: -2.6, maxZ: 2.6 },
  { id: 'shield-console-nw', roomId: 'shield_post', minX: 20.2, maxX: 24.8, minZ: -5.8, maxZ: -4.2 },
  { id: 'shield-console-sw', roomId: 'shield_post', minX: 20.2, maxX: 24.8, minZ: 4.2, maxZ: 5.8 },

  // 5. Coding Bay (-28, 0)
  ...CODING_WORKSTATION_PAIRS.map((pair, idx) => {
    const desk = [
      { x: -35.2, z: -5.4 },
      { x: -32.2, z: -5.4 },
      { x: -23.8, z: -5.4 },
      { x: -20.8, z: -5.4 },
      { x: -35.2, z: 3.6 },
      { x: -32.2, z: 3.6 },
      { x: -23.8, z: 3.6 },
      { x: -20.8, z: 3.6 },
    ][idx]!;
    return {
      id: `obs-${pair.deskAnchorId}`,
      roomId: 'coding_bay' as const,
      minX: desk.x - 0.92,
      maxX: desk.x + 0.92,
      minZ: desk.z - 0.48,
      maxZ: desk.z + 0.48,
    };
  }),

  // 6. Docker Station (-28, +23)
  { id: 'docker-pod-1', roomId: 'docker_station', minX: -36.4, maxX: -32.8, minZ: 17.2, maxZ: 19.8 },
  { id: 'docker-pod-2', roomId: 'docker_station', minX: -36.4, maxX: -32.8, minZ: 25.8, maxZ: 28.4 },
  { id: 'docker-rack-row', roomId: 'docker_station', minX: -24.4, maxX: -19.6, minZ: 16.8, maxZ: 18.4 },
  { id: 'docker-console-se', roomId: 'docker_station', minX: -25.0, maxX: -19.6, minZ: 26.4, maxZ: 28.2 },
  { id: 'docker-console-mid', roomId: 'docker_station', minX: -36.0, maxX: -32.4, minZ: 21.8, maxZ: 23.6 },

  // 7. Duel Arena (0, +23) — only center Oracle pedestal blocks inside dais so referees walk up cleanly
  { id: 'arena-oracle-pedestal', roomId: 'duel_arena', minX: -0.45, maxX: 0.45, minZ: 19.85, maxZ: 20.65 },
  { id: 'arena-red-bastion', roomId: 'duel_arena', minX: -10.6, maxX: -7.8, minZ: 18.2, maxZ: 20.4 },
  { id: 'arena-blue-bastion', roomId: 'duel_arena', minX: 7.8, maxX: 10.6, minZ: 18.2, maxZ: 20.4 },

  // 8. Approval Hub (+28, +23)
  { id: 'approval-sign-desk', roomId: 'approval_hub', minX: 31.2, maxX: 35.6, minZ: 18.4, maxZ: 20.0 },
  { id: 'approval-launchpad', roomId: 'approval_hub', minX: 33.6, maxX: 36.4, minZ: 25.6, maxZ: 28.4 },
  { id: 'approval-table', roomId: 'approval_hub', minX: 21.4, maxX: 24.6, minZ: 26.4, maxZ: 27.8 },
];

export const CAMPUS_ANCHORS_BY_ID: ReadonlyMap<string, WorldAnchor> = new Map(
  CAMPUS_ANCHORS.map((anchor) => [anchor.id, anchor]),
);

export const CAMPUS_CODING_DESK_BY_SLUG: Readonly<Record<string, string>> = {
  'threat-intel-analyst': 'coding-desk-01',
  'triage-hunt-analyst': 'coding-desk-02',
  'recon-threat-modeler': 'coding-desk-03',
  arbiter: 'coding-desk-04',
  'security-gatekeeper': 'coding-desk-05',
  'red-team-verifier': 'coding-desk-06',
  'patch-engineer': 'coding-desk-07',
  'containment-officer': 'coding-desk-08',
};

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
