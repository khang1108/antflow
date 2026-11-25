import { InvalidTransition } from '../incidents/incidents.stateMachine';
import type { RolloutStatus } from '../security-engine/contracts/incident';

/**
 * Staging canary (pre-merge verification): the candidate only ever serves synthetic traffic on a
 * staging replica, so `passed` is terminal; production changes only when a human merges the PR.
 * Advancing steps stays in `canary` (tracked by currentStep). There is deliberately no way back
 * from `rolled_back`: a retry is a new Rollout with a new diffSha256.
 */
export const ROLLOUT_TRANSITIONS: Record<RolloutStatus, readonly RolloutStatus[]> = {
  pending: ['starting', 'aborted'],
  starting: ['canary', 'rolled_back', 'aborted'],
  canary: ['passed', 'rolled_back', 'aborted'],
  passed: [],
  rolled_back: [],
  aborted: [],
};

export const TERMINAL_ROLLOUT_STATUSES = new Set<RolloutStatus>(
  (Object.entries(ROLLOUT_TRANSITIONS) as [RolloutStatus, readonly RolloutStatus[]][])
    .filter(([, next]) => next.length === 0)
    .map(([status]) => status),
);

/** Rollouts that still hold the target's single rollout slot. */
export const ACTIVE_ROLLOUT_STATUSES = new Set<RolloutStatus>(
  (Object.keys(ROLLOUT_TRANSITIONS) as RolloutStatus[]).filter((s) => !TERMINAL_ROLLOUT_STATUSES.has(s)),
);

export function assertRolloutTransition(fromState: string, toState: RolloutStatus): RolloutStatus {
  const allowed = (ROLLOUT_TRANSITIONS as Record<string, readonly RolloutStatus[] | undefined>)[fromState];
  if (!allowed || !allowed.includes(toState)) {
    throw new InvalidTransition('rollout', fromState, toState);
  }
  return toState;
}
