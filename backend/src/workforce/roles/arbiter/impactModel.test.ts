import { describe, expect, it } from 'vitest';
import type { ImpactFacts } from '../../../contracts/judge';
import { detectSensitiveFieldClasses } from '../../../engine/guardrails/secretRedactor';
import { assessImpact } from './impactModel';

const ORDER = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
const facts = (over: Partial<ImpactFacts> = {}): ImpactFacts => ({
  authRequired: true,
  exposedFieldClasses: [],
  affectedRoutes: [],
  affectedServices: [],
  enables: [],
  ...over,
});

describe('impactModel (design §8: severity from measured facts, never from a model)', () => {
  it('is a pure function of the facts: same facts, same severity and reasons', () => {
    const input = { facts: facts({ moneyDeltaPerRequest: 50_000, successes: 7, attempts: 20 }), entryExposure: 'public' as const };
    expect(assessImpact(input)).toEqual(assessImpact(input));
    expect(assessImpact(input).reasons.length).toBeGreaterThan(0);
  });

  it('never ranks an internal entry above the same flaw on a public entry, nor auth-required above unauthenticated', () => {
    const variants: ImpactFacts[] = [
      facts(),
      facts({ moneyDeltaPerRequest: 1 }),
      facts({ exposedFieldClasses: ['credential'], affectedServices: ['a', 'b'] }),
      facts({ successes: 1, attempts: 20, enables: ['withdrawal'] }),
    ];
    for (const f of variants) {
      const pub = ORDER.indexOf(assessImpact({ facts: f, entryExposure: 'public' }).severity);
      const internal = ORDER.indexOf(assessImpact({ facts: f, entryExposure: 'internal' }).severity);
      expect(internal).toBeLessThanOrEqual(pub);
      const noAuth = ORDER.indexOf(assessImpact({ facts: { ...f, authRequired: false }, entryExposure: 'public' }).severity);
      expect(pub).toBeLessThanOrEqual(noAuth);
    }
  });

  it('measures exposed classes from recorded responses, including redaction markers', () => {
    const quiet = assessImpact({ facts: facts(), entryExposure: 'internal' });
    const leaked = assessImpact({
      facts: facts(),
      entryExposure: 'internal',
      recordedResponses: ['{"owner":"u2","cardNumber":"4111 1111 1111 1111","token":"[REDACTED_JWT]"}'],
    });
    expect(leaked.exposedFieldClasses).toEqual(expect.arrayContaining(['payment_card', 'credential']));
    expect(ORDER.indexOf(leaked.severity)).toBeGreaterThan(ORDER.indexOf(quiet.severity));
    expect(detectSensitiveFieldClasses('4111 1111 1111 1112')).not.toContain('payment_card'); // fails Luhn
  });
});
