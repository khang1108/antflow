import { describe, expect, it } from 'vitest';
import {
  getAllowedIncidentTransitions,
  InvalidStateTransitionError,
  transitionIncidentStatus,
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

  it('enforces staging canary incident transitions and blocks rolling_out -> resolved', () => {
    expect(transitionIncidentStatus('received', 'triaging')).toBe('triaging');
    expect(transitionIncidentStatus('triaging', 'exploiting')).toBe('exploiting');
    expect(transitionIncidentStatus('exploiting', 'contained_remediating')).toBe(
      'contained_remediating',
    );
    expect(transitionIncidentStatus('contained_remediating', 'rolling_out')).toBe('rolling_out');
    expect(transitionIncidentStatus('rolling_out', 'contained_remediating')).toBe(
      'contained_remediating',
    );
    expect(() => transitionIncidentStatus('rolling_out', 'resolved')).toThrow(
      InvalidStateTransitionError,
    );
    expect(getAllowedIncidentTransitions('resolved')).toEqual([]);
  });
});
