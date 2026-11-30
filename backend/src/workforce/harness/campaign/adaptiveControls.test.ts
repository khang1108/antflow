import { describe, expect, it } from 'vitest';
import type { CandidateControl } from '../../../contracts/campaign';
import { adaptiveControls } from './campaignTools';

const declared: CandidateControl[] = [
  { id: 'benign', description: 'benign payload', derivation: 'benign_replay' },
  { id: 'owner', description: 'owner swap', derivation: 'owner_principal' },
  { id: 'anon', description: 'drop credentials', derivation: 'anonymous_principal' },
  { id: 'seq', description: 'one at a time', derivation: 'sequential_replay' },
];

describe('adaptiveControls (open hunt)', () => {
  it('refuses a candidate no control can tell apart from normal use', () => {
    // No payload marker, no owner, no concurrency: only the anonymous control changes anything.
    const exploit = { id: 'x', description: 'x', requests: [{ method: 'GET' as const, path: '/a', headers: { Authorization: '{{principal:alice}}' } }] };
    expect(() => adaptiveControls(declared, exploit, undefined)).toThrow(/No control can show what causes this impact/);
  });

  it('keeps an owner swap as causation once an owner different from the attacker is named, and drops no-op controls', () => {
    const exploit = { id: 'x', description: 'x', requests: [{ method: 'GET' as const, path: '/a', headers: { Authorization: '{{principal:alice}}' } }] };
    expect(adaptiveControls(declared, exploit, 'bob').map((c) => c.derivation)).toEqual(['owner_principal', 'anonymous_principal']);
  });
});
