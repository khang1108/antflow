import { useImperativeHandle, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { MapControls } from 'three/addons/controls/MapControls.js';
import type { OfficeAgentManager } from '../scene/agentManager';
import type { RoomVisualStatus, WorkflowCampusSceneHandle } from '../scene/buildWorkflowCampusScene';
import type { StageRoomId } from '../model/types';
import type { CampusViewport3DProps, FocusTween } from './campus/types';
import { MIN_ZOOM, MAX_ZOOM } from './campus/constants';
import { useCampusCameraActions } from './campus/useCampusCameraActions';
import { useCampusReactiveEffects } from './campus/useCampusReactiveEffects';
import { useCampusScene } from './campus/useCampusScene';
import { CampusRoomBadges } from './campus/CampusRoomBadges';
import { CampusWorkerLabels } from './campus/CampusWorkerLabels';
import { CampusCameraControls } from './campus/CampusCameraControls';

export type { OfficeViewportHandle, CampusViewport3DProps } from './campus/types';

export function CampusViewport3D({
  ref,
  workers,
  stagePlan,
  activeRoomId,
  selectedWorkerId,
  hoveredWorkerId,
  reducedMotion,
  onSelectRoom,
  onSelectWorker,
  onHoverWorker,
}: CampusViewport3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  const labelNodesRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const roomBadgeNodesRef = useRef<Map<StageRoomId, HTMLButtonElement>>(new Map());

  const cameraRef = useRef<THREE.OrthographicCamera | null>(null);
  const controlsRef = useRef<MapControls | null>(null);
  const agentManagerRef = useRef<OfficeAgentManager | null>(null);
  const campusSceneRef = useRef<WorkflowCampusSceneHandle | null>(null);
  const focusTweenRef = useRef<FocusTween | null>(null);

  const reducedMotionRef = useRef(reducedMotion);
  const [bloomEnabled, setBloomEnabled] = useState(false);
  const bloomEnabledRef = useRef(false);
  const activeRoomIdRef = useRef(activeRoomId);
  const selectedIdRef = useRef(selectedWorkerId);
  const hoveredIdRef = useRef(hoveredWorkerId);
  const onSelectRoomRef = useRef(onSelectRoom);
  const onSelectWorkerRef = useRef(onSelectWorker);
  const onHoverWorkerRef = useRef(onHoverWorker);

  const roomVisualStatuses = useMemo<ReadonlyMap<StageRoomId, RoomVisualStatus>>(() => {
    const map = new Map<StageRoomId, RoomVisualStatus>();
    for (const [roomId, summary] of stagePlan.summaryByRoomId) {
      map.set(roomId, {
        active: summary.active,
        tone: summary.tone,
      });
    }
    return map;
  }, [stagePlan]);
  const roomVisualStatusesRef = useRef(roomVisualStatuses);

  const { applyCameraTarget, resetCameraToOverview, focusWorkerById } = useCampusCameraActions(
    { cameraRef, controlsRef, focusTweenRef, reducedMotionRef }, { agentManagerRef },
  );

  useCampusReactiveEffects(
    {
      reducedMotion, onSelectRoom, onSelectWorker, onHoverWorker,
      activeRoomId, selectedWorkerId, hoveredWorkerId, workers,
    },
    bloomEnabled, bloomEnabledRef, roomVisualStatuses,
    { cameraRef, controlsRef, focusTweenRef, reducedMotionRef },
    { agentManagerRef, selectedIdRef, hoveredIdRef, onSelectWorkerRef, onHoverWorkerRef },
    { campusSceneRef, activeRoomIdRef, roomVisualStatusesRef, onSelectRoomRef },
    applyCameraTarget, resetCameraToOverview,
  );

  useImperativeHandle(
    ref,
    () => ({
      focusWorker: (workerId: string) => {
        focusWorkerById(workerId);
      },
      resetOverview: () => {
        if (activeRoomIdRef.current !== 'all') {
          onSelectRoomRef.current('all');
        }
        resetCameraToOverview(false);
      },
    }),
    [focusWorkerById, resetCameraToOverview],
  );

  useCampusScene(
    containerRef, workers,
    { cameraRef, controlsRef, focusTweenRef, reducedMotionRef },
    { agentManagerRef, selectedIdRef, hoveredIdRef, onSelectWorkerRef, onHoverWorkerRef },
    { campusSceneRef, activeRoomIdRef, roomVisualStatusesRef, onSelectRoomRef },
    { labelNodesRef, roomBadgeNodesRef }, bloomEnabledRef, focusWorkerById,
  );

  const handleZoomBy = (factor: number) => {
    const camera = cameraRef.current;
    if (!camera) return;
    focusTweenRef.current = null;
    camera.zoom = THREE.MathUtils.clamp(camera.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    camera.updateProjectionMatrix();
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0d0d12]">
      <div ref={containerRef} className="h-full w-full" />

      {/* Projected HUD layer: 9 Stage Building roof badges & Smart-LOD Chibi nameplates */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <CampusRoomBadges
        stagePlan={stagePlan}
        activeRoomId={activeRoomId}
        onSelectRoom={onSelectRoom}
        roomBadgeNodesRef={roomBadgeNodesRef}
        />

        <CampusWorkerLabels
          stagePlan={stagePlan}
          selectedWorkerId={selectedWorkerId}
          hoveredWorkerId={hoveredWorkerId}
          onSelectWorker={onSelectWorker}
          onHoverWorker={onHoverWorker}
          labelNodesRef={labelNodesRef}
          hoveredIdRef={hoveredIdRef}
          focusWorkerById={focusWorkerById}
        />
      </div>

      <CampusCameraControls
        activeRoomId={activeRoomId}
        onSelectRoom={onSelectRoom}
        handleZoomBy={handleZoomBy}
        resetCameraToOverview={resetCameraToOverview}
        setBloomEnabled={setBloomEnabled}
        bloomEnabled={bloomEnabled}
      />
    </div>
  );
}
