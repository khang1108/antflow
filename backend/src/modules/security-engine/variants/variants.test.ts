import { describe, expect, it } from 'vitest';
import type { VariantScenario } from '../contracts/incident';
import { reviewVariantScenario } from '../workforce/arbiter';
import { loadHeldOutVariants, loadPublicVariants, mutateExploit } from './index';
import { hashScenarioRequests } from './mutators/prototypePollution';

const DEMO_EXPLOIT: VariantScenario = {
  id: 'demo-exploit',
  description: 'Round 0 exploit against minibank-mobile',
  requests: [
    {
      method: 'PATCH',
      path: '/me/preferences',
      headers: { 'content-type': 'application/json' },
      body: '{"__proto__":{"isPremium":true}}',
    },
  ],
};

describe('seeded variants', () => {
  it('every public and held-out scenario passes reviewVariantScenario', () => {
    const publicVariants = loadPublicVariants('prototype_pollution');
    const heldOut = loadHeldOutVariants('prototype_pollution');
    expect(publicVariants.length).toBeGreaterThanOrEqual(4);
    expect(heldOut.length).toBeGreaterThanOrEqual(3);
    for (const scenario of [...publicVariants, ...heldOut]) {
      expect(reviewVariantScenario(scenario), scenario.id).toMatchObject({ ok: true });
    }
    const ids = [...publicVariants, ...heldOut].map((scenario) => scenario.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('mutator yields at least four distinct-hash, reviewable variants from the demo exploit', () => {
    const variants = mutateExploit(DEMO_EXPLOIT, 'prototype_pollution');
    const hashes = variants.map(hashScenarioRequests);
    expect(new Set(hashes).size).toBe(hashes.length);
    expect(hashes).not.toContain(hashScenarioRequests(DEMO_EXPLOIT));
    expect(variants.length).toBeGreaterThanOrEqual(4);
    for (const variant of variants) {
      expect(reviewVariantScenario(variant), variant.id).toMatchObject({ ok: true });
    }
    expect(mutateExploit(DEMO_EXPLOIT, 'prototype_pollution')).toEqual(variants);
  });
});
