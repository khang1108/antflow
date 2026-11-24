import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  ConnectionState,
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

  const incidentActivity = useIncidentActivity(true);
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
  const [reducedMotion] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );
  const connectionState: ConnectionState = 'live';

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

  // Subscribe to studio/runtime events cleanly
  useEffect(() => {
    const unsubscribe = dataSource.subscribe(applyNormalizedEvent);
    return unsubscribe;
  }, [applyNormalizedEvent, dataSource]);

  // Keep the response team roster synced into the 3D office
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

  // Keyboard shortcuts (Escape deselects, R resets overview camera)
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
      Object.keys(workerLiveStatuses).length === 0 ? workers : applyAuditStatuses(workers);
    if (Object.keys(incidentActivity).length === 0) return withAudit;
    return withAudit.map((worker) => {
      const activity = incidentActivity[roleActivityKey(worker.role)];
      if (!activity) return worker;
      return {
        ...worker,
        status: activity.status,
        activityLabel: activity.label,
        errorMessage: activity.status === 'error' ? activity.message : worker.errorMessage,
      };
    });

    function applyAuditStatuses(list: OfficeWorker[]): OfficeWorker[] {
    return list.map((worker) => {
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
    }
  }, [incidentActivity, workerLiveStatuses, workers]);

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
      className="relative h-full w-full overflow-hidden bg-[#0a101e] select-none"
    >
      {/* Low-res Retro 16-bit Pixel Art 3D Viewport (Crisp 2x) */}
      <OfficeViewport3D
        ref={viewportRef}
        workers={displayWorkers}
        selectedWorkerId={selectedWorkerId}
        hoveredWorkerId={hoveredWorkerId}
        reducedMotion={reducedMotion}
        onSelectWorker={setSelectedWorkerId}
        onHoverWorker={setHoveredWorkerId}
      />

      {/* Top-right live audit status */}
      {activeSecuritySessionId && (
        <div className="pointer-events-auto absolute right-3 top-3 z-20 flex items-center gap-2">
          <span className="rounded-lg border border-[#325185] bg-[#10203b]/95 px-2.5 py-1.5 font-mono text-[11px] font-medium text-[#9cc2ff] shadow-lg backdrop-blur">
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
