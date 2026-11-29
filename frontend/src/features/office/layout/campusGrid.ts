import type { FleetDepartment } from '@/shared/api/fleetCoordinationApi';
import type { StageRoomId } from '../model/types';
import type { CampusIslandPlacement } from '../scene/campusConduits';
import { CAMPUS_ROOMS, CAMPUS_ROOMS_BY_ID } from '../simulation/campusLayout';

export type CampusDepartment = FleetDepartment & {
  displayName?: string;
  language?: 'node_ts' | 'python' | 'other';
};

export interface CampusOverviewCamera {
  targetX: number;
  targetZ: number;
  zoom: number;
}

export const WORKFLOW_CAMPUS_OVERVIEW_CAMERA: CampusOverviewCamera = {
  targetX: 0,
  targetZ: 0.5,
  zoom: 0.56,
};

export const WORKFLOW_STAGE_FOCUS_ZOOM = 1.92;

export function computeWorkflowCampusOverviewCamera(): CampusOverviewCamera {
  return { ...WORKFLOW_CAMPUS_OVERVIEW_CAMERA };
}

export function computeStageRoomFocusTarget(roomId: StageRoomId): {
  targetX: number;
  targetZ: number;
  zoom: number;
} {
  const room = CAMPUS_ROOMS_BY_ID.get(roomId) ?? CAMPUS_ROOMS[0]!;
  return {
    targetX: room.centerX - 1.2,
    targetZ: room.centerZ + 0.8,
    zoom: WORKFLOW_STAGE_FOCUS_ZOOM,
  };
}

export const FLEET_COMMAND_POS = { x: 0, z: -16 } as const;
export const CAMPUS_COLUMNS = 3;
export const X_STEP = 34;
export const FIRST_ROW_Z = 13;
export const Z_STEP = 30;
export const OVERVIEW_ZOOM_MIN = 0.42;
export const OVERVIEW_ZOOM_MAX = 0.7;
export const DEFAULT_OVERVIEW_ZOOM = 0.67;

const ISLAND_WIDTH_PAD = 28;
const ISLAND_DEPTH_PAD = 20;
const BASE_SPAN_SUM = 122;

/**
 * Legacy Concept C placement helper preserved for compatibility.
 */
export function computeCampusPlacements<T extends FleetDepartment>(
  departments: readonly T[],
): Array<{ dept: T; x: number; z: number }> {
  const fleetCmd = departments.find((d) => d.kind === 'fleet_command');
  const repos = departments.filter((d) => d.kind === 'repo_department');
  const result: Array<{ dept: T; x: number; z: number }> = [];

  if (fleetCmd) {
    result.push({
      dept: fleetCmd,
      x: FLEET_COMMAND_POS.x,
      z: FLEET_COMMAND_POS.z,
    });
  }

  repos.forEach((dept, idx) => {
    const row = Math.floor(idx / CAMPUS_COLUMNS);
    const col = idx % CAMPUS_COLUMNS;
    const rowStart = row * CAMPUS_COLUMNS;
    const rowCount = Math.min(CAMPUS_COLUMNS, repos.length - rowStart);
    const rawX = (col - (rowCount - 1) / 2) * X_STEP;
    const x = rawX === 0 ? 0 : rawX;
    const z = FIRST_ROW_Z + row * Z_STEP;
    result.push({ dept, x, z });
  });

  return result;
}

export function computeCampusOverviewCamera(
  placements: readonly Pick<CampusIslandPlacement, 'x' | 'z'>[],
): CampusOverviewCamera {
  if (placements.length === 0) {
    return { targetX: 0, targetZ: 0, zoom: DEFAULT_OVERVIEW_ZOOM };
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const p of placements) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }

  const targetX = (minX + maxX) / 2;
  const targetZ = (minZ + maxZ) / 2;
  const spanW = maxX - minX + ISLAND_WIDTH_PAD;
  const spanD = maxZ - minZ + ISLAND_DEPTH_PAD;
  const rawZoom =
    DEFAULT_OVERVIEW_ZOOM *
    (BASE_SPAN_SUM / Math.max(BASE_SPAN_SUM, spanW + spanD));
  const zoom = Math.min(
    OVERVIEW_ZOOM_MAX,
    Math.max(OVERVIEW_ZOOM_MIN, Number(rawZoom.toFixed(3))),
  );

  return {
    targetX: targetX === 0 ? 0 : targetX,
    targetZ: targetZ === 0 ? 0 : targetZ,
    zoom,
  };
}

export function getDepartmentDisplayLabel(dept: {
  name: string;
  displayName?: string;
}): string {
  const trimmed = dept.displayName?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : dept.name;
}
