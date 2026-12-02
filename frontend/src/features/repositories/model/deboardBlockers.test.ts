

import { describe, expect, it } from 'vitest';

import {
  formatDeboardBlockers
} from '@/features/repositories/repositories.utils';

describe('repositories.utils & CI/CD pipeline contracts', () => {

  it('formats non-zero deboard blockers in human-readable form', () => {
    const formatted = formatDeboardBlockers({
      activeRollouts: 1,
      activeContainments: 0,
      runningAudits: 2,
      inFlightIncidents: 0,
    });
    expect(formatted).toEqual([
      { key: 'activeRollouts', label: 'Active staging canary rollout(s)', count: 1 },
      { key: 'runningAudits', label: 'Running security audit(s)', count: 2 },
    ]);
  });
});
