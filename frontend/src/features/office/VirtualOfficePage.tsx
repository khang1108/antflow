import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { FlaskConical, History, Network, PanelsTopLeft } from 'lucide-react';
import {
  campaignWorkspaceReducer,
  INITIAL_CAMPAIGN_WORKSPACE,
  shouldShowCampaignTab,
} from '@/features/campaigns/model/campaignWorkspace';
import { createDemoCampaignSource } from '@/features/campaigns/data/campaignSource';
import { createDemoCampaignCommands } from '@/features/campaigns/data/demoCampaignCommands';
import { CampaignWorkerBadges } from '@/features/campaigns/components/CampaignWorkerBadges';
import { CampaignSourceSimulator } from '@/features/campaigns/components/CampaignSourceState';
import { Button } from '@/shared/ui/Button';
import { cn } from '@/shared/lib/cn';
import {
  OFFICE_FOCUS_DEPT_EVENT,
  OFFICE_FOCUS_DEPT_STORAGE_KEY,
  type OfficeFocusDeptDetail,
} from '@/features/repositories/repositories.utils';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { CampusViewport3D } from './components/CampusViewport3D';
import { OfficeInspectorPanel } from './components/OfficeInspectorPanel';
import { OfficeRosterPanel } from './components/OfficeRosterPanel';
import type { OfficeViewportHandle } from './components/OfficeViewport3D';
import { WarRoomChatPanel } from './components/WarRoomChatPanel';
import { STAGE_ROOM_META, STAGE_ROOM_ORDER } from './model/tokens';
import type {
  OfficeActivityEntry,
  OfficeWorker,
  StageRoomId,
} from './model/types';
import { createStudioOfficeDataSource } from './state/dataSource';
import {
  buildWorkflowStagePlan,
  resolveStageRoomForTarget,
} from './state/departmentRoster';
import { roleActivityKey } from './state/incidentActivity';
import { useIncidentActivity } from './state/useIncidentActivity';

const CampaignWorkspace = lazy(() =>
  import('@/features/campaigns/components/CampaignWorkspace').then((module) => ({
    default: module.CampaignWorkspace,
  })),
);
const CampaignHistory = lazy(() =>
  import('@/features/campaigns/components/CampaignWorkspace').then((module) => ({
    default: module.CampaignHistory,
  })),
);

export function VirtualOfficePage() {
  const [state, dispatch] = useReducer(
    campaignWorkspaceReducer,
    INITIAL_CAMPAIGN_WORKSPACE,
  );
  const [source] = useState(createDemoCampaignSource);
  const [commands] = useState(() => createDemoCampaignCommands(source.getSnapshot));
  const snapshot = useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot);
  const showCampaign = shouldShowCampaignTab(state, snapshot.campaigns);
  const previewCampaigns = () => {
    source.enable();
    const first = source.getSnapshot().campaigns[0];
    if (first) dispatch({ type: 'open-demo', campaignId: first.id });
  };
  const exitDemo = () => {
    source.reset();
    commands.reset();
    dispatch({ type: 'leave-demo' });
  };
  return (
    <div className="flex h-full min-h-0 flex-col bg-[#09090b]">
      <nav
        aria-label="Office perspectives"
        className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[#282830] px-3 py-2.5 sm:px-4"
      >
        <div className="af-pill-tabs inline-flex items-center gap-1">
          <Button
            variant={state.officeView === 'campus' ? 'primary' : 'ghost'}
            size="xs"
            aria-pressed={state.officeView === 'campus'}
            onClick={() => dispatch({ type: 'navigate', view: 'campus' })}
          >
            <PanelsTopLeft size={14} />
            3D Office
          </Button>
          {showCampaign && (
            <Button
              variant={state.officeView === 'campaign' ? 'primary' : 'ghost'}
              size="xs"
              aria-pressed={state.officeView === 'campaign'}
              onClick={() => dispatch({ type: 'navigate', view: 'campaign' })}
            >
              <Network size={14} />
              Live Campaign <span className="text-[10px]">Demo</span>
            </Button>
          )}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1">
          {!state.demoEnabled && (
            <Button
              size="xs"
              variant="ghost"
              onClick={previewCampaigns}
            >
              <FlaskConical size={13} />
              Preview campaigns
            </Button>
          )}
          <Button
            size="xs"
            variant={state.officeView === 'history' ? 'secondary' : 'ghost'}
            aria-pressed={state.officeView === 'history'}
            onClick={() => dispatch({ type: 'navigate', view: 'history' })}
          >
            <History size={14} />
            Campaign History
          </Button>
        </div>
      </nav>
      {state.demoEnabled && state.officeView !== 'campus' && (
        <CampaignSourceSimulator snapshot={snapshot} controls={source} campaignId={state.campaignId} onExit={exitDemo} />
      )}
      <div
        className={cn(
          'min-h-0 flex-1',
          state.officeView === 'campus' ? 'overflow-hidden' : 'overflow-y-auto',
        )}
      >
        {state.officeView === 'campus' ? (
          <div className="relative h-full min-h-0">
            <OfficeCampus />
            {state.demoEnabled && <CampaignWorkerBadges source={snapshot} onFocus={(campaignId, sessionId) => {
              dispatch({ type: 'select-campaign', campaignId });
              dispatch({ type: 'select-view', view: 'swarm' });
              dispatch({ type: 'back-to-live' });
              dispatch({ type: 'focus-session', sessionId });
            }} />}
          </div>
        ) : (
          <Suspense
            fallback={
              <div className="p-6 text-sm text-zinc-400" role="status">
                Loading campaign workspace…
              </div>
            }
          >
            {state.officeView === 'history' ? (
              <CampaignHistory state={state} dispatch={dispatch} source={snapshot} onPreview={state.demoEnabled ? undefined : previewCampaigns} commandPort={commands} demoCommands={commands} />
            ) : (
              <CampaignWorkspace state={state} dispatch={dispatch} source={snapshot} commandPort={commands} demoCommands={commands} />
            )}
          </Suspense>
        )}
      </div>
    </div>
  );
}

