import type { DigitalWorker, WorkerLifecycle } from '@domain/index';
import { parseRuntimeBindingModel } from '@/shared/api/workersApi';
import { WORKSTATION_PAIRS } from '../simulation/floorPlan';
import { DESK_BY_SLUG, SLUG_BY_ROLE_TITLE } from './placements';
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

/**
 * Builds the office roster from the fixed response team. Each worker is seated at the desk
 * bound to its slug in `DESK_BY_SLUG`; workers outside the core roster are not placed.
 */
export function buildOfficeWorkersFromRoster(
  workers: readonly DigitalWorker[],
): OfficeWorker[] {
  const now = new Date().toISOString();
  const pairsByDeskId = new Map(WORKSTATION_PAIRS.map((p) => [p.deskAnchorId, p]));
  const claimedDesks = new Set<string>();
  const result: OfficeWorker[] = [];

  for (const worker of workers) {
    // A retired core worker is replaced by a re-seeded one; it must not claim the desk.
    if (worker.lifecycle === 'retired') continue;
    const slug = SLUG_BY_ROLE_TITLE[worker.role];
    if (!slug) continue;
    const deskId = DESK_BY_SLUG[slug];
    if (!deskId || claimedDesks.has(deskId)) continue;
    const pair = pairsByDeskId.get(deskId);
    if (!pair) continue;
    claimedDesks.add(deskId);

    const deskIndex = WORKSTATION_PAIRS.indexOf(pair);
    const visualPreset =
      CHARACTER_VISUAL_PRESETS[deskIndex % CHARACTER_VISUAL_PRESETS.length]!;
    const derived = deriveWorkerStatus(worker);

    result.push({
      workerId: worker.id,
      displayName: worker.name,
      role: worker.role,
      modelLabel: parseRuntimeBindingModel(worker.runtimeBindingRef)?.modelId ?? 'Org default model',
      department: worker.department || 'General',
      characterId: visualPreset.characterId,
      deskAnchorId: pair.deskAnchorId,
      seatAnchorId: pair.seatAnchorId,
      status: derived.status || mapLifecycleToStatus(worker.lifecycle),
      avatarUrl: worker.avatarUrl,
      initials: worker.initials,
      accountableHumanName: worker.accountableHumanName,
      activityLabel: derived.activityLabel,
      lastUpdatedAt: worker.updatedAt ?? now,
      recentEvents: [],
    });
  }

  return result;
}

export interface OfficeDataSource {
  getSnapshot: () => OfficeWorker[];
  syncStudioState: (studioWorkers: readonly DigitalWorker[]) => OfficeWorker[];
  subscribe: (listener: (event: OfficeWorkerEvent) => void) => () => void;
  publishEvent: (event: OfficeWorkerEvent) => void;
  setDisconnected: (disconnected: boolean) => void;
  isDisconnected: () => boolean;
}

export interface StudioOfficeDataSourceDeps {
  initialStudioWorkers: readonly DigitalWorker[];
}

export function createStudioOfficeDataSource(
  deps: StudioOfficeDataSourceDeps,
): OfficeDataSource {
  let workersSnapshot = buildOfficeWorkersFromRoster(deps.initialStudioWorkers);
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
    syncStudioState: (studioWorkers) => {
      const prevById = new Map(workersSnapshot.map((w) => [w.workerId, w]));
      workersSnapshot = buildOfficeWorkersFromRoster(studioWorkers).map((fresh) => {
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
