import { describe, expect, it } from 'vitest';
import {
  InvalidStateTransitionError,
  transitionApprovalState,
  transitionAssignmentState,
  transitionSessionStatus,
  transitionWorkerLifecycle,
} from './transitions';

describe('Domain state machines', () => {
  it('enforces explicit worker qualification before activation', () => {
    expect(() => transitionWorkerLifecycle('draft', 'active')).toThrow(
      InvalidStateTransitionError,
    );
    expect(transitionWorkerLifecycle('draft', 'qualifying')).toBe('qualifying');
    expect(transitionWorkerLifecycle('qualifying', 'active')).toBe('active');
    expect(transitionWorkerLifecycle('active', 'suspended')).toBe('suspended');
    expect(transitionWorkerLifecycle('suspended', 'active')).toBe('active');
    expect(() => transitionWorkerLifecycle('retired', 'active')).toThrow(
      InvalidStateTransitionError,
    );
  });

  it('enforces assignment lifecycle and recovery paths', () => {
    expect(transitionAssignmentState('backlog', 'running')).toBe('running');
    expect(transitionAssignmentState('running', 'blocked')).toBe('blocked');
    expect(transitionAssignmentState('blocked', 'running')).toBe('running');
    expect(() => transitionAssignmentState('done', 'running')).toThrow(
      InvalidStateTransitionError,
    );
  });

  it('enforces session approval pause and resume', () => {
    expect(transitionSessionStatus('queued', 'running')).toBe('running');
    expect(transitionSessionStatus('running', 'awaiting_approval')).toBe(
      'awaiting_approval',
    );
    expect(transitionSessionStatus('awaiting_approval', 'running')).toBe('running');
    expect(() => transitionSessionStatus('completed', 'running')).toThrow(
      InvalidStateTransitionError,
    );
  });

  it('enforces single-use approval consumption and terminal states', () => {
    expect(transitionApprovalState('pending', 'approved')).toBe('approved');
    expect(transitionApprovalState('approved', 'consumed')).toBe('consumed');
    expect(() => transitionApprovalState('consumed', 'approved')).toThrow(
      InvalidStateTransitionError,
    );
    expect(() => transitionApprovalState('rejected', 'approved')).toThrow(
      InvalidStateTransitionError,
    );
  });
});
