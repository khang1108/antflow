import * as THREE from 'three';
import { CAMPUS_ROOMS } from '../../simulation/campusLayout';
import type { OfficeAgentManager } from '../../scene/agentManager';
import { LOD_ZOOM_THRESHOLD } from './constants';
import type { CampusAgentRefs, CampusRoomRefs, CampusProjectionRefs } from './types';
import type { createProjectedStyleCache } from './projectedStyle';

function projectWorldToScreen(
  worldPos: THREE.Vector3,
  camera: THREE.Camera,
  width: number,
  height: number,
): { x: number; y: number; visible: boolean; } {
  const projected = worldPos.project(camera);
  const visible =
    projected.z >= -1 &&
    projected.z <= 1 &&
    projected.x >= -1.08 &&
    projected.x <= 1.08 &&
    projected.y >= -1.08 &&
    projected.y <= 1.08;
  return {
    x: ((projected.x + 1) / 2) * width,
    y: ((-projected.y + 1) / 2) * height,
    visible,
  };
}

export function createCampusProjection(
  { activeRoomIdRef }: CampusRoomRefs,
  { selectedIdRef, hoveredIdRef }: CampusAgentRefs,
  { labelNodesRef, roomBadgeNodesRef }: CampusProjectionRefs,
  { applyProjectedStyle }: ReturnType<typeof createProjectedStyleCache>,
) {
  const badgeWorldVec = new THREE.Vector3();
  return (camera: THREE.OrthographicCamera, agentManager: OfficeAgentManager, viewW: number, viewH: number) => {
    const activeRoom = activeRoomIdRef.current;
    const isOverviewZoom = activeRoom === 'all' && camera.zoom < LOD_ZOOM_THRESHOLD;

    // 1. Roof badges above each of the 9 stage buildings
    for (const room of CAMPUS_ROOMS) {
      const el = roomBadgeNodesRef.current.get(room.id);
      if (!el) continue;
      badgeWorldVec.set(room.centerX, 3.6, room.centerZ - room.depth / 2 + 0.3);
      const projected = projectWorldToScreen(badgeWorldVec, camera, viewW, viewH);
      applyProjectedStyle(
        el,
        projected.visible,
        'inline-flex',
        projected.x,
        projected.y,
        'translate(-50%, -50%)',
      );
    }

    // 2. Chibi nameplates with Smart LOD
    const labels = agentManager.projectLabels(camera, viewW, viewH);
    for (const label of labels) {
      const el = labelNodesRef.current.get(label.workerId);
      if (!el) continue;

      const isSelected = label.workerId === selectedIdRef.current;
      const isHovered = label.workerId === hoveredIdRef.current;
      const inScreenBounds =
        label.visible &&
        label.x >= 12 &&
        label.x <= viewW - 12 &&
        label.y >= 12 &&
        label.y <= viewH - 12;

      const showLabel =
        inScreenBounds && (!isOverviewZoom || isSelected || isHovered);

      applyProjectedStyle(
        el,
        showLabel,
        'flex',
        label.x,
        label.y,
        'translate(-50%, -100%)',
      );
    }
  };
}
