import { POD_X_POSITIONS, POD_A_DESK_Z, POD_B_DESK_Z } from './workstations';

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
