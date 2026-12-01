import { describe, expect, it } from 'vitest';
import { enforceRulesOfEngagement } from '../workflow/campaign/targetCampaign';
import { RoeRateLimiter, roeViolation, routeMatches, rulesOfEngagementSchema } from './rulesOfEngagement';

const rules = (over: Record<string, unknown> = {}) => rulesOfEngagementSchema.parse(over);

describe('rules of engagement (design §10 row 2): enforced in code before anything is sent', () => {
  it('matches method, single-segment params and trailing ** ; ignores the query string', () => {
    expect(routeMatches('GET /users/:id', 'get', '/users/42?x=1')).toBe(true);
    expect(routeMatches('GET /users/:id', 'POST', '/users/42')).toBe(false);
    expect(routeMatches('/admin/**', 'DELETE', '/admin')).toBe(true);
    expect(routeMatches('/admin/**', 'DELETE', '/admin/users/1')).toBe(true);
    expect(routeMatches('/admin/*', 'GET', '/admin/users/1')).toBe(false);
    expect(routeMatches('/admin/**', 'GET', '/administrator')).toBe(false);
  });

  it('out of scope always wins over in scope; an in-scope list excludes everything else', () => {
    const r = rules({ inScope: ['/api/**'], outOfScope: ['POST /api/payouts/**'] });
    expect(roeViolation(r, [{ method: 'GET', path: '/api/users/1' }])).toBeNull();
    expect(roeViolation(r, [{ method: 'POST', path: '/api/payouts/7' }])).toMatch(/out of scope/);
    expect(roeViolation(r, [{ method: 'GET', path: '/internal/metrics' }])).toMatch(/not in the target's in-scope/);
  });

  it('caps burst width and requests per call by intensity, counting concurrency copies', () => {
    const low = rules({ intensity: 'low' });
    expect(roeViolation(low, [{ method: 'POST', path: '/x', concurrency: 3 }])).toMatch(/concurrency 3/);
    expect(roeViolation(low, Array.from({ length: 11 }, () => ({ method: 'GET', path: '/x' })))).toMatch(/11 requests/);
  });

  it('rate-limits per member in a sliding minute, and refuses the whole call on any member violation', () => {
    let now = 0;
    const limiter = new RoeRateLimiter(() => now);
    const r = rules({ rateLimitPerMinute: 3 });
    expect(limiter.take('a', r, 3)).toBeNull();
    expect(limiter.take('a', r, 1)).toMatch(/rate limit/);
    now = 61_000;
    expect(limiter.take('a', r, 1)).toBeNull();

    const rt = { roe: new Map([['edge', rules()], ['ledger', rules({ outOfScope: ['/**'] })]]), roeLimiter: new RoeRateLimiter(() => 0) };
    expect(() => enforceRulesOfEngagement(rt, 'edge', [{ method: 'GET', path: '/ok' }, { method: 'GET', path: '/x', service: 'ledger' }])).toThrow(
      /out of scope/,
    );
  });
});
