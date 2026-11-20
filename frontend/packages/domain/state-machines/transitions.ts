import type { WorkerLifecycle } from '../entities/worker';
import type { AssignmentState } from '../entities/assignment';
import type { SessionStatus } from '../entities/session';
import type { ApprovalState } from '../entities/approval';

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

const ASSIGNMENT_TRANSITIONS: Record<AssignmentState, readonly AssignmentState[]> = {
  backlog: ['running', 'cancelled'],
  running: ['blocked', 'done', 'cancelled'],
  blocked: ['running', 'cancelled'],
  done: [],
  cancelled: [],
};

const SESSION_TRANSITIONS: Record<SessionStatus, readonly SessionStatus[]> = {
  queued: ['running', 'failed', 'cancelled'],
  running: ['awaiting_approval', 'completed', 'failed', 'cancelled'],
  awaiting_approval: ['running', 'failed', 'cancelled', 'completed'],
  completed: [],
  failed: [],
  cancelled: [],
};

const APPROVAL_TRANSITIONS: Record<ApprovalState, readonly ApprovalState[]> = {
  pending: ['approved', 'rejected', 'expired'],
  approved: ['consumed', 'expired'],
  rejected: [],
  expired: [],
  consumed: [],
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

export function transitionAssignmentState(
  from: AssignmentState,
  to: AssignmentState,
): AssignmentState {
  return assertTransition('Assignment', ASSIGNMENT_TRANSITIONS, from, to);
}

export function transitionSessionStatus(
  from: SessionStatus,
  to: SessionStatus,
): SessionStatus {
  return assertTransition('WorkSession', SESSION_TRANSITIONS, from, to);
}

export function transitionApprovalState(
  from: ApprovalState,
  to: ApprovalState,
): ApprovalState {
  return assertTransition('ApprovalRequest', APPROVAL_TRANSITIONS, from, to);
}
