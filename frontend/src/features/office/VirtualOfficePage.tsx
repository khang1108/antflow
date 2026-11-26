import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fleetCoordinationApi } from '@/shared/api/fleetCoordinationApi';
import { fleetGraphApi, type CrossServiceLink } from '@/shared/api/fleetGraphApi';
import { CampusViewport3D } from './components/CampusViewport3D';
import {
  getDepartmentDisplayLabel,
  type CampusDepartment,
} from './layout/campusGrid';
import { useSecuritySessionEvents } from '@/shared/api/securityApi';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { createStudioOfficeDataSource } from './state/dataSource';
import {
  resolveSelectedDepartmentWorker,
  resolveVisibleDepartmentWorkers,
} from './state/departmentRoster';
import { EventNormalizer } from './state/eventNormalizer';
import { roleActivityKey } from './state/incidentActivity';
import { useIncidentActivity } from './state/useIncidentActivity';
import { OfficeInspectorPanel } from './components/OfficeInspectorPanel';
import { OfficeRosterPanel } from './components/OfficeRosterPanel';
import { WarRoomChatPanel } from './components/WarRoomChatPanel';
import {
  OfficeViewport3D,
  type OfficeViewportHandle,
} from './components/OfficeViewport3D';
import type {
  OfficeActivityEntry,
  OfficeWorker,
  OfficeWorkerEvent,
} from './model/types';

const OFFICE_FOCUS_DEPT_STORAGE_KEY = 'antflow:office-focus-dept';

