import type { CreateAssignmentInput } from '@contracts/index';
import type {
  Assignment,
  DigitalWorker,
  WorkerLifecycle,
  WorkSession,
} from '@domain/index';
import { WORKSTATION_PAIRS } from '../simulation/floorPlan';
import type { OfficePlacementMap } from './placements';
import { CHARACTER_VISUAL_PRESETS } from '../model/tokens';
import type {
  OfficeWorker,
  OfficeWorkerEvent,
  TaskAck,
  TaskCommand,
  WorkerStatus,
} from '../model/types';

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

function deriveWorkerStatus(
  worker: DigitalWorker,
  workerAssignments: readonly Assignment[],
  workerSessions: readonly WorkSession[],
): {
  status: WorkerStatus;
  activityLabel: string;
  activeAssignment?: Assignment;
  activeSession?: WorkSession;
} {
  const activeAssignment = workerAssignments.find(
    (a) => a.state !== 'cancelled',
  );
  const latestSession = workerSessions[0];

  if (workerSessions.some((s) => s.status === 'awaiting_approval')) {
    return {
      status: 'waiting',
      activityLabel: 'Awaiting human approval gate',
      activeAssignment,
      activeSession:
        workerSessions.find((s) => s.status === 'awaiting_approval') ??
        latestSession,
    };
  }

  const runningSession = workerSessions.find((s) => s.status === 'running');
  const runningAssignment = workerAssignments.find((a) => a.state === 'running');
  if (runningSession || runningAssignment) {
    return {
      status: 'working',
      activityLabel:
        runningSession?.title ??
        runningAssignment?.title ??
        'Executing assigned work',
      activeAssignment: runningAssignment ?? activeAssignment,
      activeSession: runningSession ?? latestSession,
    };
  }

  const failedSession = workerSessions.find((s) => s.status === 'failed');
  if (failedSession) {
    return {
      status: 'error',
      activityLabel: `Session failed: ${failedSession.title}`,
      activeAssignment,
      activeSession: failedSession,
    };
  }

  if (worker.lifecycle === 'suspended' || worker.lifecycle === 'retired') {
    return {
      status: 'offline',
      activityLabel: `Lifecycle: ${worker.lifecycle}`,
      activeAssignment,
      activeSession: latestSession,
    };
  }

  if (worker.lifecycle === 'qualifying') {
    return {
      status: 'waiting',
      activityLabel: 'Lifecycle: qualifying',
      activeAssignment,
      activeSession: latestSession,
    };
  }

  if (worker.lifecycle === 'active') {
    return {
      status: 'idle',
      activityLabel: activeAssignment
        ? `Queued assignment: ${activeAssignment.title}`
        : 'Ready at workstation',
      activeAssignment,
      activeSession: latestSession,
    };
  }

  return {
    status: 'unknown',
    activityLabel: 'Lifecycle: draft',
    activeAssignment,
    activeSession: latestSession,
  };
}

export function buildOfficeWorkersFromStudio(
  studioWorkers: readonly DigitalWorker[],
  assignments: readonly Assignment[] = [],
  sessions: readonly WorkSession[] = [],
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
    const workerAssignments = assignments.filter(
      (a) => a.workerId === studioWorker.id,
    );
    const workerSessions = sessions.filter(
      (s) => s.workerId === studioWorker.id,
    );

    const derived = deriveWorkerStatus(
      studioWorker,
      workerAssignments,
      workerSessions,
    );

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
      activeTaskId: derived.activeAssignment?.id,
      activeTaskTitle: derived.activeAssignment?.title,
      activeSessionId: derived.activeSession?.id,
      activityLabel: derived.activityLabel,
      lastUpdatedAt:
        derived.activeSession?.updatedAt ??
        derived.activeAssignment?.updatedAt ??
        studioWorker.updatedAt ??
        now,
      recentEvents: [],
    });
  }

  return result;
}

export interface OfficeDataSource {
  getSnapshot: () => OfficeWorker[];
  syncStudioState: (
    studioWorkers: readonly DigitalWorker[],
    assignments?: readonly Assignment[],
    sessions?: readonly WorkSession[],
    placements?: OfficePlacementMap,
  ) => OfficeWorker[];
  submitTask: (command: TaskCommand) => Promise<TaskAck>;
  subscribe: (listener: (event: OfficeWorkerEvent) => void) => () => void;
  publishEvent: (event: OfficeWorkerEvent) => void;
  setDisconnected: (disconnected: boolean) => void;
  isDisconnected: () => boolean;
}

export interface StudioOfficeDataSourceDeps {
  orgId: string;
  initialStudioWorkers: readonly DigitalWorker[];
  initialAssignments?: readonly Assignment[];
  initialSessions?: readonly WorkSession[];
  initialPlacements?: OfficePlacementMap;
  onCreateStudioAssignment: (
    input: CreateAssignmentInput,
    options?: { navigate?: boolean },
  ) => Assignment;
}

export function createStudioOfficeDataSource(
  deps: StudioOfficeDataSourceDeps,
): OfficeDataSource {
  let orgId = deps.orgId;
  let workersSnapshot = buildOfficeWorkersFromStudio(
    deps.initialStudioWorkers,
    deps.initialAssignments ?? [],
    deps.initialSessions ?? [],
    deps.initialPlacements,
  );
  const listeners = new Set<(event: OfficeWorkerEvent) => void>();
  const acceptedKeys = new Map<string, TaskAck>();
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

  const submitTask = async (command: TaskCommand): Promise<TaskAck> => {
    if (disconnected) {
      throw new Error(
        'Studio connection is offline. Reconnect before submitting assignments.',
      );
    }

    const title = command.title.trim();
    const instructions = command.instructions.trim();
    if (!title) {
      throw new Error('Task title is required.');
    }
    if (!instructions) {
      throw new Error('Task instructions are required.');
    }

    const existing = acceptedKeys.get(command.idempotencyKey);
    if (existing) {
      return existing;
    }

    const worker = workersSnapshot.find((w) => w.workerId === command.workerId);
    if (!worker) {
      throw new Error(
        `Worker "${command.workerId}" not found in Studio roster.`,
      );
    }

    const assignment = deps.onCreateStudioAssignment(
      {
        orgId,
        workerId: worker.workerId,
        title,
        businessGoal: instructions,
        project: command.project.trim() || 'Digital Workforce Office',
        priority: command.priority,
      },
      { navigate: false },
    );

    const ack: TaskAck = {
      taskId: assignment.id,
      workerId: command.workerId,
      status: 'accepted',
      acceptedAt: new Date().toISOString(),
      message:
        'Assignment queued in Studio backlog. Worker enters "working" only when a runtime session starts.',
    };

    acceptedKeys.set(command.idempotencyKey, ack);

    workersSnapshot = workersSnapshot.map((w) =>
      w.workerId === command.workerId
        ? {
            ...w,
            activeTaskId: ack.taskId,
            activeTaskTitle: title,
            lastUpdatedAt: ack.acceptedAt,
          }
        : w,
    );

    return ack;
  };

  return {
    getSnapshot: () => workersSnapshot,
    syncStudioState: (
      studioWorkers,
      assignments = [],
      sessions = [],
      placements,
    ) => {
      if (studioWorkers[0]?.orgId) {
        orgId = studioWorkers[0].orgId;
      }
      const prevById = new Map(workersSnapshot.map((w) => [w.workerId, w]));
      workersSnapshot = buildOfficeWorkersFromStudio(
        studioWorkers,
        assignments,
        sessions,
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
    submitTask,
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
