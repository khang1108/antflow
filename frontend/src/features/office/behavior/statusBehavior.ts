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
  if (seatAnchorId.startsWith('coding-seat-')) return seatAnchorId;
  if (seatAnchorId.startsWith('seat-a-')) {
    const idx = Number(seatAnchorId.replace('seat-a-', ''));
    if (Number.isFinite(idx) && idx >= 1 && idx <= 5) {
      return `coding-seat-0${idx}`;
    }
  }
  if (seatAnchorId.startsWith('seat-b-')) {
    const idx = Number(seatAnchorId.replace('seat-b-', ''));
    if (Number.isFinite(idx) && idx >= 1 && idx <= 3) {
      return `coding-seat-0${5 + idx}`;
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

function defaultCampusStageForStatus(
  status: WorkerStatus,
  role?: string,
): StageRoomId {
  switch (status) {
    case 'meeting':
      return 'briefing_room';
    case 'collaborating':
      return 'duel_arena';
    case 'waiting':
      return 'approval_hub';
    case 'working':
      if (role === 'Threat Intel Analyst') return 'radar_tower';
      if (role === 'Triage & Hunt Analyst') return 'briefing_room';
      if (role === 'Recon & Threat Modeler') return 'knowledge_lab';
      if (role === 'Containment Officer') return 'shield_post';
      if (role === 'Arbiter') return 'duel_arena';
      if (role === 'Security Gatekeeper') return 'docker_station';
      return 'coding_bay';
    case 'completed':
      return role === 'Security Gatekeeper' ? 'approval_hub' : 'lounge';
    case 'error':
      return role === 'Security Gatekeeper' ? 'approval_hub' : 'duel_arena';
    case 'idle':
    case 'offline':
    case 'unknown':
    default:
      return 'lounge';
  }
}

function defaultCampusAnchor(
  stageRoom: StageRoomId,
  worker: Pick<OfficeWorker, 'seatAnchorId' | 'preferredAnchorId'> &
    Partial<Pick<OfficeWorker, 'role'>>,
): string | undefined {
  if (worker.preferredAnchorId) return worker.preferredAnchorId;
  if (stageRoom === 'coding_bay') {
    return defaultCodingAnchorForSeat(worker.seatAnchorId);
  }
  if (stageRoom === 'duel_arena') {
    if (worker.role === 'Red Team Operator') return 'arena-red-duelist';
    if (worker.role === 'Blue Team Engineer') return 'arena-blue-duelist';
    if (worker.role === 'Arbiter') return 'arena-referee-arbiter';
    if (worker.role === 'Security Gatekeeper') return 'arena-referee-gatekeeper';
  }
  if (stageRoom === 'briefing_room' && worker.role === 'Arbiter') {
    return 'briefing-lead-01';
  }
  if (stageRoom === 'approval_hub' && worker.role === 'Security Gatekeeper') {
    return 'approval-sign-01';
  }
  return undefined;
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
        arrivalAction:
          stageRoom === 'duel_arena' || stageRoom === 'knowledge_lab' ? 'talk' : 'work',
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
        targetZone: 'lounge',
        arrivalAction: 'idle',
        priority: 20,
        allowWandering: false,
      };
    case 'idle':
    default:
      return {
        targetZone: 'lounge',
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
