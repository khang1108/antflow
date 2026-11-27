import type { LogicalAction, OfficeWorker, WorkerStatus, ZoneId } from '../model/types';
import type { BehaviorDirective } from './types';

const POD_STATUS_CONFIG: Readonly<
  Record<
    WorkerStatus,
    {
      arrivalAction: LogicalAction;
      badgeIcon?: BehaviorDirective['badgeIcon'];
      priority: number;
    }
  >
> = {
  error: { arrivalAction: 'idle', badgeIcon: 'error', priority: 100 },
  waiting: { arrivalAction: 'idle', badgeIcon: 'wait', priority: 90 },
  working: { arrivalAction: 'work', badgeIcon: 'work', priority: 80 },
  meeting: { arrivalAction: 'talk', badgeIcon: 'talk', priority: 70 },
  collaborating: { arrivalAction: 'talk', badgeIcon: 'talk', priority: 60 },
  completed: { arrivalAction: 'idle', badgeIcon: 'done', priority: 50 },
  offline: { arrivalAction: 'idle', priority: 40 },
  unknown: { arrivalAction: 'idle', priority: 20 },
  idle: { arrivalAction: 'idle', priority: 10 },
};

function mapPodStatusToBehavior(
  worker: Pick<OfficeWorker, 'workerId' | 'status' | 'seatAnchorId'> &
    Partial<Pick<OfficeWorker, 'role'>>,
): BehaviorDirective {
  const cfg = POD_STATUS_CONFIG[worker.status] ?? POD_STATUS_CONFIG.idle;
  let preferredAnchorId = worker.seatAnchorId;

  if (worker.status === 'collaborating') {
    const isRedDuelist =
      worker.role === 'Red Team Operator' || worker.seatAnchorId === 'pod-sandbox';
    const isBlueDuelist =
      worker.role === 'Blue Team Engineer' || worker.seatAnchorId === 'pod-worktree';
    if (isRedDuelist) {
      preferredAnchorId = 'pod-duel-red';
    } else if (isBlueDuelist) {
      preferredAnchorId = 'pod-duel-blue';
    }
  }

  return {
    targetZone: 'service_pod',
    preferredAnchorId,
    arrivalAction: cfg.arrivalAction,
    ...(cfg.badgeIcon ? { badgeIcon: cfg.badgeIcon } : {}),
    priority: cfg.priority,
    allowWandering: false,
  };
}

export function mapStatusToBehavior(
  worker: Pick<OfficeWorker, 'workerId' | 'status' | 'seatAnchorId'> &
    Partial<Pick<OfficeWorker, 'role'>>,
  allowWandering: boolean,
): BehaviorDirective {
  if (worker.seatAnchorId.startsWith('pod-')) {
    return mapPodStatusToBehavior(worker);
  }

  const zoneForHomeSeat: ZoneId = worker.seatAnchorId.startsWith('seat-b-')
    ? 'workstations_b'
    : 'workstations_a';

  switch (worker.status) {
    case 'error':
      return {
        targetZone: zoneForHomeSeat,
        preferredAnchorId: worker.seatAnchorId,
        arrivalAction: 'idle',
        badgeIcon: 'error',
        priority: 100,
        allowWandering: false,
      };
    case 'waiting':
      return {
        targetZone: 'review_corner',
        arrivalAction: 'idle',
        badgeIcon: 'wait',
        priority: 90,
        allowWandering: false,
      };
    case 'working':
      return {
        targetZone: zoneForHomeSeat,
        preferredAnchorId: worker.seatAnchorId,
        arrivalAction: 'work',
        badgeIcon: 'work',
        priority: 80,
        allowWandering: false,
      };
    case 'meeting':
      return {
        targetZone: 'meeting_room',
        arrivalAction: 'talk',
        badgeIcon: 'talk',
        priority: 70,
        allowWandering: false,
      };
    case 'collaborating':
      return {
        targetZone: 'collab_hub',
        arrivalAction: 'talk',
        badgeIcon: 'talk',
        priority: 60,
        allowWandering: false,
      };
    case 'completed':
      return {
        targetZone: zoneForHomeSeat,
        preferredAnchorId: worker.seatAnchorId,
        arrivalAction: 'idle',
        badgeIcon: 'done',
        priority: 50,
        allowWandering: false,
      };
    case 'offline':
      return {
        targetZone: 'entrance_corridor',
        arrivalAction: 'idle',
        priority: 40,
        allowWandering: false,
      };
    case 'unknown':
      return {
        targetZone: zoneForHomeSeat,
        preferredAnchorId: worker.seatAnchorId,
        arrivalAction: 'idle',
        priority: 20,
        allowWandering: false,
      };
    case 'idle':
    default:
      return {
        targetZone: zoneForHomeSeat,
        preferredAnchorId: worker.seatAnchorId,
        arrivalAction: 'idle',
        priority: 10,
        allowWandering,
      };
  }
}
