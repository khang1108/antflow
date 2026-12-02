import type { WorkerStatus, OfficeWorker, StageRoomId } from '../../model/types';
import type { ConduitTone, WorkflowStagePlan, StageRoomSummary } from './types';
import { STAGE_ROOM_ORDER } from '../../model/tokens';
import { STATUS_PRIORITY } from './dispatchActivity';

export const ACTIVE_STAGE_STATUSES: ReadonlySet<WorkerStatus> = new Set([
  'working',
  'collaborating',
  'meeting',
  'waiting',
  'error',
]);

export function resolveWorkerStageRoom(worker: OfficeWorker): StageRoomId {
  if (worker.stageRoom) return worker.stageRoom;
  const lower = worker.role.toLowerCase();
  if (lower.includes('blue') || lower.includes('patch') || lower.includes('containment')) return 'blue';
  if (lower.includes('arbiter') || lower.includes('gatekeeper')) return 'arbiter';
  if (lower.includes('intel') || lower.includes('triage')) return 'intel';
  if (lower.includes('red') || lower.includes('recon') || lower.includes('surface')) return 'red';
  switch (worker.status) {
    case 'waiting':
    case 'error':
    case 'meeting':
      return 'arbiter';
    case 'working':
    case 'collaborating':
      return 'red';
    case 'idle':
    case 'offline':
    case 'unknown':
    default:
      return 'intel';
  }
}

export function resolveStageTone(roomId: StageRoomId, workers: readonly OfficeWorker[]): ConduitTone {
  if (workers.some((w) => w.status === 'error')) return 'rose';
  if (workers.some((w) => w.status === 'waiting')) return 'amber';
  if (workers.some((w) => w.status === 'collaborating' || w.status === 'meeting')) {
    return roomId === 'red' ? 'rose' : 'sky';
  }
  if (workers.some((w) => w.status === 'working')) return 'emerald';
  if (workers.some((w) => w.status === 'completed')) return 'emerald';
  return 'idle';
}

/**
 * Builds the 4-room Team Campus summary (`red`, `blue`, `arbiter`, `intel`) from active
 * open agent runs and incident activities (empty when idle).
 */
export function buildWorkflowStagePlan(
  workers: readonly OfficeWorker[],
): WorkflowStagePlan {
  const workersByRoomId = new Map<StageRoomId, OfficeWorker[]>();
  const roomByWorkerId = new Map<string, StageRoomId>();
  for (const roomId of STAGE_ROOM_ORDER) {
    workersByRoomId.set(roomId, []);
  }

  const normalizedWorkers = workers.map((w) => {
    const roomId = resolveWorkerStageRoom(w);
    const enriched: OfficeWorker = {
      ...w,
      baseWorkerId: w.baseWorkerId ?? w.workerId,
      stageRoom: roomId,
      isHoloRelay: false,
      deploymentMode: ACTIVE_STAGE_STATUSES.has(w.status) ? 'field' : 'hq',
    };
    roomByWorkerId.set(enriched.workerId, roomId);
    workersByRoomId.get(roomId)?.push(enriched);
    return enriched;
  });

  const summaryByRoomId = new Map<StageRoomId, StageRoomSummary>();
  for (const roomId of STAGE_ROOM_ORDER) {
    const roomWorkers = workersByRoomId.get(roomId) ?? [];
    const activeWorkers = roomWorkers.filter((w) => ACTIVE_STAGE_STATUSES.has(w.status));
    const activeTargetIds = Array.from(
      new Set(
        roomWorkers
          .map((w) => w.assignedTargetId)
          .filter((id): id is string => Boolean(id)),
      ),
    );
    const active =
      activeWorkers.length > 0 || roomWorkers.some((w) => w.status === 'completed');

    summaryByRoomId.set(roomId, {
      roomId,
      workerCount: roomWorkers.length,
      activeCount: activeWorkers.length,
      active,
      tone: active ? resolveStageTone(roomId, roomWorkers) : 'idle',
      workerIds: roomWorkers.map((w) => w.workerId),
      activeTargetIds,
    });
  }

  return {
    workers: normalizedWorkers,
    summaryByRoomId,
    roomByWorkerId,
    workersByRoomId,
  };
}

export function resolveStageRoomForTarget(
  targetId: string,
  workers: readonly OfficeWorker[],
): StageRoomId | null {
  const matching = workers
    .filter((w) => w.assignedTargetId === targetId)
    .sort((a, b) => STATUS_PRIORITY[b.status] - STATUS_PRIORITY[a.status]);
  const top = matching[0];
  return top ? resolveWorkerStageRoom(top) : null;
}
