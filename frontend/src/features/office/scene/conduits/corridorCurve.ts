import * as THREE from 'three';
import { FLOOR_DEPTH, FLOOR_WIDTH } from '../../simulation/floorPlan';
import { CORRIDOR_Z_MIN, CORRIDOR_Z_MAX, SUBFLOOR_Y } from './dimensions';
import type { CampusIslandPlacement } from './types';

export function clampCorridorZ(z: number): number {
  return Math.max(CORRIDOR_Z_MIN, Math.min(CORRIDOR_Z_MAX, z));
}

export function isInsideAnyIsland(
  x: number,
  z: number,
  placements: readonly CampusIslandPlacement[],
): boolean {
  const halfW = FLOOR_WIDTH / 2 + 0.8;
  const halfD = FLOOR_DEPTH / 2 + 0.8;
  for (const p of placements) {
    if (
      x >= p.x - halfW &&
      x <= p.x + halfW &&
      z >= p.z - halfD &&
      z <= p.z + halfD
    ) {
      return true;
    }
  }
  return false;
}

export function buildPcbCorridorCurve(
  startX: number,
  startZ: number,
  endX: number,
  endZ: number,
  laneZ: number,
  placements: readonly CampusIslandPlacement[],
): { curve: THREE.CatmullRomCurve3; corridorMidX: number; corridorMidZ: number } {
  const safeLaneZ = clampCorridorZ(laneZ);
  const dx = endX - startX;
  const absDx = Math.abs(dx);
  const signX = dx >= 0 ? 1 : -1;

  const signStart = safeLaneZ >= startZ ? 1 : -1;
  const signEnd = endZ >= safeLaneZ ? 1 : -1;

  const points: THREE.Vector3[] = [new THREE.Vector3(startX, SUBFLOOR_Y, startZ)];

  if (absDx < 1.2) {
    points.push(
      new THREE.Vector3(startX, SUBFLOOR_Y, (startZ + safeLaneZ) * 0.5),
      new THREE.Vector3((startX + endX) * 0.5, SUBFLOOR_Y, safeLaneZ),
      new THREE.Vector3(endX, SUBFLOOR_Y, (safeLaneZ + endZ) * 0.5),
    );
  } else {
    const chamfer = Math.min(
      0.85,
      absDx * 0.28,
      Math.abs(safeLaneZ - startZ) * 0.45,
      Math.abs(endZ - safeLaneZ) * 0.45,
    );
    const entryLeadZ = safeLaneZ - signStart * chamfer;
    const exitLeadZ = safeLaneZ + signEnd * chamfer;
    const cornerStartX = startX + signX * chamfer;
    const cornerEndX = endX - signX * chamfer;

    if (Math.abs(entryLeadZ - startZ) > 0.3) {
      points.push(new THREE.Vector3(startX, SUBFLOOR_Y, (startZ + entryLeadZ) * 0.5));
    }
    points.push(new THREE.Vector3(startX, SUBFLOOR_Y, entryLeadZ));
    points.push(new THREE.Vector3(cornerStartX, SUBFLOOR_Y, safeLaneZ));

    const midX = (cornerStartX + cornerEndX) * 0.5;
    if (Math.abs(cornerEndX - cornerStartX) > 2.4) {
      points.push(new THREE.Vector3(midX, SUBFLOOR_Y, safeLaneZ));
    }

    points.push(new THREE.Vector3(cornerEndX, SUBFLOOR_Y, safeLaneZ));
    points.push(new THREE.Vector3(endX, SUBFLOOR_Y, exitLeadZ));
    if (Math.abs(endZ - exitLeadZ) > 0.3) {
      points.push(new THREE.Vector3(endX, SUBFLOOR_Y, (exitLeadZ + endZ) * 0.5));
    }
  }

  points.push(new THREE.Vector3(endX, SUBFLOOR_Y, endZ));

  let midX = (startX + endX) * 0.5;
  let midZ = safeLaneZ;
  if (isInsideAnyIsland(midX, midZ, placements)) {
    midX = startX;
    midZ = clampCorridorZ((CORRIDOR_Z_MIN + CORRIDOR_Z_MAX) * 0.5);
  }

  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal', 0.35);
  return { curve, corridorMidX: midX, corridorMidZ: midZ };
}
