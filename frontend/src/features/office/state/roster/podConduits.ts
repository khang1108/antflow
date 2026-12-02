import type { FleetDepartment } from '@/shared/api/fleetCoordinationApi';
import type { ScopedWorkerEntry, ConduitTone } from './types';

export function buildPodConduitTone(
  dept: FleetDepartment,
  entries: readonly ScopedWorkerEntry[],
  hasActiveConduit: boolean,
): ConduitTone {
  if (!hasActiveConduit) return 'idle';
  if (entries.some((e) => e.worker.status === 'error')) return 'rose';
  if (
    entries.some((e) => e.worker.status === 'waiting') ||
    dept.status === 'negotiating'
  ) {
    return 'amber';
  }
  if (
    entries.some(
      (e) =>
        e.worker.status === 'collaborating' || e.worker.status === 'meeting',
    )
  ) {
    return 'sky';
  }
  return 'emerald';
}
