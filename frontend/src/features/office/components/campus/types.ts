import type { Ref, RefObject } from 'react';
import type * as THREE from 'three';
import type { MapControls } from 'three/addons/controls/MapControls.js';
import type { OfficeWorker, StageRoomId } from '../../model/types';
import type { OfficeAgentManager } from '../../scene/agentManager';
import type { RoomVisualStatus, WorkflowCampusSceneHandle } from '../../scene/buildWorkflowCampusScene';
import type { WorkflowStagePlan } from '../../state/departmentRoster';

export interface OfficeViewportHandle {
  focusWorker: (workerId: string) => void;
  resetOverview: () => void;
  zoomBy?: (factor: number) => void;
}

export interface CampusViewport3DProps {
  ref?: Ref<OfficeViewportHandle>;
  workers: readonly OfficeWorker[];
  stagePlan: WorkflowStagePlan;
  activeRoomId: 'all' | StageRoomId;
  selectedWorkerId: string | null;
  hoveredWorkerId: string | null;
  reducedMotion: boolean;
  onSelectRoom: (roomId: 'all' | StageRoomId) => void;
  onSelectWorker: (workerId: string | null) => void;
  onHoverWorker: (workerId: string | null) => void;
}

export interface FocusTween {
  targetPos: THREE.Vector3;
  targetZoom: number;
}

export interface CampusCameraRefs {
  cameraRef: RefObject<THREE.OrthographicCamera | null>;
  controlsRef: RefObject<MapControls | null>;
  focusTweenRef: RefObject<FocusTween | null>;
  reducedMotionRef: RefObject<boolean>;
}

export interface CampusAgentRefs {
  agentManagerRef: RefObject<OfficeAgentManager | null>;
  selectedIdRef: RefObject<string | null>;
  hoveredIdRef: RefObject<string | null>;
  onSelectWorkerRef: RefObject<(workerId: string | null) => void>;
  onHoverWorkerRef: RefObject<(workerId: string | null) => void>;
}

export interface CampusRoomRefs {
  campusSceneRef: RefObject<WorkflowCampusSceneHandle | null>;
  activeRoomIdRef: RefObject<'all' | StageRoomId>;
  roomVisualStatusesRef: RefObject<ReadonlyMap<StageRoomId, RoomVisualStatus>>;
  onSelectRoomRef: RefObject<(roomId: 'all' | StageRoomId) => void>;
}

export interface CampusProjectionRefs {
  labelNodesRef: RefObject<Map<string, HTMLButtonElement>>;
  roomBadgeNodesRef: RefObject<Map<StageRoomId, HTMLButtonElement>>;
}

export type ApplyCameraTarget = (x: number, z: number, zoom: number, instant?: boolean) => void;
