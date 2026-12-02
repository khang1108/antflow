import * as THREE from 'three';
import { findCampusRoomAt } from '../../simulation/campusLayout';
import type { CampusResources } from './createCampusResources';
import type { CampusCameraRefs, CampusAgentRefs, CampusRoomRefs } from './types';

export function createCampusInteractions(
  { canvas, camera, agentManager }: CampusResources,
  { focusTweenRef }: CampusCameraRefs,
  { hoveredIdRef, onHoverWorkerRef, onSelectWorkerRef }: CampusAgentRefs,
  { onSelectRoomRef }: CampusRoomRefs,
  focusWorkerById: (id: string) => boolean,
) {
  const raycaster = new THREE.Raycaster();
  const pointerVec = new THREE.Vector2();
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const planeHitVec = new THREE.Vector3();

  let downPos: { x: number; y: number; } | null = null;
  let cachedRect = canvas.getBoundingClientRect();
  let lastPickMs = 0;

  const refreshCanvasRect = () => {
    cachedRect = canvas.getBoundingClientRect();
  };

  const computeNdc = (event: PointerEvent) => ({
    x: ((event.clientX - cachedRect.left) / Math.max(1, cachedRect.width)) * 2 - 1,
    y: -((event.clientY - cachedRect.top) / Math.max(1, cachedRect.height)) * 2 + 1,
  });

  const interruptTween = () => {
    focusTweenRef.current = null;
  };

  const handlePointerDown = (event: PointerEvent) => {
    interruptTween();
    refreshCanvasRect();
    if (event.button === 0) {
      downPos = { x: event.clientX, y: event.clientY };
    }
  };

  const handlePointerMove = (event: PointerEvent) => {
    if (downPos !== null || event.buttons !== 0) {
      canvas.style.cursor = 'grabbing';
      return;
    }
    const now = performance.now();
    if (now - lastPickMs < 28) return;
    lastPickMs = now;

    const ndc = computeNdc(event);
    const hitId = agentManager.pickWorkerAtNdc(ndc.x, ndc.y, camera);
    canvas.style.cursor = hitId ? 'pointer' : 'grab';

    if (hitId !== hoveredIdRef.current) {
      onHoverWorkerRef.current(hitId);
    }
  };

  const handlePointerUp = (event: PointerEvent) => {
    if (event.button !== 0 || !downPos) {
      downPos = null;
      return;
    }
    const moveDist = Math.hypot(
      event.clientX - downPos.x,
      event.clientY - downPos.y,
    );
    downPos = null;

    if (moveDist <= 5) {
      const ndc = computeNdc(event);
      const hitId = agentManager.pickWorkerAtNdc(ndc.x, ndc.y, camera);
      if (hitId) {
        onSelectWorkerRef.current(hitId);
        focusWorkerById(hitId);
      } else {
        onSelectWorkerRef.current(null);
      }
    }
  };

  const handlePointerLeave = () => {
    canvas.style.cursor = 'grab';
    if (hoveredIdRef.current !== null) {
      onHoverWorkerRef.current(null);
    }
  };

  const handleDoubleClick = (event: MouseEvent) => {
    const rect = canvas.getBoundingClientRect();
    pointerVec.set(
      ((event.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
      -((event.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
    );
    raycaster.setFromCamera(pointerVec, camera);
    if (raycaster.ray.intersectPlane(groundPlane, planeHitVec) !== null) {
      const room = findCampusRoomAt(planeHitVec.x, planeHitVec.z);
      if (room) {
        onSelectRoomRef.current(room.id);
      }
    }
  };

  canvas.addEventListener('pointerdown', handlePointerDown);
  canvas.addEventListener('pointermove', handlePointerMove);
  canvas.addEventListener('pointerup', handlePointerUp);
  canvas.addEventListener('pointerleave', handlePointerLeave);
  canvas.addEventListener('dblclick', handleDoubleClick);
  canvas.addEventListener('wheel', interruptTween, { passive: true });

  return {
    refreshCanvasRect,
    isPointerDown: () => downPos !== null,
    dispose: () => {
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('pointerleave', handlePointerLeave);
      canvas.removeEventListener('dblclick', handleDoubleClick);
      canvas.removeEventListener('wheel', interruptTween);
    },
  };
}
