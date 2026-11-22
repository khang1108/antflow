import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { createStudioOfficeDataSource } from './state/dataSource';
import { EventNormalizer } from './state/eventNormalizer';
import { findFirstAvailableWorkstation } from './simulation/floorPlan';
import { OfficeActivityDrawer } from './components/OfficeActivityDrawer';
import { OfficeInspectorPanel } from './components/OfficeInspectorPanel';
import { OfficeRosterPanel } from './components/OfficeRosterPanel';
import {
  OfficeViewport3D,
  type OfficeViewportHandle,
} from './components/OfficeViewport3D';
import {
  loadInitialPlacements,
  sanitizePlacements,
  saveOfficePlacements,
  type OfficePlacementMap,
} from './state/placements';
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
  const showToast = useWorkforceStore((s) => s.showToast);
  const workerLiveStatuses = useWorkforceStore((s) => s.security.workerLiveStatuses);
  const activeSecuritySessionId = useWorkforceStore((s) => s.security.activeSessionId);
  const securitySessionStatus = useWorkforceStore((s) => s.security.sessionStatus);

  const viewportRef = useRef<OfficeViewportHandle | null>(null);
  const [normalizer] = useState(() => new EventNormalizer());

  const [placements, setPlacements] = useState<OfficePlacementMap>(() =>
    loadInitialPlacements(useWorkforceStore.getState().workers),
  );

  const [dataSource] = useState(() => {
    const storeState = useWorkforceStore.getState();
    const initialPlacements = loadInitialPlacements(storeState.workers);
    return createStudioOfficeDataSource({
      initialStudioWorkers: storeState.workers,
      initialPlacements,
    });
  });

  const [workers, setWorkers] = useState<OfficeWorker[]>(() =>
    dataSource.getSnapshot(),
  );
  const [events, setEvents] = useState<OfficeActivityEntry[]>([]);
  const [selectedWorkerId, setSelectedWorkerId] = useState<string | null>(null);
  const [hoveredWorkerId, setHoveredWorkerId] = useState<string | null>(null);
  const [draggingWorkerId, setDraggingWorkerId] = useState<string | null>(null);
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

      setEvents((prevFeed) => [activityItem, ...prevFeed].slice(0, 40));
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

  // Keep studio workers and placements synced into 3D office
  const prevStudioSignatureRef = useRef<string>('');
  useEffect(() => {
    const sig = [
      organizationId,
      studioWorkers.map((w) => `${w.id}:${w.lifecycle}:${w.updatedAt}`).join('|'),
      Object.entries(placements)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${k}=${v}`)
        .join(','),
    ].join('::');

    if (prevStudioSignatureRef.current === '') {
      prevStudioSignatureRef.current = sig;
      return;
    }
    if (prevStudioSignatureRef.current !== sig) {
      prevStudioSignatureRef.current = sig;
      const validIds = new Set(studioWorkers.map((w) => w.id));
      const cleanPlacements = sanitizePlacements(placements, validIds);
      const next = dataSource.syncStudioState(studioWorkers, cleanPlacements);
      queueMicrotask(() => {
        setWorkers([...next]);
      });
    }
  }, [dataSource, organizationId, placements, studioWorkers]);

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
    if (Object.keys(workerLiveStatuses).length === 0) {
      return workers;
    }
    return workers.map((worker) => {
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
  }, [workerLiveStatuses, workers]);

  const selectedWorker = useMemo(
    () => displayWorkers.find((w) => w.workerId === selectedWorkerId) ?? null,
    [displayWorkers, selectedWorkerId],
  );

  const draggingWorkerName = useMemo(
    () => studioWorkers.find((w) => w.id === draggingWorkerId)?.name ?? null,
    [draggingWorkerId, studioWorkers],
  );

  const draggingWorkerPresetIndex = useMemo(() => {
    if (!draggingWorkerId) return 0;
    const idx = studioWorkers.findIndex((w) => w.id === draggingWorkerId);
    return idx >= 0 ? idx : 0;
  }, [draggingWorkerId, studioWorkers]);

  const occupiedDeskIds = useMemo(
    () => new Set(Object.values(placements)),
    [placements],
  );

  const currentDeskByWorkerId = useMemo(
    () => new Map(Object.entries(placements)),
    [placements],
  );

  const handleSelectAndFocusWorker = useCallback((workerId: string | null) => {
    setSelectedWorkerId(workerId);
    if (workerId) {
      viewportRef.current?.focusWorker(workerId);
    }
  }, []);

  const handlePlaceWorkerAtDesk = useCallback(
    (workerId: string, requestedDeskId?: string) => {
      const studioWorker = studioWorkers.find((w) => w.id === workerId);
      if (!studioWorker) return;

      const validIds = new Set(studioWorkers.map((w) => w.id));
      const currentClean = sanitizePlacements(placements, validIds);
      const existingHolder = Object.entries(currentClean).find(
        ([id, desk]) => desk === requestedDeskId && id !== workerId,
      );

      let chosenDeskId = requestedDeskId;
      if (!chosenDeskId || existingHolder) {
        const occupied = new Set(
          Object.entries(currentClean)
            .filter(([id]) => id !== workerId)
            .map(([, desk]) => desk),
        );
        const fallback = findFirstAvailableWorkstation(occupied);
        if (!fallback) {
          showToast('All 10 workstations are currently occupied.');
          return;
        }
        chosenDeskId = fallback.deskAnchorId;
      }

      const nextPlacements = sanitizePlacements(
        { ...currentClean, [workerId]: chosenDeskId },
        validIds,
      );
      saveOfficePlacements(nextPlacements);
      setPlacements(nextPlacements);
      setDraggingWorkerId(null);

      const synced = dataSource.syncStudioState(studioWorkers, nextPlacements);
      setWorkers([...synced]);
      setSelectedWorkerId(workerId);

      queueMicrotask(() => {
        viewportRef.current?.focusWorker(workerId);
      });
      showToast(`Placed ${studioWorker.name} at ${chosenDeskId}`);
    },
    [dataSource, placements, showToast, studioWorkers],
  );

  const handleRemoveWorkerFromOffice = useCallback(
    (workerId: string) => {
      const studioWorker = studioWorkers.find((w) => w.id === workerId);
      const validIds = new Set(studioWorkers.map((w) => w.id));
      const nextRaw = { ...placements };
      delete nextRaw[workerId];
      const nextPlacements = sanitizePlacements(nextRaw, validIds);

      saveOfficePlacements(nextPlacements);
      setPlacements(nextPlacements);
      if (selectedWorkerId === workerId) {
        setSelectedWorkerId(null);
      }

      const synced = dataSource.syncStudioState(studioWorkers, nextPlacements);
      setWorkers([...synced]);
      showToast(`Removed ${studioWorker?.name ?? workerId} from Office`);
    },
    [dataSource, placements, selectedWorkerId, showToast, studioWorkers],
  );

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
        draggingWorkerId={draggingWorkerId}
        draggingWorkerName={draggingWorkerName}
        draggingWorkerPresetIndex={draggingWorkerPresetIndex}
        occupiedDeskIds={occupiedDeskIds}
        currentDeskByWorkerId={currentDeskByWorkerId}
        onSelectWorker={setSelectedWorkerId}
        onHoverWorker={setHoveredWorkerId}
        onDropWorkerAtDesk={handlePlaceWorkerAtDesk}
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
        studioWorkers={studioWorkers}
        placedWorkers={displayWorkers}
        selectedWorkerId={selectedWorkerId}
        onSelectWorker={handleSelectAndFocusWorker}
        onPlaceWorker={(workerId) => handlePlaceWorkerAtDesk(workerId)}
        onRemoveWorkerFromOffice={handleRemoveWorkerFromOffice}
        onStartDragWorker={(workerId) => setDraggingWorkerId(workerId)}
        onEndDragWorker={() => setDraggingWorkerId(null)}
      />

      {selectedWorker && (
        <OfficeInspectorPanel
          key={selectedWorker.workerId}
          worker={selectedWorker}
          connectionState={connectionState}
          onClose={() => setSelectedWorkerId(null)}
          onRemoveFromOffice={handleRemoveWorkerFromOffice}
          onOpenWorkerProfile={(workerId) => selectStudioWorker(workerId)}
        />
      )}

      <OfficeActivityDrawer
        events={events}
        onSelectWorker={handleSelectAndFocusWorker}
      />
    </section>
  );
}
