import type { WorkerLifecycle } from '../entities/worker';
import type { IncidentStatus } from '../../contracts/schemas/incident.schema';

export class InvalidStateTransitionError extends Error {
  constructor(
    public readonly entity: string,
    public readonly from: string,
    public readonly to: string,
  ) {
    super(`Invalid ${entity} state transition: ${from} -> ${to}`);
    this.name = 'InvalidStateTransitionError';
  }
}

const WORKER_TRANSITIONS: Record<WorkerLifecycle, readonly WorkerLifecycle[]> = {
  draft: ['qualifying', 'retired'],
  qualifying: ['active', 'suspended', 'retired'],
  active: ['suspended', 'retired'],
  suspended: ['active', 'retired'],
  retired: [],
};

function assertTransition<T extends string>(
  entity: string,
  table: Record<T, readonly T[]>,
  from: T,
  to: T,
): T {
  const allowed = table[from];
  if (!allowed.includes(to)) {
    throw new InvalidStateTransitionError(entity, from, to);
  }
  return to;
}

export function transitionWorkerLifecycle(
  from: WorkerLifecycle,
  to: WorkerLifecycle,
): WorkerLifecycle {
  return assertTransition('DigitalWorker', WORKER_TRANSITIONS, from, to);
}

const INCIDENT_TRANSITIONS: Record<IncidentStatus, readonly IncidentStatus[]> = {
  received: ['triaging', 'not_affected', 'failed', 'cancelled'],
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
  not_exploitable: [],
  inconclusive: [],
  contained_remediating: [
    'rolling_out',
    'awaiting_approval',
    'pr_opened',
    'escalated',
    'failed',
    'cancelled',
  ],
  // Staging canary (pre-merge): pass or fail, back to remediation; production only via a merged PR.
  rolling_out: ['contained_remediating', 'failed', 'cancelled'],
  awaiting_approval: ['pr_opened', 'escalated', 'resolved', 'failed', 'cancelled'],
  pr_opened: ['resolved', 'failed', 'cancelled'],
  escalated: ['contained_remediating', 'resolved', 'failed', 'cancelled'],
  resolved: [],
  failed: [],
  cancelled: [],
};

export function getAllowedIncidentTransitions(from: IncidentStatus): readonly IncidentStatus[] {
  return INCIDENT_TRANSITIONS[from];
}

export function transitionIncidentStatus(
  from: IncidentStatus,
  to: IncidentStatus,
): IncidentStatus {
  return assertTransition('SecurityIncident', INCIDENT_TRANSITIONS, from, to);
}
