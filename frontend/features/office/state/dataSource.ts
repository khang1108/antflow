import type { DigitalWorker, WorkerLifecycle } from '@domain/index';
import { WORKSTATION_PAIRS } from '../simulation/floorPlan';
import type { OfficePlacementMap } from './placements';
import { CHARACTER_VISUAL_PRESETS } from '../model/tokens';
import type { OfficeWorker, OfficeWorkerEvent, WorkerStatus } from '../model/types';

function mapLifecycleToStatus(lifecycle: WorkerLifecycle): WorkerStatus {
  switch (lifecycle) {
    case 'active':
      return 'idle';
    case 'qualifying':
      return 'waiting';
    case 'suspended':
    case 'retired':
      return 'offline';
    case 'draft':
    default:
      return 'unknown';
  }
}

function deriveWorkerStatus(worker: DigitalWorker): {
  status: WorkerStatus;
  activityLabel: string;
} {
  switch (worker.lifecycle) {
    case 'suspended':
    case 'retired':
      return { status: 'offline', activityLabel: `Lifecycle: ${worker.lifecycle}` };
    case 'qualifying':
      return { status: 'waiting', activityLabel: 'Lifecycle: qualifying' };
    case 'active':
      return { status: 'idle', activityLabel: 'Ready at workstation' };
    case 'draft':
    default:
      return { status: 'unknown', activityLabel: 'Lifecycle: draft' };
  }
}

export function buildOfficeWorkersFromStudio(
  studioWorkers: readonly DigitalWorker[],
  placements?: OfficePlacementMap,
): OfficeWorker[] {
  const now = new Date().toISOString();
  const pairsByDeskId = new Map(WORKSTATION_PAIRS.map((p) => [p.deskAnchorId, p]));
  const result: OfficeWorker[] = [];

  for (let i = 0; i < studioWorkers.length; i++) {
    const studioWorker = studioWorkers[i]!;
    let pair: (typeof WORKSTATION_PAIRS)[number] | undefined;

    if (placements) {
      const assignedDeskId = placements[studioWorker.id];
      if (!assignedDeskId) continue;
      pair = pairsByDeskId.get(assignedDeskId);
      if (!pair) continue;
    } else {
      if (i >= WORKSTATION_PAIRS.length) break;
      pair = WORKSTATION_PAIRS[i];
    }

    if (!pair) continue;

    const visualPreset =
      CHARACTER_VISUAL_PRESETS[i % CHARACTER_VISUAL_PRESETS.length]!;
    const derived = deriveWorkerStatus(studioWorker);

    result.push({
      workerId: studioWorker.id,
      displayName: studioWorker.name,
      role: studioWorker.role,
      department: studioWorker.department || 'General',
      characterId: visualPreset.characterId,
      deskAnchorId: pair.deskAnchorId,
      seatAnchorId: pair.seatAnchorId,
      status: derived.status || mapLifecycleToStatus(studioWorker.lifecycle),
      avatarUrl: studioWorker.avatarUrl,
      initials: studioWorker.initials,
      accountableHumanName: studioWorker.accountableHumanName,
      activityLabel: derived.activityLabel,
      lastUpdatedAt: studioWorker.updatedAt ?? now,
      recentEvents: [],
    });
  }

  return result;
}

export interface OfficeDataSource {
  getSnapshot: () => OfficeWorker[];
  syncStudioState: (
    studioWorkers: readonly DigitalWorker[],
    placements?: OfficePlacementMap,
  ) => OfficeWorker[];
  subscribe: (listener: (event: OfficeWorkerEvent) => void) => () => void;
  publishEvent: (event: OfficeWorkerEvent) => void;
  setDisconnected: (disconnected: boolean) => void;
  isDisconnected: () => boolean;
}

export interface StudioOfficeDataSourceDeps {
  initialStudioWorkers: readonly DigitalWorker[];
  initialPlacements?: OfficePlacementMap;
}

export function createStudioOfficeDataSource(
  deps: StudioOfficeDataSourceDeps,
): OfficeDataSource {
  let workersSnapshot = buildOfficeWorkersFromStudio(
    deps.initialStudioWorkers,
    deps.initialPlacements,
  );
  const listeners = new Set<(event: OfficeWorkerEvent) => void>();
  let disconnected = false;

  const publishEvent = (event: OfficeWorkerEvent) => {
    workersSnapshot = workersSnapshot.map((w) => {
      if (w.workerId !== event.workerId) return w;
      return {
        ...w,
        status: event.status,
        activeTaskId: event.taskId ?? w.activeTaskId,
        activeTaskTitle: event.taskTitle ?? w.activeTaskTitle,
        activeSessionId: event.sessionId ?? w.activeSessionId,
        activityLabel: event.activity ?? w.activityLabel,
        errorMessage:
          event.status === 'error'
            ? (event.message ?? 'Runtime error reported')
            : undefined,
        lastUpdatedAt: event.timestamp,
      };
    });
    for (const listener of listeners) {
      listener(event);
    }
  };

  return {
    getSnapshot: () => workersSnapshot,
    syncStudioState: (studioWorkers, placements) => {
      const prevById = new Map(workersSnapshot.map((w) => [w.workerId, w]));
      workersSnapshot = buildOfficeWorkersFromStudio(
        studioWorkers,
        placements,
      ).map((fresh) => {
        const prev = prevById.get(fresh.workerId);
        if (!prev) return fresh;
        return {
          ...fresh,
          recentEvents: prev.recentEvents,
        };
      });
      return workersSnapshot;
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    publishEvent,
    setDisconnected: (next) => {
      disconnected = next;
    },
    isDisconnected: () => disconnected,
  };
}
