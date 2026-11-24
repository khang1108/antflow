import { describe, expect, it } from 'vitest';
import { createProbeTokenSigner, derivePrincipalKey, pickVariant } from './trafficSplit';

const keys = Array.from({ length: 10_000 }, (_, i) => derivePrincipalKey('salt-1', `Bearer user-${i}`, '10.0.0.1'));

describe('P-5 pickVariant', () => {
  it('is sticky for the same key and weight', () => {
    for (const key of keys.slice(0, 200)) {
      expect(pickVariant(key, 25)).toBe(pickVariant(key, 25));
    }
  });

  it('weight 0 is always stable and weight 100 is always candidate', () => {
    expect(keys.every((k) => pickVariant(k, 0) === 'stable')).toBe(true);
    expect(keys.every((k) => pickVariant(k, 100) === 'candidate')).toBe(true);
  });

  it.each([5, 25, 50])('routes ~%i%% of 10,000 keys to candidate (±2 points)', (weight) => {
    const share = (keys.filter((k) => pickVariant(k, weight) === 'candidate').length / keys.length) * 100;
    expect(Math.abs(share - weight)).toBeLessThanOrEqual(2);
  });

  it('keeps candidate principals on candidate when the weight increases', () => {
    for (const key of keys.slice(0, 2000)) {
      if (pickVariant(key, 5) === 'candidate') expect(pickVariant(key, 25)).toBe('candidate');
    }
  });

  it('falls back to IP when there is no authorization header and salts per rollout', () => {
    expect(derivePrincipalKey('s', undefined, '1.2.3.4')).toBe(derivePrincipalKey('s', '', '1.2.3.4'));
    expect(derivePrincipalKey('s', undefined, '1.2.3.4')).not.toBe(derivePrincipalKey('s2', undefined, '1.2.3.4'));
  });
});

describe('P-5 probe token', () => {
  const now = 1_700_000_000_000;

  it('accepts a fresh token for its own rollout', () => {
    const signer = createProbeTokenSigner();
    expect(signer.verify(signer.issue('ro_1', now), 'ro_1', now + 1000)).toBe(true);
  });

  it('rejects tampered, expired, other-rollout and revoked tokens', () => {
    const signer = createProbeTokenSigner();
    const token = signer.issue('ro_1', now, 60_000);
    signer.issue('ro_2', now);
    const [body, sig = ''] = token.split('.');
    const flipped = `${body}.${sig.startsWith('A') ? 'B' : 'A'}${sig.slice(1)}`;
    expect(signer.verify(flipped, 'ro_1', now)).toBe(false);
    expect(signer.verify('garbage', 'ro_1', now)).toBe(false);
    expect(signer.verify(token, 'ro_1', now + 60_000)).toBe(false);
    expect(signer.verify(token, 'ro_2', now)).toBe(false);
    signer.revoke('ro_1');
    expect(signer.verify(token, 'ro_1', now)).toBe(false);
  });
});
