import * as THREE from 'three';
import type { CampusPodSummary } from '../../state/departmentRoster';
import type { CampusIslandPlacement } from './types';
import { isDepartmentActive, resolveConduitToneColor } from './colors';
import { clampCorridorZ, buildPcbCorridorCurve } from './corridorCurve';
import {
  PYLON_OFFSET_Z,
  COMMAND_PORT_OFFSET_X,
  COLOR_AMBER,
  COLOR_SUBFLOOR_RESTING,
} from './dimensions';

export function addCommandBusConduits(
  placements: readonly CampusIslandPlacement[],
  podSummaryByDeptId: ReadonlyMap<string, CampusPodSummary> | undefined,
  addSubfloorConduit: (curve: THREE.CatmullRomCurve3, colorHex: string, active: boolean) => void,
  addOverheadLaserArc: (fromX: number, fromZ: number, toX: number, toZ: number, colorHex: string, corridorPullZ?: number) => void,
) {
  // A. Command Bus: Security HQ south pylon -> corridor trunk -> each Service Pod north command port
  const fleetCmd = placements.find((p) => p.dept.kind === 'fleet_command');
  const repos = placements.filter((p) => p.dept.kind === 'repo_department');

  if (fleetCmd) {
    const fcPortX = fleetCmd.x;
    const fcPortZ = fleetCmd.z + PYLON_OFFSET_Z;
    const fcActive = isDepartmentActive(fleetCmd.dept);

    repos.forEach((repo, idx) => {
      const repoPortX = repo.x + COMMAND_PORT_OFFSET_X;
      const repoPortZ = repo.z - PYLON_OFFSET_Z;
      const laneZ = clampCorridorZ(-3.15 + (idx % 3) * 0.35);
      const repoSummary = podSummaryByDeptId?.get(repo.dept.id);

      const hasOverheadArc = podSummaryByDeptId
        ? Boolean(repoSummary?.hasActiveConduit)
        : fcActive || isDepartmentActive(repo.dept);

      const arcColor = repoSummary?.hasActiveConduit
        ? resolveConduitToneColor(repoSummary.conduitTone)
        : COLOR_AMBER;

      const { curve } = buildPcbCorridorCurve(
        fcPortX,
        fcPortZ,
        repoPortX,
        repoPortZ,
        laneZ,
        placements,
      );
      addSubfloorConduit(
        curve,
        hasOverheadArc ? arcColor : COLOR_SUBFLOOR_RESTING,
        hasOverheadArc,
      );

      if (hasOverheadArc) {
        addOverheadLaserArc(fcPortX, fcPortZ, repoPortX, repoPortZ, arcColor);
      }
    });
  }
}
