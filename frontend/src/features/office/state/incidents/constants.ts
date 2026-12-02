import type { WorkerStatus } from '../../model/types';

/** Work with no follow-up event for this long is treated as abandoned. */
export const ACTIVE_TTL_MS = 5 * 60 * 1000;

/** How long an outcome (confirmed, verified, failed…) stays on a worker after it happened. */
export const FAILURE_VISIBLE_MS = 2 * 60 * 1000;

/** Gatekeeper reviewer owns publish advisory review and staging canary coordination. */
export const PUBLISHER = 'gatekeeper-reviewer';

export const CANARY_OWNER = 'gatekeeper-reviewer';

export const STATUS_PRIORITY: Readonly<Record<WorkerStatus, number>> = {
  error: 100,
  waiting: 90,
  working: 80,
  collaborating: 75,
  meeting: 70,
  completed: 50,
  idle: 10,
  offline: 5,
  unknown: 0,
};
