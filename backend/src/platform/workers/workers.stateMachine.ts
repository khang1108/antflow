import { ConflictError, ValidationError } from '../../core/errors';

export type WorkerLifecycleState =
  | 'draft'
  | 'qualifying'
  | 'active'
  | 'suspended'
  | 'retired';

const WORKER_TRANSITIONS: Record<WorkerLifecycleState, readonly WorkerLifecycleState[]> = {
  draft: ['qualifying', 'retired'],
  qualifying: ['active', 'draft', 'retired'],
  active: ['suspended', 'retired'],
  suspended: ['active', 'retired'],
  retired: [],
};

export function assertWorkerLifecycleTransition(
  fromState: string,
  toState: WorkerLifecycleState,
): WorkerLifecycleState {
  const allowed = WORKER_TRANSITIONS[fromState as WorkerLifecycleState];
  if (!allowed) {
    throw new ValidationError(`Unknown worker lifecycle state: ${fromState}`);
  }
  if (!allowed.includes(toState)) {
    throw new ConflictError(
      `Invalid worker lifecycle transition: ${fromState} -> ${toState}`,
    );
  }
  return toState;
}

export interface ActivationPreconditionsInput {
  targetState: WorkerLifecycleState;
  activeJdMission: string | null;
  accountableHumanActive: boolean;
  activeGrantCount: number;
}

export function assertLifecyclePreconditions(input: ActivationPreconditionsInput): void {
  if (input.targetState !== 'qualifying' && input.targetState !== 'active') {
    return;
  }

  if (!input.activeJdMission || !input.activeJdMission.trim()) {
    throw new ValidationError(
      `Worker must have an active Job Description with a non-empty mission before entering '${input.targetState}'`,
    );
  }

  if (!input.accountableHumanActive) {
    throw new ValidationError(
      `Worker must have an active accountable human in the organization before entering '${input.targetState}'`,
    );
  }

  if (input.targetState === 'active' && input.activeGrantCount < 1) {
    throw new ValidationError(
      `Worker must have at least 1 active (non-revoked, non-expired) capability grant before entering 'active'`,
    );
  }
}
