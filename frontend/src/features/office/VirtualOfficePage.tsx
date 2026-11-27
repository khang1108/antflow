import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { fleetCoordinationApi } from '@/shared/api/fleetCoordinationApi';
import { fleetGraphApi, type CrossServiceLink } from '@/shared/api/fleetGraphApi';
import { CampusViewport3D } from './components/CampusViewport3D';
import {
  OFFICE_FOCUS_DEPT_EVENT,
  OFFICE_FOCUS_DEPT_STORAGE_KEY,
  TARGETS_UPDATED_EVENT,
  type OfficeFocusDeptDetail,
} from '@/features/repositories/repositories.utils';
import {
  getDepartmentDisplayLabel,
  type CampusDepartment,
} from './layout/campusGrid';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { createStudioOfficeDataSource } from './state/dataSource';
import {
  buildCampusDeploymentPlan,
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

export function VirtualOfficePage() {
  const organizationId = useWorkforceStore((s) => s.organization.id);
  const studioWorkers = useWorkforceStore((s) => s.workers);
  const selectStudioWorker = useWorkforceStore((s) => s.selectWorker);

  const selectIncident = useIncidentsStore((s) => s.selectIncident);
  const setRoute = useWorkforceStore((s) => s.setRoute);
  const {
    activityByRole,
    activitiesByTarget,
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
  const departmentsRef = useRef(departments);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    activeDepartmentIdRef.current = activeDepartmentId;
  }, [activeDepartmentId]);

  useEffect(() => {
    departmentsRef.current = departments;
  }, [departments]);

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
    const handleFocusDepartment = (event: Event) => {
      const deptId = (event as CustomEvent<OfficeFocusDeptDetail>).detail?.departmentId;
      if (!deptId) return;
      if (departmentsRef.current.some((d) => d.id === deptId)) {
        try {
          window.sessionStorage.removeItem(OFFICE_FOCUS_DEPT_STORAGE_KEY);
        } catch {
          // ignore storage errors
        }
        setActiveDepartmentId(deptId);
        setSelectedWorkerDeptId(deptId);
        return;
      }
      void loadFleetTopology(true);
    };
    window.addEventListener(TARGETS_UPDATED_EVENT, handleTargetsUpdated);
    window.addEventListener(OFFICE_FOCUS_DEPT_EVENT, handleFocusDepartment);
    return () => {
      window.removeEventListener(TARGETS_UPDATED_EVENT, handleTargetsUpdated);
      window.removeEventListener(OFFICE_FOCUS_DEPT_EVENT, handleFocusDepartment);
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

  const activeDept = useMemo(
    () => departments.find((d) => d.id === activeDepartmentId) ?? null,
    [departments, activeDepartmentId],
  );

  const fleetCommandDept = useMemo(
    () => departments.find((d) => d.kind === 'fleet_command') ?? null,
    [departments],
  );

  const repoDepartments = useMemo(
    () => departments.filter((d) => d.kind === 'repo_department'),
    [departments],
  );

  const deploymentPlan = useMemo(
    () => buildCampusDeploymentPlan(departments, displayWorkers, activitiesByTarget),
    [departments, displayWorkers, activitiesByTarget],
  );

  const visibleDepartmentWorkers = useMemo(
    () =>
      resolveVisibleDepartmentWorkers(
        displayWorkers,
        departments,
        activeDept ? activeDept.id : 'all',
        activitiesByTarget,
      ),
    [displayWorkers, departments, activeDept, activitiesByTarget],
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
        activitiesByTarget,
      }),
    [
      displayWorkers,
      visibleDepartmentWorkers,
      departments,
      activeDepartmentId,
      selectedWorkerId,
      selectedWorkerDeptId,
      activitiesByTarget,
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
  const totalTeamCount = displayWorkers.length > 0 ? displayWorkers.length : 8;
  const repoCount = repoDepartments.length;
  const totalPodCount = (fleetCommandDept ? 1 : 0) + repoCount;
  const hqSummary = fleetCommandDept
    ? deploymentPlan.podSummaryByDeptId.get(fleetCommandDept.id)
    : undefined;
  const hqSolidCount = hqSummary?.solidCount ?? totalTeamCount;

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
          activitiesByTarget={activitiesByTarget}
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
        <div className="af-island pointer-events-auto absolute top-3 right-3 z-20 flex max-w-[calc(100%-24px)] flex-wrap items-center gap-1 rounded-full border border-[rgba(63,63,70,0.55)] bg-[rgba(17,17,21,0.92)] p-1.5 md:max-w-[calc(100%-324px)]">
          <button
            type="button"
            onClick={() => handleSelectDepartment('all')}
            className={cn(
              'inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] transition-colors',
              activeDepartmentId === 'all'
                ? 'bg-zinc-100 font-semibold text-zinc-950 shadow-sm'
                : 'font-medium text-zinc-400 hover:bg-[#1c1c24] hover:text-zinc-100',
            )}
          >
            <span>Campus</span>
            <span
              className={cn(
                'font-mono text-[10px] tabular-nums',
                activeDepartmentId === 'all' ? 'text-zinc-700' : 'text-zinc-500',
              )}
            >
              ({totalPodCount} {totalPodCount === 1 ? 'Pod' : 'Pods'})
            </span>
          </button>

          {fleetCommandDept && (
            <button
              type="button"
              title={fleetCommandDept.name}
              onClick={() => handleSelectDepartment(fleetCommandDept.id)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-colors',
                activeDepartmentId === fleetCommandDept.id
                  ? 'border-emerald-400/45 bg-emerald-400/12 font-semibold text-zinc-50'
                  : 'border-transparent font-medium text-zinc-300 hover:border-[#2c2c35] hover:bg-[#1c1c24] hover:text-zinc-100',
              )}
            >
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  hqSummary?.conduitTone === 'rose'
                    ? 'bg-rose-400'
                    : fleetCommandDept.status === 'negotiating' ||
                        hqSummary?.conduitTone === 'amber'
                      ? 'bg-amber-400 animate-pulse'
                      : hqSummary?.hasActiveConduit || fleetCommandDept.status === 'active'
                        ? 'bg-emerald-400'
                        : 'bg-zinc-500',
                )}
              />
              <span>Security HQ</span>
              <span
                className={cn(
                  'rounded-full px-1.5 py-px font-mono text-[10px] font-medium tabular-nums',
                  activeDepartmentId === fleetCommandDept.id
                    ? 'bg-emerald-400/20 text-emerald-200'
                    : 'bg-[#1f1f27] text-zinc-400',
                )}
              >
                {hqSolidCount}/{totalTeamCount}
              </span>
            </button>
          )}

          {repoDepartments.map((dept) => {
            const isSelected = activeDepartmentId === dept.id;
            const displayLabel = getDepartmentDisplayLabel(dept);
            const summary = deploymentPlan.podSummaryByDeptId.get(dept.id);
            const solidCount = summary?.solidCount ?? 0;
            const holoCount = summary?.holoCount ?? 0;
            const activePodCount = solidCount + holoCount;
            const badgeText =
              activePodCount > 0
                ? `${solidCount}${holoCount > 0 ? `+${holoCount}H` : ''}`
                : '';
            const dotClass =
              summary?.conduitTone === 'rose'
                ? 'bg-rose-400'
                : dept.status === 'negotiating' || summary?.conduitTone === 'amber'
                  ? 'bg-amber-400 animate-pulse'
                  : dept.status === 'active' ||
                      summary?.hasActiveConduit ||
                      activePodCount > 0
                    ? 'bg-emerald-400'
                    : 'bg-zinc-600';

            return (
              <button
                key={dept.id}
                type="button"
                title={dept.name}
                onClick={() => handleSelectDepartment(dept.id)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-colors',
                  isSelected
                    ? 'border-emerald-400/45 bg-emerald-400/12 font-semibold text-zinc-50'
                    : 'border-transparent font-medium text-zinc-300 hover:border-[#2c2c35] hover:bg-[#1c1c24] hover:text-zinc-100',
                )}
              >
                <span className={cn('h-1.5 w-1.5 rounded-full', dotClass)} />
                <span>{displayLabel}</span>
                {activePodCount > 0 && (
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-px font-mono text-[10px] font-medium tabular-nums',
                      isSelected
                        ? 'bg-emerald-400/20 text-emerald-200'
                        : 'bg-[#1f1f27] text-zinc-300',
                    )}
                  >
                    {badgeText}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      <OfficeRosterPanel
        workers={visibleDepartmentWorkers}
        selectedWorkerId={selectedWorker?.workerId ?? null}
        onSelectWorker={handleSelectAndFocusWorker}
        activeDeptKind={activeDept ? activeDept.kind : 'all'}
        activeDeptName={
          activeDept
            ? activeDept.kind === 'fleet_command'
              ? 'Security HQ'
              : getDepartmentDisplayLabel(activeDept)
            : undefined
        }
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
          key={`${selectedWorker.workerId}:${selectedWorker.assignedDeptId ?? selectedWorker.department}:${selectedWorker.deploymentMode ?? 'hq'}`}
          worker={selectedWorker}
          connectionState={connectionState}
          onClose={() => {
            setSelectedWorkerId(null);
            setSelectedWorkerDeptId(null);
          }}
          onOpenWorkerProfile={() =>
            selectStudioWorker(selectedWorker.baseWorkerId ?? selectedWorker.workerId)
          }
          onFilterWarRoom={(roleTitle) => setWarRoomRoleFilter(roleTitle)}
        />
      )}
    </section>
  );
}
