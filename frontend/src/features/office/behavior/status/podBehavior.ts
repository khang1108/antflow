import type { WorkerStatus, LogicalAction, OfficeWorker } from '../../model/types';
import type { BehaviorDirective } from '../types';

export const POD_STATUS_CONFIG: Readonly<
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

export function mapPodStatusToBehavior(
  worker: Pick<OfficeWorker, 'workerId' | 'status' | 'seatAnchorId'> &
    Partial<Pick<OfficeWorker, 'role'>>,
): BehaviorDirective {
  const cfg = POD_STATUS_CONFIG[worker.status] ?? POD_STATUS_CONFIG.idle;
  let preferredAnchorId = worker.seatAnchorId;

  if (worker.status === 'collaborating') {
    const isRedDuelist =
      worker.role === 'Red Team' || worker.seatAnchorId === 'pod-sandbox';
    const isBlueDuelist =
      worker.role === 'Blue Team' || worker.seatAnchorId === 'pod-worktree';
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
