import { useEffect, type RefObject } from 'react';
import { computeStageRoomFocusTarget } from '../../layout/campusGrid';
import type { RoomVisualStatus } from '../../scene/buildWorkflowCampusScene';
import type { StageRoomId } from '../../model/types';
import type {
  CampusViewport3DProps,
  CampusCameraRefs,
  CampusAgentRefs,
  CampusRoomRefs,
  ApplyCameraTarget,
} from './types';

export function useCampusReactiveEffects(
  {
    reducedMotion, onSelectRoom, onSelectWorker, onHoverWorker,
    activeRoomId, selectedWorkerId, hoveredWorkerId, workers,
  }: Omit<CampusViewport3DProps, 'ref' | 'stagePlan'>,
  bloomEnabled: boolean, bloomEnabledRef: RefObject<boolean>,
  roomVisualStatuses: ReadonlyMap<StageRoomId, RoomVisualStatus>,
  { cameraRef, controlsRef, reducedMotionRef }: CampusCameraRefs,
  { agentManagerRef, selectedIdRef, hoveredIdRef, onSelectWorkerRef, onHoverWorkerRef }: CampusAgentRefs,
  { activeRoomIdRef, roomVisualStatusesRef, onSelectRoomRef }: CampusRoomRefs,
  applyCameraTarget: ApplyCameraTarget, resetCameraToOverview: (instant?: boolean) => void,
) {
  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
    // Component-owned refs/setters are stable; retain the original dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reducedMotion]);

  useEffect(() => {
    bloomEnabledRef.current = bloomEnabled;
    // Component-owned refs/setters are stable; retain the original dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bloomEnabled]);

  useEffect(() => {
    onSelectRoomRef.current = onSelectRoom;
    // Component-owned refs/setters are stable; retain the original dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onSelectRoom]);

  useEffect(() => {
    onSelectWorkerRef.current = onSelectWorker;
    // Component-owned refs/setters are stable; retain the original dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onSelectWorker]);

  useEffect(() => {
    onHoverWorkerRef.current = onHoverWorker;
    // Component-owned refs/setters are stable; retain the original dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onHoverWorker]);

  useEffect(() => {
    roomVisualStatusesRef.current = roomVisualStatuses;
    // Component-owned refs/setters are stable; retain the original dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomVisualStatuses]);

  useEffect(() => {
    activeRoomIdRef.current = activeRoomId;
    if (!cameraRef.current || !controlsRef.current) return;
    if (activeRoomId === 'all') {
      resetCameraToOverview(false);
    } else {
      const target = computeStageRoomFocusTarget(activeRoomId);
      applyCameraTarget(target.targetX, target.targetZ, target.zoom, false);
    }
    // Component-owned refs/setters are stable; retain the original dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRoomId, applyCameraTarget, resetCameraToOverview]);

  useEffect(() => {
    selectedIdRef.current = selectedWorkerId;
    agentManagerRef.current?.setSelectedWorker(selectedWorkerId);
    // Component-owned refs/setters are stable; retain the original dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedWorkerId]);

  useEffect(() => {
    hoveredIdRef.current = hoveredWorkerId;
    agentManagerRef.current?.setHoveredWorker(hoveredWorkerId);
    // Component-owned refs/setters are stable; retain the original dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hoveredWorkerId]);

  useEffect(() => {
    agentManagerRef.current?.syncWorkers(workers, !reducedMotion);
    // Component-owned refs/setters are stable; retain the original dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workers, reducedMotion]);

}
