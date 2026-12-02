import { useOfficeKeyboard } from './view/useOfficeKeyboard';
import { useOpenCampaignRuns } from './view/useOpenCampaignRuns';
import { OfficeCameraSwitcher } from './view/OfficeCameraSwitcher';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { CampaignOfficeLink } from '@/features/campaigns/components/CampaignOfficeLink';
import {
  OFFICE_FOCUS_DEPT_EVENT,
  OFFICE_FOCUS_DEPT_STORAGE_KEY,
  type OfficeFocusDeptDetail,
} from '@/features/repositories/repositories.utils';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { useAppStore } from '@/store/useAppStore';
import { CampusViewport3D, type OfficeViewportHandle } from './components/CampusViewport3D';
import { OfficeInspectorPanel } from './components/OfficeInspectorPanel';
import { OfficeRosterPanel } from './components/OfficeRosterPanel';
import { WarRoomChatPanel } from './components/WarRoomChatPanel';
import { STAGE_ROOM_META } from './model/tokens';
import type { StageRoomId } from './model/types';
import {
  buildOfficeAgentsFromOpenRuns,
} from './state/dataSource';
import {
  buildWorkflowStagePlan,
  resolveStageRoomForTarget,
} from './state/departmentRoster';
import { useIncidentActivity } from './state/useIncidentActivity';

export function VirtualOfficePage() {
  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--bg-canvas)]">
      <CampaignOfficeLink />
      <div className="min-h-0 flex-1 overflow-hidden"><OfficeCampus /></div>
    </div>
  );
}

function OfficeCampus() {
  const selectIncident = useIncidentsStore((s) => s.selectIncident);
  const setRoute = useAppStore((s) => s.setRoute);
  const {
    activityByRole,
    recentEventsByRole,
    warRoomMessages,
    trackedIncidents,
    connectionState,
  } = useIncidentActivity(true);

  const openCampaignRuns = useOpenCampaignRuns();

  const viewportRef = useRef<OfficeViewportHandle | null>(null);
  const [warRoomRoleFilter, setWarRoomRoleFilter] = useState<string | null>(null);
  const [selectedWorkerId, setSelectedWorkerId] = useState<string | null>(null);
  const [hoveredWorkerId, setHoveredWorkerId] = useState<string | null>(null);
  const [activeRoomId, setActiveRoomId] = useState<'all' | StageRoomId>('all');

  const [reducedMotion] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );

  const liveWorkers = useMemo(
    () =>
      buildOfficeAgentsFromOpenRuns({
        openCampaignRuns,
        activityByRole,
        recentEventsByRole,
      }),
    [openCampaignRuns, activityByRole, recentEventsByRole],
  );

  const stagePlan = useMemo(
    () => buildWorkflowStagePlan(liveWorkers),
    [liveWorkers],
  );

  const focusTargetStageRoom = useCallback(
    (deptId: string) => {
      const targetId = deptId.startsWith('dept:') ? deptId.slice(5) : deptId;
      const roomId = resolveStageRoomForTarget(targetId, stagePlan.workers);
      setActiveRoomId(roomId ?? 'all');
    },
    [stagePlan.workers],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const stored = window.sessionStorage.getItem(OFFICE_FOCUS_DEPT_STORAGE_KEY);
    if (stored) {
      window.sessionStorage.removeItem(OFFICE_FOCUS_DEPT_STORAGE_KEY);
      queueMicrotask(() => focusTargetStageRoom(stored));
    }
    const handleFocusDept = (event: Event) => {
      const deptId = (event as CustomEvent<OfficeFocusDeptDetail>).detail?.departmentId;
      if (!deptId) return;
      try {
        window.sessionStorage.removeItem(OFFICE_FOCUS_DEPT_STORAGE_KEY);
      } catch {
        // ignore storage errors
      }
      focusTargetStageRoom(deptId);
    };
    window.addEventListener(OFFICE_FOCUS_DEPT_EVENT, handleFocusDept);
    return () => window.removeEventListener(OFFICE_FOCUS_DEPT_EVENT, handleFocusDept);
  }, [focusTargetStageRoom]);

  useOfficeKeyboard(viewportRef, setSelectedWorkerId);

  const visibleWorkers = useMemo(() => {
    if (activeRoomId === 'all') return stagePlan.workers;
    return stagePlan.workersByRoomId.get(activeRoomId) ?? [];
  }, [activeRoomId, stagePlan]);

  const selectedWorker = useMemo(() => {
    if (!selectedWorkerId) return null;
    return (
      stagePlan.workers.find(
        (w) => w.workerId === selectedWorkerId || w.baseWorkerId === selectedWorkerId,
      ) ?? null
    );
  }, [selectedWorkerId, stagePlan.workers]);

  const handleSelectAndFocusWorker = useCallback((workerId: string | null) => {
    setSelectedWorkerId(workerId);
    if (workerId) {
      viewportRef.current?.focusWorker(workerId);
    }
  }, []);

  const activeRoomMeta = activeRoomId === 'all' ? null : STAGE_ROOM_META[activeRoomId];

  return (
    <section
      aria-label="3D Virtual Office Workspace"
      className="relative h-full w-full overflow-hidden bg-[var(--bg-canvas)] select-none"
    >
      <CampusViewport3D
        ref={viewportRef}
        workers={stagePlan.workers}
        stagePlan={stagePlan}
        activeRoomId={activeRoomId}
        selectedWorkerId={selectedWorkerId}
        hoveredWorkerId={hoveredWorkerId}
        reducedMotion={reducedMotion}
        onSelectRoom={setActiveRoomId}
        onSelectWorker={setSelectedWorkerId}
        onHoverWorker={setHoveredWorkerId}
      />

      <OfficeCameraSwitcher
        activeRoomId={activeRoomId}
        stagePlan={stagePlan}
        setActiveRoomId={setActiveRoomId}
      />

      <OfficeRosterPanel
        workers={visibleWorkers}
        selectedWorkerId={selectedWorker?.workerId ?? null}
        onSelectWorker={handleSelectAndFocusWorker}
        activeDeptKind={activeRoomId === 'all' ? 'all' : 'repo_department'}
        activeDeptName={activeRoomMeta ? activeRoomMeta.label : undefined}
      />

      <WarRoomChatPanel
        messages={warRoomMessages}
        trackedIncidents={trackedIncidents}
        roleFilter={warRoomRoleFilter}
        onClearRoleFilter={() => setWarRoomRoleFilter(null)}
        onSelectRoleFilter={(roleTitle) => setWarRoomRoleFilter(roleTitle)}
        workers={stagePlan.workers}
        activityByRole={activityByRole}
        connectionState={connectionState}
        inspectorOpen={Boolean(selectedWorker)}
        onOpenIncident={(incidentId) => {
          selectIncident(incidentId);
          setRoute('incident-command');
        }}
      />

      {selectedWorker && (
        <OfficeInspectorPanel
          key={`${selectedWorker.workerId}:${selectedWorker.stageRoom ?? 'red'}:${selectedWorker.assignedTargetId ?? ''}`}
          worker={selectedWorker}
          connectionState={connectionState}
          onClose={() => setSelectedWorkerId(null)}
          onFilterWarRoom={(roleTitle) => setWarRoomRoleFilter(roleTitle)}
        />
      )}
    </section>
  );
}
