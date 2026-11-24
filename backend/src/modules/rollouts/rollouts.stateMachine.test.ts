import { describe, expect, it } from 'vitest';
import { InvalidTransition } from '../incidents/incidents.stateMachine';
import type { RolloutStatus } from '../security-engine/contracts/incident';
import {
  ACTIVE_ROLLOUT_STATUSES,
  ROLLOUT_TRANSITIONS,
  TERMINAL_ROLLOUT_STATUSES,
  assertRolloutTransition,
} from './rollouts.stateMachine';

describe('P-1 — Rollout state machine', () => {
  it('matches the spec §5.2 rollout diagram edge-for-edge', () => {
    const specEdges: Record<RolloutStatus, readonly RolloutStatus[]> = {
      pending: ['starting', 'aborted'],
      starting: ['canary', 'rolled_back', 'aborted'],
      canary: ['promoted_provisional', 'rolled_back', 'aborted'],
      promoted_provisional: ['confirmed', 'rolled_back', 'expired'],
      confirmed: [],
      rolled_back: [],
      expired: [],
      aborted: [],
    };
    const states = Object.keys(specEdges) as RolloutStatus[];
    expect(new Set(Object.keys(ROLLOUT_TRANSITIONS))).toEqual(new Set(states));
    for (const from of states) {
      for (const to of states) {
        if (specEdges[from].includes(to)) {
          expect(assertRolloutTransition(from, to)).toBe(to);
        } else {
          expect(() => assertRolloutTransition(from, to)).toThrow(InvalidTransition);
        }
      }
    }
    expect(() => assertRolloutTransition('unknown', 'starting')).toThrow(InvalidTransition);
  });

  it('never lets a rolled_back rollout return to canary, and terminal states have no exits', () => {
    expect(() => assertRolloutTransition('rolled_back', 'canary')).toThrow(InvalidTransition);
    expect([...TERMINAL_ROLLOUT_STATUSES].sort()).toEqual(['aborted', 'confirmed', 'expired', 'rolled_back']);
    for (const terminal of TERMINAL_ROLLOUT_STATUSES) {
      expect(ROLLOUT_TRANSITIONS[terminal]).toEqual([]);
      expect(ACTIVE_ROLLOUT_STATUSES.has(terminal)).toBe(false);
    }
  });
});