export function VirtualOfficePage() {
  const organizationId = useWorkforceStore((s) => s.organization.id);
  const studioWorkers = useWorkforceStore((s) => s.workers);
  const selectStudioWorker = useWorkforceStore((s) => s.selectWorker);
  const workerLiveStatuses = useWorkforceStore((s) => s.security.workerLiveStatuses);
  const activeSecuritySessionId = useWorkforceStore((s) => s.security.activeSessionId);
  const securitySessionStatus = useWorkforceStore((s) => s.security.sessionStatus);
  const lastEventCursor = useWorkforceStore((s) => s.security.lastEventCursor);
  const ingestSecurityEvent = useWorkforceStore((s) => s.ingestSecurityEvent);
  const setSecuritySseStatus = useWorkforceStore((s) => s.setSecuritySseStatus);

  // Keep Code Audit SSE streaming while viewing 3D Office.
  useSecuritySessionEvents(activeSecuritySessionId, {
    initialCursor: lastEventCursor,
    onEvent: ingestSecurityEvent,
    onStatusChange: setSecuritySseStatus,
  });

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
  const [normalizer] = useState(() => new EventNormalizer());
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
  const [selectedWorkerDeptId, setSelectedWorkerDeptId] = useState<string | null>(null);
  const [hoveredWorkerId, setHoveredWorkerId] = useState<string | null>(null);
  const [departments, setDepartments] = useState<CampusDepartment[]>([]);
  const [crossServiceLinks, setCrossServiceLinks] = useState<CrossServiceLink[]>([]);
  const [activeDepartmentId, setActiveDepartmentId] = useState<string>('all');

  const isMountedRef = useRef(true);
  const topologyRequestIdRef = useRef(0);
  const activeDepartmentIdRef = useRef(activeDepartmentId);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    activeDepartmentIdRef.current = activeDepartmentId;
  }, [activeDepartmentId]);

  const loadFleetTopology = useCallback((refreshGraph = false) => {
    const reqId = ++topologyRequestIdRef.current;
    return Promise.all([
      fleetCoordinationApi.listDepartments(),
      fleetGraphApi.getFleetGraph(refreshGraph),
    ])
      .then(([deptRes, graphRes]) => {
        if (!isMountedRef.current || reqId !== topologyRequestIdRef.current) {
          return;
        }

        const nextDepts = deptRes.departments as CampusDepartment[];
        setDepartments(nextDepts);
        setCrossServiceLinks(graphRes.fleet.crossServiceLinks);

        const focusDeptId =
          typeof window !== 'undefined'
            ? window.sessionStorage.getItem(OFFICE_FOCUS_DEPT_STORAGE_KEY)
            : null;

        if (focusDeptId && nextDepts.some((d) => d.id === focusDeptId)) {
          window.sessionStorage.removeItem(OFFICE_FOCUS_DEPT_STORAGE_KEY);
          setActiveDepartmentId(focusDeptId);
          setSelectedWorkerDeptId(focusDeptId);
          return;
        }

        if (
          activeDepartmentIdRef.current !== 'all' &&
          !nextDepts.some((d) => d.id === activeDepartmentIdRef.current)
        ) {
          setActiveDepartmentId('all');
          setSelectedWorkerDeptId(null);
        } else {
          setSelectedWorkerDeptId((prev) =>
            prev && !nextDepts.some((d) => d.id === prev) ? null : prev,
          );
        }
      })
      .catch(() => {
        // Offline / unauthenticated fallback
      });
  }, []);

  useEffect(() => {
    void loadFleetTopology(false);
  }, [loadFleetTopology]);

  useEffect(() => {
    const handleTargetsUpdated = () => {
      void loadFleetTopology(true);
    };
    window.addEventListener('antflow:targets-updated', handleTargetsUpdated);
    return () => {
      window.removeEventListener('antflow:targets-updated', handleTargetsUpdated);
    };
  }, [loadFleetTopology]);
  const [reducedMotion] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );

  const applyNormalizedEvent = useCallback(
    (ev: OfficeWorkerEvent) => {
      const check = normalizer.normalize(ev);
      if (!check.accepted) return;

      const snapshotTarget = dataSource
        .getSnapshot()
        .find((w) => w.workerId === ev.workerId);
      const workerName = snapshotTarget?.displayName ?? ev.workerId;
      const summary =
        ev.activity || ev.message || `Status changed to ${ev.status}`;
      const activityItem: OfficeActivityEntry = {
        id: ev.eventId,
        timestamp: ev.timestamp,
        workerId: ev.workerId,
        workerName,
        status: ev.status,
        summary,
        source: ev.source,
      };

      setWorkers((prev) =>
        prev.map((w) =>
          w.workerId !== ev.workerId
            ? w
            : {
                ...w,
                status: ev.status,
                activeTaskId: ev.taskId ?? w.activeTaskId,
                activeTaskTitle: ev.taskTitle ?? w.activeTaskTitle,
                activeSessionId: ev.sessionId ?? w.activeSessionId,
                activityLabel: summary,
                errorMessage:
                  ev.status === 'error'
                    ? (ev.message ?? 'Runtime error reported')
                    : undefined,
                lastUpdatedAt: ev.timestamp,
                recentEvents: [activityItem, ...w.recentEvents].slice(0, 12),
              },
        ),
      );
    },
    [dataSource, normalizer],
  );

  useEffect(() => {
    const unsubscribe = dataSource.subscribe(applyNormalizedEvent);
    return unsubscribe;
  }, [applyNormalizedEvent, dataSource]);

  const prevStudioSignatureRef = useRef<string>('');
  useEffect(() => {
    const sig = [
      organizationId,
      studioWorkers.map((w) => `${w.id}:${w.lifecycle}:${w.updatedAt}`).join('|'),
    ].join('::');

    if (prevStudioSignatureRef.current === '') {
      prevStudioSignatureRef.current = sig;
      return;
    }
    if (prevStudioSignatureRef.current !== sig) {
      prevStudioSignatureRef.current = sig;
      const next = dataSource.syncStudioState(studioWorkers);
      queueMicrotask(() => {
        setWorkers([...next]);
      });
    }
  }, [dataSource, organizationId, studioWorkers]);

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
        setSelectedWorkerDeptId(null);
        return;
      }
      if (!inEditable && (event.key === 'r' || event.key === 'R')) {
        viewportRef.current?.resetOverview();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const displayWorkers = useMemo(() => {
    const withAudit =
      Object.keys(workerLiveStatuses).length === 0
        ? workers
        : workers.map((worker) => {
            const live = workerLiveStatuses[worker.workerId];
            if (!live) return worker;
            const normalized = live.toLowerCase();
            const nextStatus: OfficeWorker['status'] =
              normalized.includes('run') || normalized.includes('work')
                ? 'working'
                : normalized.includes('wait') || normalized.includes('approv')
                  ? 'waiting'
                  : normalized.includes('fail') || normalized.includes('err')
                    ? 'error'
                    : 'idle';
            return {
              ...worker,
              status: nextStatus,
              activityLabel: `AntFlow Audit: ${live}`,
            };
          });

    return withAudit.map((worker) => {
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
  }, [activityByRole, recentEventsByRole, workerLiveStatuses, workers]);

  const activeDept = useMemo(
    () => departments.find((d) => d.id === activeDepartmentId) ?? null,
    [departments, activeDepartmentId],
  );

  const visibleDepartmentWorkers = useMemo(
    () =>
      resolveVisibleDepartmentWorkers(
        displayWorkers,
        departments,
        activeDept ? activeDept.id : 'all',
      ),
    [displayWorkers, departments, activeDept],
  );

  const selectedWorker = useMemo(
    () =>
      resolveSelectedDepartmentWorker({
        displayWorkers,
        visibleDepartmentWorkers,
        departments,
        activeDepartmentId,
        selectedWorkerId,
        selectedWorkerDeptId,
      }),
    [
      displayWorkers,
      visibleDepartmentWorkers,
      departments,
      activeDepartmentId,
      selectedWorkerId,
      selectedWorkerDeptId,
    ],
  );

  const handleSelectDepartment = useCallback((deptId: string) => {
    setActiveDepartmentId(deptId);
    if (deptId !== 'all') {
      setSelectedWorkerDeptId(deptId);
    }
  }, []);

  const handleSelectCampusWorker = useCallback(
    (workerId: string | null, deptId?: string | null) => {
      setSelectedWorkerId(workerId);
      setSelectedWorkerDeptId(workerId ? (deptId ?? null) : null);
    },
    [],
  );

  const handleSelectAndFocusWorker = useCallback(
    (workerId: string | null) => {
      setSelectedWorkerId(workerId);
      setSelectedWorkerDeptId(
        workerId && activeDepartmentId !== 'all' ? activeDepartmentId : null,
      );
      if (workerId) {
        viewportRef.current?.focusWorker(workerId);
      }
    },
    [activeDepartmentId],
  );

  const hasCampus = departments.length > 0;

  return (
    <section
      aria-label="3D Virtual Office Workspace"
      className="relative h-full w-full overflow-hidden bg-[#09090b] select-none"
    >
      {hasCampus ? (
        <CampusViewport3D
          ref={viewportRef}
          departments={departments}
          links={crossServiceLinks}
          workers={displayWorkers}
          activeDepartmentId={activeDepartmentId}
          selectedWorkerId={selectedWorkerId}
          hoveredWorkerId={hoveredWorkerId}
          reducedMotion={reducedMotion}
          onSelectDepartment={handleSelectDepartment}
          onSelectWorker={handleSelectCampusWorker}
          onHoverWorker={setHoveredWorkerId}
        />
      ) : (
        <OfficeViewport3D
          ref={viewportRef}
          workers={visibleDepartmentWorkers}
          selectedWorkerId={selectedWorkerId}
          hoveredWorkerId={hoveredWorkerId}
          reducedMotion={reducedMotion}
          onSelectWorker={setSelectedWorkerId}
          onHoverWorker={setHoveredWorkerId}
        />
      )}

      {departments.length > 0 && (
        <div className="pointer-events-auto absolute right-3 top-3 z-20 flex max-w-[calc(100%-24px)] flex-wrap items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111114]/92 p-1.5 shadow-lg backdrop-blur md:max-w-[calc(100%-324px)]">
          <button
            type="button"
            onClick={() => handleSelectDepartment('all')}
            className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
              activeDepartmentId === 'all'
                ? 'bg-zinc-100 text-zinc-950'
                : 'text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100'
            }`}
          >
            All Departments ({departments.length})
          </button>
          {departments.map((dept) => {
            const isSelected = activeDepartmentId === dept.id;
            const displayLabel = getDepartmentDisplayLabel(dept);
            const dotClass =
              dept.status === 'negotiating'
                ? 'bg-[#fb923c] animate-pulse'
                : dept.status === 'active'
                  ? 'bg-emerald-400'
                  : 'bg-zinc-600';
            return (
              <button
                key={dept.id}
                type="button"
                title={dept.name}
                onClick={() => handleSelectDepartment(dept.id)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-[11px] transition-colors ${
                  isSelected
                    ? 'border border-[#fb923c]/50 bg-[#1c1410] text-zinc-100'
                    : 'text-zinc-300 hover:bg-zinc-800/70 hover:text-white'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
                <span>{displayLabel}</span>
                <span className="text-[10px] text-zinc-500">({dept.workers.length})</span>
              </button>
            );
          })}
        </div>
      )}

      {activeSecuritySessionId && (
        <div
          className={`pointer-events-auto absolute right-3 z-20 flex items-center gap-2 ${
            hasCampus ? 'top-16' : 'top-3'
          }`}
        >
          <span className="rounded-md border border-zinc-800 bg-[#111114]/92 px-2.5 py-1.5 font-mono text-[0.75rem] font-medium text-zinc-200 shadow-lg backdrop-blur">
            Audit {activeSecuritySessionId.slice(0, 12)} · {securitySessionStatus ?? 'running'}
          </span>
        </div>
      )}

      <OfficeRosterPanel
        workers={visibleDepartmentWorkers}
        selectedWorkerId={selectedWorker?.workerId ?? null}
        onSelectWorker={handleSelectAndFocusWorker}
      />

      <WarRoomChatPanel
        messages={warRoomMessages}
        trackedIncidents={trackedIncidents}
        roleFilter={warRoomRoleFilter}
        onClearRoleFilter={() => setWarRoomRoleFilter(null)}
        onSelectRoleFilter={(roleTitle) => setWarRoomRoleFilter(roleTitle)}
        workers={displayWorkers}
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
          key={`${selectedWorker.workerId}:${selectedWorker.department}`}
          worker={selectedWorker}
          connectionState={connectionState}
          onClose={() => {
            setSelectedWorkerId(null);
            setSelectedWorkerDeptId(null);
          }}
          onOpenWorkerProfile={(workerId) => selectStudioWorker(workerId)}
          onFilterWarRoom={(roleTitle) => setWarRoomRoleFilter(roleTitle)}
        />
      )}
    </section>
  );
}
