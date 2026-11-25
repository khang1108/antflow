import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSecuritySessionEvents } from '@/shared/api/securityApi';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { createStudioOfficeDataSource } from './state/dataSource';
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
  const [hoveredWorkerId, setHoveredWorkerId] = useState<string | null>(null);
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

  return (
    <section
      aria-label="3D Virtual Office Workspace"
      className="relative h-full w-full overflow-hidden bg-[#09090b] select-none"
    >
      <OfficeViewport3D
        ref={viewportRef}
        workers={displayWorkers}
        selectedWorkerId={selectedWorkerId}
        hoveredWorkerId={hoveredWorkerId}
        reducedMotion={reducedMotion}
        onSelectWorker={setSelectedWorkerId}
        onHoverWorker={setHoveredWorkerId}
      />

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
          key={selectedWorker.workerId}
          worker={selectedWorker}
          connectionState={connectionState}
          onClose={() => setSelectedWorkerId(null)}
          onOpenWorkerProfile={(workerId) => selectStudioWorker(workerId)}
          onFilterWarRoom={(roleTitle) => setWarRoomRoleFilter(roleTitle)}
        />
      )}
    </section>
  );
}
