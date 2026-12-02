import * as THREE from 'three';
import type { CrossServiceLink } from '@/shared/api/fleetGraphApi';
import type { CampusPodSummary } from '../../state/departmentRoster';
import { CampusIslandPlacement, ConduitMidpointAnchor } from './types';
import { isDepartmentActive, resolveProtocolColor } from './colors';
import { clampCorridorZ, buildPcbCorridorCurve } from './corridorCurve';
import { PYLON_OFFSET_Z, SERVICE_PORT_OFFSET_X } from './dimensions';

export function addServiceMeshConduits(
  links: readonly CrossServiceLink[],
  placementByKey: Map<string, CampusIslandPlacement>,
  podSummaryByDeptId: ReadonlyMap<string, CampusPodSummary> | undefined,
  placements: readonly CampusIslandPlacement[],
  addSubfloorConduit: (curve: THREE.CatmullRomCurve3, colorHex: string, active: boolean) => void,
  addOverheadLaserArc: (fromX: number, fromZ: number, toX: number, toZ: number, colorHex: string, corridorPullZ?: number) => void,
) {
  // B. Service Mesh: producer service port -> corridor -> consumer service port
  const midpointAnchors: ConduitMidpointAnchor[] = [];
  const pairSeenCount = new Map<string, number>();

  links.forEach((link, idx) => {
    const from = placementByKey.get(link.producerServiceId);
    const to = placementByKey.get(link.consumerServiceId);
    if (!from || !to || from.dept.id === to.dept.id) return;

    const pairKey = [from.dept.id, to.dept.id].sort().join('::');
    const pairIdx = pairSeenCount.get(pairKey) ?? 0;
    pairSeenCount.set(pairKey, pairIdx + 1);

    const fromPortX =
      from.dept.kind === 'fleet_command'
        ? from.x
        : from.x + SERVICE_PORT_OFFSET_X + (pairIdx % 2 === 0 ? 0 : -0.35);
    const fromPortZ =
      from.dept.kind === 'fleet_command'
        ? from.z + PYLON_OFFSET_Z
        : from.z - PYLON_OFFSET_Z;

    const toPortX =
      to.dept.kind === 'fleet_command'
        ? to.x
        : to.x + SERVICE_PORT_OFFSET_X + (pairIdx % 2 === 0 ? 0 : 0.35);
    const toPortZ =
      to.dept.kind === 'fleet_command'
        ? to.z + PYLON_OFFSET_Z
        : to.z - PYLON_OFFSET_Z;

    const laneZ = clampCorridorZ(-0.9 - ((idx + pairIdx) % 4) * 0.42);
    const linkColor = resolveProtocolColor(link.protocol);
    const active = podSummaryByDeptId
      ? Boolean(
          podSummaryByDeptId.get(from.dept.id)?.hasActiveConduit ||
            podSummaryByDeptId.get(to.dept.id)?.hasActiveConduit,
        )
      : isDepartmentActive(from.dept) || isDepartmentActive(to.dept);

    const { curve, corridorMidX, corridorMidZ } = buildPcbCorridorCurve(
      fromPortX,
      fromPortZ,
      toPortX,
      toPortZ,
      laneZ,
      placements,
    );
    addSubfloorConduit(curve, linkColor, active);

    midpointAnchors.push({
      id: `${link.producerServiceId}->${link.consumerServiceId}:${link.protocol}:${idx}`,
      label: link.protocol.toUpperCase(),
      color: linkColor,
      x: corridorMidX,
      y: 0.25,
      z: corridorMidZ,
      active,
    });

    if (active) {
      const sameSouthRow =
        from.dept.kind === 'repo_department' && to.dept.kind === 'repo_department';
      addOverheadLaserArc(
        fromPortX,
        fromPortZ,
        toPortX,
        toPortZ,
        linkColor,
        sameSouthRow ? -1.4 - pairIdx * 0.4 : 0,
      );
    }
  });

  return { midpointAnchors };
}
