import { AppError } from '../../core/errors';
import type {
  EngagementRoundStatus,
  FindingStatus,
  IncidentStatus,
  PolicyStatus,
} from '../security-engine/contracts/incident';

export class InvalidTransition extends AppError {
  readonly statusCode = 409;
  readonly code = 'INVALID_TRANSITION';

  constructor(entity: string, fromState: string, toState: string) {
    super(`Invalid ${entity} transition: ${fromState} -> ${toState}`);
  }
}

export const INCIDENT_TRANSITIONS: Record<IncidentStatus, readonly IncidentStatus[]> = {
  received: ['triaging', 'failed', 'cancelled'],
  triaging: [
    'not_affected',
    'not_reachable',
    'unsupported_runtime',
    'exploiting',
    'failed',
    'cancelled',
  ],
  not_affected: [],
  not_reachable: [],
  unsupported_runtime: [],
  exploiting: ['not_exploitable', 'contained_remediating', 'failed', 'cancelled'],
  not_exploitable: [],
  contained_remediating: [
    'rolling_out',
    'pr_opened',
    'awaiting_approval',
    'escalated',
    'failed',
    'cancelled',
  ],
  // Rollback returns to contained_remediating: containment stays on while Blue retries or escalates.
  rolling_out: ['provisional_fix', 'contained_remediating', 'failed', 'cancelled'],
  // Confirm window expired (or rollback after promote) falls back to the level-3 human path.
  provisional_fix: ['resolved', 'awaiting_approval', 'failed', 'cancelled'],
  awaiting_approval: ['pr_opened', 'escalated', 'failed', 'cancelled'],
  pr_opened: ['resolved', 'escalated', 'failed', 'cancelled'],
  escalated: ['contained_remediating', 'resolved', 'failed', 'cancelled'],
  resolved: [],
  failed: [],
  cancelled: [],
};

export const TERMINAL_INCIDENT_STATUSES = new Set<IncidentStatus>(
  (Object.entries(INCIDENT_TRANSITIONS) as [IncidentStatus, readonly IncidentStatus[]][])
    .filter(([, next]) => next.length === 0)
    .map(([status]) => status),
);

export const FINDING_TRANSITIONS: Record<FindingStatus, readonly FindingStatus[]> = {
  confirmed: ['engaging', 'rejected'],
  engaging: ['verified', 'escalated', 'rejected'],
  verified: ['rolling_out', 'published', 'escalated', 'rejected'],
  rolling_out: ['provisional', 'reverted', 'rejected'],
  // A provisional fix already has its Draft PR open; merging it confirms the fix.
  provisional: ['merged', 'reverted', 'rejected'],
  // Reverted to stable: Blue may retry, or the still-open PR may be merged by a human later.
  reverted: ['engaging', 'merged', 'escalated', 'rejected'],
  published: ['merged', 'escalated', 'rejected'],
  merged: [],
  escalated: ['engaging', 'rejected'],
  rejected: [],
};

export const TERMINAL_FINDING_STATUSES = new Set<FindingStatus>(
  (Object.entries(FINDING_TRANSITIONS) as [FindingStatus, readonly FindingStatus[]][])
    .filter(([, next]) => next.length === 0)
    .map(([status]) => status),
);

export const ENGAGEMENT_ROUND_TRANSITIONS: Record<
  EngagementRoundStatus,
  readonly EngagementRoundStatus[]
> = {
  blue_patching: ['oracle_check'],
  oracle_check: ['red_reattack', 'blue_patching'],
  red_reattack: ['bypassed', 'held'],
  bypassed: [],
  held: [],
};

export const TERMINAL_ROUND_STATUSES = new Set<EngagementRoundStatus>(
  (Object.entries(ENGAGEMENT_ROUND_TRANSITIONS) as [
    EngagementRoundStatus,
    readonly EngagementRoundStatus[],
  ][])
    .filter(([, next]) => next.length === 0)
    .map(([status]) => status),
);

export const POLICY_TRANSITIONS: Record<PolicyStatus, readonly PolicyStatus[]> = {
  active: ['expired', 'revoked'],
  expired: [],
  revoked: [],
};

export const TERMINAL_POLICY_STATUSES = new Set<PolicyStatus>(['expired', 'revoked']);

function assertTransition<T extends string>(
  entity: string,
  table: Record<T, readonly T[]>,
  fromState: string,
  toState: T,
): T {
  const allowed = (table as Record<string, readonly T[] | undefined>)[fromState];
  if (!allowed || !allowed.includes(toState)) {
    throw new InvalidTransition(entity, fromState, toState);
  }
  return toState;
}

export function assertIncidentTransition(
  fromState: string,
  toState: IncidentStatus,
): IncidentStatus {
  return assertTransition('incident', INCIDENT_TRANSITIONS, fromState, toState);
}

export function assertFindingTransition(
  fromState: string,
  toState: FindingStatus,
): FindingStatus {
  return assertTransition('finding', FINDING_TRANSITIONS, fromState, toState);
}

export function assertRoundTransition(
  fromState: string,
  toState: EngagementRoundStatus,
): EngagementRoundStatus {
  return assertTransition('engagement_round', ENGAGEMENT_ROUND_TRANSITIONS, fromState, toState);
}

export function assertPolicyTransition(fromState: string, toState: PolicyStatus): PolicyStatus {
  return assertTransition('remediation_policy', POLICY_TRANSITIONS, fromState, toState);
}

export function isTerminalIncidentStatus(status: IncidentStatus): boolean {
  return TERMINAL_INCIDENT_STATUSES.has(status);
}
