import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../../core/errors';
import type { VariantScenario } from '../../../contracts/incident';
import type { CandidateControl } from '../../../contracts/campaign';
import { deriveControlScenario, deriveControlScenarios } from './controlDerivation';

const exploit: VariantScenario = {
  id: 'exploit-1',
  description: 'BOLA exploit',
  requests: [{ method: 'GET', path: '/wallets/b', headers: { Authorization: 'Bearer attacker-token' } }],
};

describe('deriveControlScenario', () => {
  it('owner_principal swaps in the owner auth headers without touching the rest of the request', () => {
    const control: CandidateControl = { id: 'c1', description: 'owner', derivation: 'owner_principal' };
    const derived = deriveControlScenario(control, exploit, {
      ownerAuthHeaders: { Authorization: 'Bearer owner-token' },
    });
    expect(derived.requests[0]?.headers?.Authorization).toBe('Bearer owner-token');
    expect(derived.requests[0]?.path).toBe('/wallets/b');
    expect(derived.id).not.toBe(exploit.id);
  });

  it('owner_principal throws without an owner auth header context', () => {
    const control: CandidateControl = { id: 'c1', description: 'owner', derivation: 'owner_principal' };
    expect(() => deriveControlScenario(control, exploit)).toThrow(ValidationError);
  });

  it('anonymous_principal strips credential-shaped headers', () => {
    const control: CandidateControl = { id: 'c2', description: 'anon', derivation: 'anonymous_principal' };
    const derived = deriveControlScenario(control, exploit);
    expect(derived.requests[0]?.headers).toBeUndefined();
  });

  it('sequential_replay keeps the copy count but removes the overlap', () => {
    const concurrentExploit: VariantScenario = {
      ...exploit,
      requests: [{ method: 'POST', path: '/compensate', concurrency: 8 }],
    };
    const control: CandidateControl = { id: 'c3', description: 'sequential', derivation: 'sequential_replay' };
    const derived = deriveControlScenario(control, concurrentExploit);
    expect(derived.requests[0]).toMatchObject({ concurrency: 8, sequential: true });
  });

  it('benign_replay neutralizes every payload value but keeps route, principal and chained ids', () => {
    const payloadExploit: VariantScenario = {
      id: 'pp-1',
      description: 'prototype pollution',
      requests: [
        {
          method: 'POST',
          path: '/files/..%2f..%2fetc/passwd?q=1',
          headers: { Authorization: 'Bearer t' },
          query: { sort: "id; DROP TABLE x", ref: '{{txId}}' },
          body: { __proto__: { isAdmin: true }, name: '<script>', nested: [{ v: "' OR 1=1" }] },
        },
      ],
    };
    const control: CandidateControl = { id: 'c4', description: 'benign', derivation: 'benign_replay' };
    const [request] = deriveControlScenario(control, payloadExploit).requests;
    expect(request?.headers).toEqual({ Authorization: 'Bearer t' });
    expect(request?.path).toBe('/files/antflow-benign/passwd?q=antflow-benign');
    expect(request?.query).toEqual({ sort: 'antflow-benign', ref: '{{txId}}' });
    expect(JSON.stringify(request?.body)).not.toMatch(/__proto__|script|OR 1=1|isAdmin":true/);
  });

  it('custom runs the candidate-supplied scenario as-is', () => {
    const customScenario: VariantScenario = {
      id: 'custom-1',
      description: 'a hand-written control',
      requests: [{ method: 'GET', path: '/health' }],
    };
    const control: CandidateControl = {
      id: 'c4',
      description: 'custom',
      derivation: 'custom',
      scenario: customScenario,
    };
    expect(deriveControlScenario(control, exploit)).toBe(customScenario);
  });

  it('custom without a scenario throws', () => {
    const control: CandidateControl = { id: 'c5', description: 'custom', derivation: 'custom' };
    expect(() => deriveControlScenario(control, exploit)).toThrow(ValidationError);
  });

  it('deriveControlScenarios rejects an empty control list', () => {
    expect(() => deriveControlScenarios([], exploit)).toThrow(ValidationError);
  });
});
