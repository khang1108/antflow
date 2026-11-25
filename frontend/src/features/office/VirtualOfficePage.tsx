import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fleetCoordinationApi, type FleetDepartment } from '@/shared/api/fleetCoordinationApi';
import { useSecuritySessionEvents } from '@/shared/api/securityApi';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { createStudioOfficeDataSource } from './state/dataSource';
import { EventNormalizer } from './state/eventNormalizer';
import { roleActivityKey } from './state/incidentActivity';
import { useIncidentActivity } from './state/useIncidentActivity';
import { OfficeInspectorPanel } from './components/OfficeInspectorPanel';
import { OfficeRosterPanel } from './components/OfficeRosterPanel';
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

  const { activityByRole, recentEventsByRole, connectionState } = useIncidentActivity(true);
  const viewportRef = useRef<OfficeViewportHandle | null>(null);
  const [normalizer] = useState(() => new EventNormalizer());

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
  const [departments, setDepartments] = useState<FleetDepartment[]>([]);
  const [activeDepartmentId, setActiveDepartmentId] = useState<string>('all');

  useEffect(() => {
    let active = true;
    void fleetCoordinationApi
      .listDepartments()
      .then((res) => {
        if (active) setDepartments(res.departments);
      })
      .catch(() => {
        // Offline / unauthenticated fallback
      });
    return () => {
      active = false;
    };
  }, []);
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

  const selectedWorker = useMemo(
    () => displayWorkers.find((w) => w.workerId === selectedWorkerId) ?? null,
    [displayWorkers, selectedWorkerId],
  );

  const handleSelectAndFocusWorker = useCallback((workerId: string | null) => {
    setSelectedWorkerId(workerId);
    if (workerId) {
      viewportRef.current?.focusWorker(workerId);
    }
  }, []);

  const showCampusOverview = activeDepartmentId === 'all' && departments.length > 0;
  const fleetCommandDept = departments.find((d) => d.kind === 'fleet_command') ?? null;
  const repoDepts = departments.filter((d) => d.kind === 'repo_department');

  return (
    <section
      aria-label="3D Virtual Office Workspace"
      className="relative h-full w-full overflow-hidden bg-[#09090b] select-none"
    >
      {showCampusOverview ? (
        <div className="h-full w-full overflow-y-auto px-6 pb-10 pt-20">
          <div className="mx-auto max-w-5xl space-y-6">
            {/* Top-level Fleet Command */}
            {fleetCommandDept && (
              <div className="rounded-xl border border-[#fb923c]/30 bg-[#111114] p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="font-mono text-[11px] uppercase tracking-wider text-[#fb923c]">
                      Top-Level Coordinator
                    </span>
                    <h2 className="mt-1 text-lg font-semibold text-zinc-100">
                      {fleetCommandDept.name}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveDepartmentId(fleetCommandDept.id)}
                    className="rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 font-mono text-xs text-zinc-200 transition-colors hover:border-[#fb923c]/50 hover:text-white"
                  >
                    Enter 3D Room →
                  </button>
                </div>
              </div>
            )}

            {/* Repo Departments Grid */}
            <div className="grid gap-4 md:grid-cols-2">
              {repoDepts.map((dept) => {
                const dotClass =
                  dept.status === 'negotiating'
                    ? 'bg-[#fb923c] animate-pulse'
                    : dept.status === 'active'
                      ? 'bg-emerald-400'
                      : 'bg-zinc-500';
                return (
                  <button
                    key={dept.id}
                    type="button"
                    onClick={() => setActiveDepartmentId(dept.id)}
                    className="group flex flex-col justify-between rounded-xl border border-zinc-800 bg-[#111114] p-5 text-left transition-all hover:-translate-y-0.5 hover:border-[#fb923c]/50"
                  >
                    <div className="flex w-full items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-500">
                          Repo Department · {dept.workers.length} Workers
                        </span>
                        <h3 className="mt-1 font-mono text-base font-semibold text-zinc-100">
                          {dept.name}
                        </h3>
                      </div>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-[#09090b] px-2.5 py-0.5 font-mono text-[11px] text-zinc-300">
                        <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
                        {dept.status}
                      </span>
                    </div>

                    <div className="mt-4 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                      {dept.workers.map((w) => (
                        <div
                          key={w.role}
                          className="truncate rounded border border-zinc-800/80 bg-[#09090b] px-2 py-1 font-mono text-[10px] text-zinc-400"
                          title={w.role}
                        >
                          {w.role}
                        </div>
                      ))}
                    </div>

                    <div className="mt-4 flex w-full items-center justify-between border-t border-zinc-800/70 pt-3 font-mono text-[11px] text-zinc-500 group-hover:text-[#fb923c]">
                      <span>Click to inspect 3D Office</span>
                      <span>→</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <OfficeViewport3D
          ref={viewportRef}
          workers={displayWorkers}
          selectedWorkerId={selectedWorkerId}
          hoveredWorkerId={hoveredWorkerId}
          reducedMotion={reducedMotion}
          onSelectWorker={setSelectedWorkerId}
          onHoverWorker={setHoveredWorkerId}
        />
      )}

      {departments.length > 0 && (
        <div className="pointer-events-auto absolute left-1/2 top-3 z-20 flex max-w-[calc(100%-24px)] -translate-x-1/2 flex-wrap items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111114]/92 p-1.5 shadow-lg backdrop-blur">
          <button
            type="button"
            onClick={() => setActiveDepartmentId('all')}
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
                onClick={() => setActiveDepartmentId(dept.id)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-[11px] transition-colors ${
                  isSelected
                    ? 'border border-[#fb923c]/50 bg-[#1c1410] text-zinc-100'
                    : 'text-zinc-300 hover:bg-zinc-800/70 hover:text-white'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
                <span>{dept.name}</span>
                <span className="text-[10px] text-zinc-500">({dept.workers.length})</span>
              </button>
            );
          })}
        </div>
      )}

      {activeSecuritySessionId && (
        <div className="pointer-events-auto absolute top-3 right-3 z-20 flex items-center gap-2">
          <span className="rounded-md border border-zinc-800 bg-[#111114]/92 px-2.5 py-1.5 font-mono text-[0.75rem] font-medium text-zinc-200 shadow-lg backdrop-blur">
            Audit {activeSecuritySessionId.slice(0, 12)} · {securitySessionStatus ?? 'running'}
          </span>
        </div>
      )}

      <OfficeRosterPanel
        workers={displayWorkers}
        selectedWorkerId={selectedWorkerId}
        onSelectWorker={handleSelectAndFocusWorker}
      />

      {selectedWorker && (
        <OfficeInspectorPanel
          key={selectedWorker.workerId}
          worker={selectedWorker}
          connectionState={connectionState}
          onClose={() => setSelectedWorkerId(null)}
          onOpenWorkerProfile={(workerId) => selectStudioWorker(workerId)}
        />
      )}
    </section>
  );
}
