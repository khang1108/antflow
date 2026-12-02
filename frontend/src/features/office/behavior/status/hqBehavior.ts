import type { OfficeWorker, ZoneId } from '../../model/types';
import type { OfficeRoomKind } from '../../simulation/floorPlan';
import type { BehaviorDirective } from '../types';
import { mapCampusStatusToBehavior } from './campusBehavior';
import { mapPodStatusToBehavior } from './podBehavior';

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
