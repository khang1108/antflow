import { AppError } from '../../core/errors';
import type {
  EngagementRoundStatus,
  FindingStatus,
  IncidentStatus,
  PolicyStatus,
} from '../../contracts/incident';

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
  exploiting: ['inconclusive', 'not_exploitable', 'contained_remediating', 'failed', 'cancelled'],
  inconclusive: [],
  not_exploitable: [],
  contained_remediating: [
    'rolling_out',
    'pr_opened',
    'awaiting_approval',
    'escalated',
    'failed',
    'cancelled',
  ],
  // Staging canary (pre-merge verification, never real users). Pass or fail, the incident returns
  // to contained_remediating: a pass is then published as a Draft PR, a fail escalates.
  rolling_out: ['contained_remediating', 'failed', 'cancelled'],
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
  // In the staging canary: back to verified when it passes (then published), reverted when not.
  rolling_out: ['verified', 'reverted', 'rejected'],
  // Canary failed in staging: Blue may retry, or a human takes over.
  reverted: ['engaging', 'escalated', 'rejected'],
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
  blue_patching: ['oracle_check', 'abandoned'],
  oracle_check: ['red_reattack', 'blue_patching', 'abandoned'],
  red_reattack: ['bypassed', 'held', 'abandoned'],
  bypassed: [],
  held: [],
  // A round the engagement left open (time budget, abort). Never a verdict; a re-run starts after it.
  abandoned: [],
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
