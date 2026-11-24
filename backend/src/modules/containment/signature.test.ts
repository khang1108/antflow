import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { variantRequestSchema, variantScenarioSchema, type VariantScenario } from '../security-engine/contracts/incident';
import { loadPublicVariants, mutateExploit } from '../security-engine/variants';
import { compileRules, matchRules } from '../../gateway/ruleEngine';
import { deriveSignatureRule, SignatureUnavailableError, variantRequestToView } from './signature';

const here = dirname(fileURLToPath(import.meta.url));
const legit = z
  .object({ requests: z.array(variantRequestSchema) })
  .parse(JSON.parse(readFileSync(join(here, '..', '..', '..', 'fixtures', 'traffic', 'legit-samples.json'), 'utf8')));
const heldOutDir = join(here, '..', 'security-engine', 'variants', 'prototype_pollution', 'held_out');
const heldOut = readdirSync(heldOutDir).map((f) => variantScenarioSchema.parse(JSON.parse(readFileSync(join(heldOutDir, f), 'utf8'))));

const publicVariants = loadPublicVariants('prototype_pollution');
const demoExploit: VariantScenario = {
  id: 'red-round0',
  description: 'Demo exploit: __proto__ in the preferences body',
  requests: [
    { method: 'PATCH', path: '/me/preferences', headers: { 'content-type': 'application/json' }, body: '{"__proto__":{"isPremium":true}}' },
    { method: 'GET', path: '/me/limits' },
  ],
};

function pollutionRequests(scenario: VariantScenario) {
  // The benign warm-up request in a multi-step variant is not the attack.
  return scenario.requests.filter((r) => /proto|constructor|\\u00/i.test(JSON.stringify(r)));
}

describe('P-6 deriveSignatureRule', () => {
  const rule = deriveSignatureRule({ exploit: demoExploit, publicVariants, vulnClass: 'prototype_pollution' });
  const compiled = compileRules([rule]);
  const blocked = (s: VariantScenario) => pollutionRequests(s).every((r) => matchRules(compiled, variantRequestToView(r)) !== null);

  it('targets the exploited path for any method', () => {
    expect(rule.path).toBe('/me/preferences');
    expect(rule.method).toBeNull();
    expect(rule.kind).toBe('block_signature');
  });

  it('blocks the original exploit and every public variant', () => {
    expect(blocked(demoExploit)).toBe(true);
    for (const variant of publicVariants) expect(blocked(variant), variant.id).toBe(true);
  });

  it('also blocks the deterministic mutations and held-out variants (body, query, header, unicode)', () => {
    for (const variant of [...mutateExploit(demoExploit, 'prototype_pollution'), ...heldOut]) {
      expect(blocked(variant), variant.id).toBe(true);
    }
  });

  it('does not block any legitimate sample', () => {
    for (const request of legit.requests) {
      expect(matchRules(compiled, variantRequestToView(request)), `${request.method} ${request.path} ${String(request.body ?? '')}`).toBeNull();
    }
  });

  it('refuses classes without a deterministic signature', () => {
    expect(() => deriveSignatureRule({ exploit: demoExploit, publicVariants: [], vulnClass: 'auth_bypass' })).toThrow(SignatureUnavailableError);
  });
});
