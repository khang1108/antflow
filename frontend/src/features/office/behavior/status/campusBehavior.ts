import type { OfficeWorker, StageRoomId } from '../../model/types';
import type { BehaviorDirective } from '../types';
import { defaultCampusStageForStatus, defaultCampusAnchor } from './campusAnchors';

export function mapCampusStatusToBehavior(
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
