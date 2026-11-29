import { describe, expect, it } from 'vitest';
import {
  ENGAGEMENT_ROUNDS_PER_RUN,
  MAX_ENGAGEMENT_ROUNDS_PER_FINDING,
  findingStatusSchema,
} from '../../contracts/incident';
import { FINDING_TRANSITIONS } from '../incident/incidents.stateMachine';
import { findingsToEngage, nextRunFirstRound } from './05-engagement.step';

describe('engagement picks up exactly the findings a (re-)run may engage', () => {
  const all = findingStatusSchema.options.map((status, index) => ({ id: `fnd_${index}`, status }));

  it('re-engages escalated findings after a human re-run, and never verified/published/merged/rejected ones', () => {
    expect(findingsToEngage(all).map((finding) => finding.status).sort()).toEqual(['confirmed', 'escalated']);
  });

  it('every picked status may legally move to engaging', () => {
    for (const finding of findingsToEngage(all)) {
      expect(FINDING_TRANSITIONS[finding.status]).toContain('engaging');
    }
  });
});

describe('each human re-run grants one more run of rounds, up to a hard ceiling', () => {
  const rounds = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ roundNumber: i + 1, status: 'bypassed' as const, variantsTried: 0, winningVariantIds: [] }));

  it('a re-run continues numbering after the rounds already on record', () => {
    expect(nextRunFirstRound([])).toBe(1);
    expect(nextRunFirstRound(rounds(ENGAGEMENT_ROUNDS_PER_RUN))).toBe(ENGAGEMENT_ROUNDS_PER_RUN + 1);
  });

  it('never starts a run that would pass the per-finding ceiling', () => {
    for (let used = 0; used <= MAX_ENGAGEMENT_ROUNDS_PER_FINDING; used += 1) {
      const first = nextRunFirstRound(rounds(used));
      if (first !== null) expect(first + ENGAGEMENT_ROUNDS_PER_RUN - 1).toBeLessThanOrEqual(MAX_ENGAGEMENT_ROUNDS_PER_FINDING);
    }
    expect(nextRunFirstRound(rounds(MAX_ENGAGEMENT_ROUNDS_PER_FINDING))).toBeNull();
  });
});
