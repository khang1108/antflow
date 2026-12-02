import type { ZoneId } from '../../model/types';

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
