import * as THREE from 'three';
import type { CampusPodSummary } from '../../state/departmentRoster';
import type { CampusIslandPlacement } from './types';
import { resolveDepartmentStatusColor } from './colors';
import {
  COLOR_PYLON_RESTING,
  PEDESTAL_Y,
  FRAME_Y,
  PYLON_OFFSET_Z,
  COMMAND_PORT_OFFSET_X,
  SERVICE_PORT_OFFSET_X,
} from './dimensions';

export function addIslandPlatforms(
  placements: readonly CampusIslandPlacement[],
  placementByKey: Map<string, CampusIslandPlacement>,
  podSummaryByDeptId: ReadonlyMap<string, CampusPodSummary> | undefined,
  pedestalGeo: THREE.ExtrudeGeometry,
  matPedestalTop: THREE.MeshToonMaterial,
  matPedestalSide: THREE.MeshToonMaterial,
  root: THREE.Group,
  subStepGeo: THREE.ExtrudeGeometry,
  matSubStep: THREE.MeshToonMaterial,
  trackMat: <T extends THREE.Material>(m: T) => T,
  pulsingMaterials: { material: THREE.MeshBasicMaterial; baseColor: THREE.Color; speed: number; }[],
  frameGeo: THREE.ExtrudeGeometry,
  bollardBaseGeo: THREE.CylinderGeometry,
  matDarkHardware: THREE.MeshToonMaterial,
  bollardBeaconGeo: THREE.CylinderGeometry,
  bollardCapGeo: THREE.CylinderGeometry,
  matHardwareTrim: THREE.MeshToonMaterial,
  buildPylon: (x: number, z: number, coreColor: string, pulseSpeed: number, pulseActive: boolean) => void,
) {
  // 2 & 3. Chamfered Island Platforms, Gunmetal/Status Perimeter Frames, Corner Bollards & Edge Pylons
  for (const p of placements) {
    placementByKey.set(p.dept.id, p);
    if (p.dept.targetId) {
      placementByKey.set(p.dept.targetId, p);
    }

    const summary = podSummaryByDeptId?.get(p.dept.id);
    const { color: statusColor, active } = resolveDepartmentStatusColor(
      p.dept,
      summary,
    );

    const pedestal = new THREE.Mesh(pedestalGeo, [
      matPedestalTop,
      matPedestalSide,
    ]);
    pedestal.position.set(p.x, PEDESTAL_Y, p.z);
    pedestal.castShadow = true;
    pedestal.receiveShadow = true;
    root.add(pedestal);

    const subStep = new THREE.Mesh(subStepGeo, matSubStep);
    subStep.position.set(p.x, -0.65, p.z);
    subStep.receiveShadow = true;
    root.add(subStep);

    const frameMat = trackMat(new THREE.MeshBasicMaterial({ color: statusColor }));
    if (active) {
      pulsingMaterials.push({
        material: frameMat,
        baseColor: new THREE.Color(statusColor),
        speed:
          summary?.conduitTone === 'rose' || p.dept.status === 'negotiating'
            ? 3.2
            : 1.8,
      });
    }
    const frame = new THREE.Mesh(frameGeo, frameMat);
    frame.position.set(p.x, FRAME_Y, p.z);
    root.add(frame);

    // 4 corner status beacon bollards strictly outside the 26x18 room
    const beaconMat = trackMat(new THREE.MeshBasicMaterial({ color: statusColor }));
    if (active) {
      pulsingMaterials.push({
        material: beaconMat,
        baseColor: new THREE.Color(statusColor),
        speed:
          summary?.conduitTone === 'rose' || p.dept.status === 'negotiating'
            ? 3.8
            : 2.1,
      });
    }

    const cornerOffsets: readonly [number, number][] = [
      [-13.5, -9.5],
      [13.5, -9.5],
      [-13.5, 9.5],
      [13.5, 9.5],
    ];
    for (const [cx, cz] of cornerOffsets) {
      const bollard = new THREE.Group();
      bollard.position.set(p.x + cx, 0, p.z + cz);

      const post = new THREE.Mesh(bollardBaseGeo, matDarkHardware);
      post.position.set(0, -0.21, 0);
      post.castShadow = true;

      const beacon = new THREE.Mesh(bollardBeaconGeo, beaconMat);
      beacon.position.set(0, 0.01, 0);

      const cap = new THREE.Mesh(bollardCapGeo, matHardwareTrim);
      cap.position.set(0, 0.12, 0);
      cap.castShadow = true;

      bollard.add(post, beacon, cap);
      root.add(bollard);
    }

    // Edge Gateway Pylons (quiet titanium-zinc when resting, semantic tone when active)
    if (p.dept.kind === 'fleet_command') {
      buildPylon(
        p.x,
        p.z + PYLON_OFFSET_Z,
        active ? statusColor : COLOR_PYLON_RESTING,
        active ? 3.0 : 1.0,
        active,
      );
    } else {
      buildPylon(
        p.x + COMMAND_PORT_OFFSET_X,
        p.z - PYLON_OFFSET_Z,
        active ? statusColor : COLOR_PYLON_RESTING,
        active ? 2.8 : 1.0,
        active,
      );
      buildPylon(
        p.x + SERVICE_PORT_OFFSET_X,
        p.z - PYLON_OFFSET_Z,
        active ? statusColor : COLOR_PYLON_RESTING,
        active ? 2.6 : 1.0,
        active,
      );
    }
  }
}
