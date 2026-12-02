import type { CampusAgentRefs, CampusCameraRefs, CampusRoomRefs } from '../campus/types';

export function campusBindings() {
  const cameraRefs: CampusCameraRefs = {
    cameraRef: { current: null },
    controlsRef: { current: null },
    focusTweenRef: { current: null },
    reducedMotionRef: { current: false },
  };
  const agentRefs: CampusAgentRefs = {
    agentManagerRef: { current: null },
    selectedIdRef: { current: null },
    hoveredIdRef: { current: null },
    onSelectWorkerRef: { current: () => undefined },
    onHoverWorkerRef: { current: () => undefined },
  };
  const roomRefs: CampusRoomRefs = {
    campusSceneRef: { current: null },
    activeRoomIdRef: { current: 'all' },
    roomVisualStatusesRef: { current: new Map() },
    onSelectRoomRef: { current: () => undefined },
  };
  return { cameraRefs, agentRefs, roomRefs };
}