function OfficeCampus() {
  const organizationId = useWorkforceStore((s) => s.organization.id);
  const studioWorkers = useWorkforceStore((s) => s.workers);
  const selectStudioWorker = useWorkforceStore((s) => s.selectWorker);

  const selectIncident = useIncidentsStore((s) => s.selectIncident);
  const setRoute = useWorkforceStore((s) => s.setRoute);
  const {
    activityByRole,
    recentEventsByRole,
    warRoomMessages,
    trackedIncidents,
    connectionState,
  } = useIncidentActivity(true);

  const viewportRef = useRef<OfficeViewportHandle | null>(null);
  const [warRoomRoleFilter, setWarRoomRoleFilter] = useState<string | null>(null);

  const [dataSource] = useState(() => {
    const storeState = useWorkforceStore.getState();
    return createStudioOfficeDataSource({
      initialStudioWorkers: storeState.workers,
    });
  });

  const [workers, setWorkers] = useState<OfficeWorker[]>(() =>
    dataSource.getSnapshot(),
  );
  const [selectedWorkerId, setSelectedWorkerId] = useState<string | null>(null);
  const [hoveredWorkerId, setHoveredWorkerId] = useState<string | null>(null);
  const [activeRoomId, setActiveRoomId] = useState<'all' | StageRoomId>('all');

  const [reducedMotion] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );

  const prevStudioSignatureRef = useRef<string>(
    [
      organizationId,
      studioWorkers.map((w) => `${w.id}:${w.lifecycle}:${w.updatedAt}`).join('|'),
    ].join('::'),
  );
  useEffect(() => {
    const sig = [
      organizationId,
      studioWorkers.map((w) => `${w.id}:${w.lifecycle}:${w.updatedAt}`).join('|'),
    ].join('::');

    if (prevStudioSignatureRef.current !== sig) {
      prevStudioSignatureRef.current = sig;
      const next = dataSource.syncStudioState(studioWorkers);
      queueMicrotask(() => {
        setWorkers([...next]);
      });
    }
  }, [dataSource, organizationId, studioWorkers]);

  const displayWorkers = useMemo(() => {
    return workers.map((worker) => {
      const key = roleActivityKey(worker.role);
      const activity = activityByRole[key];
      const timeline = recentEventsByRole[key];
      if (!activity && (!timeline || timeline.length === 0)) return worker;

      const seenIds = new Set<string>();
      const mergedEvents: OfficeActivityEntry[] = [];
      for (const item of [...(timeline ?? []), ...worker.recentEvents]) {
        if (seenIds.has(item.id)) continue;
        seenIds.add(item.id);
        mergedEvents.push(item);
        if (mergedEvents.length >= 12) break;
      }

      return {
        ...worker,
        ...(activity
          ? {
              status: activity.status,
              activityLabel: activity.label,
              stageRoom: activity.stageRoom,
              preferredAnchorId: activity.preferredAnchorId,
              assignedTargetId: activity.targetId ?? worker.assignedTargetId,
              activeTaskId: activity.incidentId ?? worker.activeTaskId,
              activeTaskTitle: activity.incidentTitle ?? worker.activeTaskTitle,
              errorMessage:
                activity.status === 'error'
                  ? (activity.message ?? worker.errorMessage)
                  : worker.errorMessage,
            }
          : {}),
        recentEvents: mergedEvents,
      };
    });
  }, [activityByRole, recentEventsByRole, workers]);

  const stagePlan = useMemo(
    () => buildWorkflowStagePlan(displayWorkers),
    [displayWorkers],
  );

  // Sync deep-link focus requests from RepositoriesPage (`dept:<targetId>`) to the active stage room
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

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const inEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (event.key === 'Escape') {
        setSelectedWorkerId(null);
        return;
      }
      if (!inEditable && (event.key === 'r' || event.key === 'R')) {
        viewportRef.current?.resetOverview();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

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

  const totalTeamCount = stagePlan.workers.length > 0 ? stagePlan.workers.length : 8;
  const activeRoomMeta = activeRoomId === 'all' ? null : STAGE_ROOM_META[activeRoomId];

  return (
    <section
      aria-label="3D Virtual Office Workspace"
      className="relative h-full w-full overflow-hidden bg-[#09090b] select-none"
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

      {/* Top-right 9-Stage Workflow Campus Camera Switcher */}
      <div className="af-island pointer-events-auto absolute top-3 right-3 z-20 flex max-w-[calc(100%-24px)] flex-wrap items-center gap-1 rounded-full border border-[rgba(63,63,70,0.55)] bg-[rgba(17,17,21,0.92)] p-1.5 md:max-w-[calc(100%-324px)]">
        <button
          type="button"
          onClick={() => setActiveRoomId('all')}
          className={cn(
            'inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] transition-colors',
            activeRoomId === 'all'
              ? 'bg-zinc-100 font-semibold text-zinc-950 shadow-sm'
              : 'font-medium text-zinc-400 hover:bg-[#1c1c24] hover:text-zinc-100',
          )}
        >
          <span>Campus</span>
          <span
            className={cn(
              'font-mono text-[10px] tabular-nums',
              activeRoomId === 'all' ? 'text-zinc-700' : 'text-zinc-500',
            )}
          >
            ({totalTeamCount})
          </span>
        </button>

        {STAGE_ROOM_ORDER.map((roomId) => {
          const meta = STAGE_ROOM_META[roomId];
          const summary = stagePlan.summaryByRoomId.get(roomId);
          const count = summary?.workerCount ?? 0;
          const isActive = summary?.active ?? false;
          const isSelected = activeRoomId === roomId;
          const dotClass =
            summary?.tone === 'rose'
              ? 'bg-rose-400'
              : summary?.tone === 'amber'
                ? 'bg-amber-400 animate-pulse'
                : summary?.tone === 'sky'
                  ? 'bg-sky-400'
                  : isActive
                    ? 'bg-emerald-400'
                    : roomId === 'lounge' && count > 0
                      ? 'bg-amber-300/75'
                      : 'bg-zinc-600';

          return (
            <button
              key={roomId}
              type="button"
              title={`${meta.label} — ${meta.subtitle}`}
              onClick={() => setActiveRoomId(roomId)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-colors',
                isSelected
                  ? 'border-emerald-400/45 bg-emerald-400/12 font-semibold text-zinc-50'
                  : 'border-transparent font-medium text-zinc-300 hover:border-[#2c2c35] hover:bg-[#1c1c24] hover:text-zinc-100',
              )}
            >
              <span className={cn('h-1.5 w-1.5 rounded-full', dotClass)} />
              <span>{meta.shortLabel}</span>
              {count > 0 && (
                <span
                  className={cn(
                    'rounded-full px-1.5 py-px font-mono text-[10px] font-medium tabular-nums',
                    isSelected
                      ? 'bg-emerald-400/20 text-emerald-200'
                      : 'bg-[#1f1f27] text-zinc-300',
                  )}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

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
          key={`${selectedWorker.workerId}:${selectedWorker.stageRoom ?? 'lounge'}:${selectedWorker.assignedTargetId ?? ''}`}
          worker={selectedWorker}
          connectionState={connectionState}
          onClose={() => setSelectedWorkerId(null)}
          onOpenWorkerProfile={() =>
            selectStudioWorker(selectedWorker.baseWorkerId ?? selectedWorker.workerId)
          }
          onFilterWarRoom={(roleTitle) => setWarRoomRoleFilter(roleTitle)}
        />
      )}
    </section>
  );
}
