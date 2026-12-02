import type { WorkerStatus, StageRoomId, OfficeWorker } from '../../model/types';

export function defaultCodingAnchorForSeat(seatAnchorId: string): string | undefined {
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

export function defaultCampusStageForStatus(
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

export function defaultCampusAnchor(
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
