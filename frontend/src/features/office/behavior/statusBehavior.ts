import type {
  LogicalAction,
  OfficeWorker,
  StageRoomId,
  WorkerStatus,
  ZoneId,
} from '../model/types';
import type { OfficeRoomKind } from '../simulation/floorPlan';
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

function defaultCodingAnchorForSeat(seatAnchorId: string): string | undefined {
  if (seatAnchorId.startsWith('blue-seat-')) return seatAnchorId;
  if (seatAnchorId.startsWith('seat-a-')) {
    const idx = Number(seatAnchorId.replace('seat-a-', ''));
    if (Number.isFinite(idx) && idx >= 1 && idx <= 5) {
      return `blue-seat-0${idx}`;
    }
  }
  if (seatAnchorId.startsWith('seat-b-')) {
    const idx = Number(seatAnchorId.replace('seat-b-', ''));
    if (Number.isFinite(idx) && idx >= 1 && idx <= 3) {
      return `blue-seat-0${5 + idx}`;
    }
  }
  return undefined;
}

function mapPodStatusToBehavior(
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

function defaultCampusStageForStatus(
  status: WorkerStatus,
  role?: string,
): StageRoomId {
  const lower = (role ?? '').toLowerCase();
  if (lower.includes('red') || lower.includes('recon') || lower.includes('prober') || lower.includes('exploit') || lower.includes('hunter') || lower.includes('breaker') || lower.includes('mapper') || lower.includes('modeler')) {
    return 'red';
  }
  if (lower.includes('blue') || lower.includes('patch') || lower.includes('regression') || lower.includes('root-cause') || lower.includes('containment')) {
    return 'blue';
  }
  if (lower.includes('arbiter') || lower.includes('gatekeeper') || lower.includes('judge')) {
    return 'arbiter';
  }
  if (lower.includes('intel') || lower.includes('triage') || lower.includes('advisory') || lower.includes('anomaly')) {
    return 'intel';
  }
  switch (status) {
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

function defaultCampusAnchor(
  stageRoom: StageRoomId,
  worker: Pick<OfficeWorker, 'seatAnchorId' | 'preferredAnchorId'> &
    Partial<Pick<OfficeWorker, 'role'>>,
): string | undefined {
  if (worker.preferredAnchorId) return worker.preferredAnchorId;
  if (stageRoom === 'blue') {
    return defaultCodingAnchorForSeat(worker.seatAnchorId) ?? 'blue-seat-01';
  }
  if (stageRoom === 'red') {
    return worker.seatAnchorId.startsWith('red-') ? worker.seatAnchorId : 'red-console-01';
  }
  if (stageRoom === 'arbiter') {
    return worker.seatAnchorId.startsWith('arbiter-') ? worker.seatAnchorId : 'arbiter-holo-01';
  }
  return worker.seatAnchorId.startsWith('intel-') ? worker.seatAnchorId : 'intel-console-01';
}

function mapCampusStatusToBehavior(
  worker: Pick<OfficeWorker, 'workerId' | 'status' | 'seatAnchorId'> &
    Partial<Pick<OfficeWorker, 'role' | 'stageRoom' | 'preferredAnchorId'>>,
  allowWandering: boolean,
): BehaviorDirective {
  const stageRoom: StageRoomId =
    worker.stageRoom ?? defaultCampusStageForStatus(worker.status, worker.role);
  const preferredAnchorId = defaultCampusAnchor(stageRoom, worker);

  switch (worker.status) {
    case 'error':
      return {
        targetZone: stageRoom,
        ...(preferredAnchorId ? { preferredAnchorId } : {}),
        arrivalAction: 'idle',
        badgeIcon: 'error',
        priority: 100,
        allowWandering: false,
      };
    case 'waiting':
      return {
        targetZone: stageRoom,
        ...(preferredAnchorId ? { preferredAnchorId } : {}),
        arrivalAction: 'idle',
        badgeIcon: 'wait',
        priority: 90,
        allowWandering: false,
      };
    case 'working':
      return {
        targetZone: stageRoom,
        ...(preferredAnchorId ? { preferredAnchorId } : {}),
        arrivalAction: stageRoom === 'arbiter' ? 'talk' : 'work',
        badgeIcon: 'work',
        priority: 80,
        allowWandering: false,
      };
    case 'meeting':
      return {
        targetZone: stageRoom,
        ...(preferredAnchorId ? { preferredAnchorId } : {}),
        arrivalAction: 'talk',
        badgeIcon: 'talk',
        priority: 70,
        allowWandering: false,
      };
    case 'collaborating':
      return {
        targetZone: stageRoom,
        ...(preferredAnchorId ? { preferredAnchorId } : {}),
        arrivalAction: 'talk',
        badgeIcon: 'talk',
        priority: 60,
        allowWandering: false,
      };
    case 'completed':
      return {
        targetZone: stageRoom,
        ...(preferredAnchorId ? { preferredAnchorId } : {}),
        arrivalAction: 'idle',
        badgeIcon: 'done',
        priority: 50,
        allowWandering: false,
      };
    case 'offline':
    case 'unknown':
      return {
        targetZone: stageRoom,
        ...(preferredAnchorId ? { preferredAnchorId } : {}),
        arrivalAction: 'idle',
        priority: 20,
        allowWandering: false,
      };
    case 'idle':
    default:
      return {
        targetZone: stageRoom,
        ...(preferredAnchorId ? { preferredAnchorId } : {}),
        arrivalAction: 'idle',
        priority: 10,
        allowWandering,
      };
  }
}

export function mapStatusToBehavior(
  worker: Pick<OfficeWorker, 'workerId' | 'status' | 'seatAnchorId'> &
    Partial<Pick<OfficeWorker, 'role' | 'stageRoom' | 'preferredAnchorId'>>,
  allowWandering: boolean,
  roomKind: OfficeRoomKind = 'hq',
): BehaviorDirective {
  if (roomKind === 'campus') {
    return mapCampusStatusToBehavior(worker, allowWandering);
  }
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
