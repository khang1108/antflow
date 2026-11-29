import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { vulnClassSchema, type VariantScenario } from '../../../../engine/contracts/incident';
import { reviewVariantScenario } from '../arbiter';
import { loadHeldOutVariants } from './heldOut';
import { loadPublicVariants, mutateExploit } from './index';
import { hashScenarioRequests } from './mutators/prototypePollution';

const VARIANT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'prototype_pollution');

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

/** Reads every *.json in the folder from disk; each must parse and pass the arbiter review. */
function scanFolder(folder: 'public' | 'held_out'): VariantScenario[] {
  const dir = path.join(VARIANT_DIR, folder);
  const files = readdirSync(dir).filter((name) => name.endsWith('.json'));
  return files.map((file) => {
    const review = reviewVariantScenario(JSON.parse(readFileSync(path.join(dir, file), 'utf-8')));
    if (!review.ok) throw new Error(`${folder}/${file} rejected: ${review.reason}`);
    return review.scenario;
  });
}

const ids = (scenarios: VariantScenario[]): string[] => scenarios.map((s) => s.id).sort();

describe('seeded variants', () => {
  it('every JSON file passes review and the loaders return exactly the files on disk', () => {
    const onDiskPublic = scanFolder('public');
    const onDiskHeldOut = scanFolder('held_out');
    expect(onDiskPublic.length).toBeGreaterThanOrEqual(4);
    expect(onDiskHeldOut.length).toBeGreaterThanOrEqual(3);

    const loadedPublic = loadPublicVariants('prototype_pollution');
    const loadedHeldOut = loadHeldOutVariants('prototype_pollution');
    expect(ids(loadedPublic)).toEqual(ids(onDiskPublic));
    expect(ids(loadedHeldOut)).toEqual(ids(onDiskHeldOut));

    const publicIds = new Set(ids(loadedPublic));
    for (const id of ids(loadedHeldOut)) expect(publicIds.has(id), id).toBe(false);
    expect(new Set([...ids(loadedPublic), ...ids(loadedHeldOut)]).size).toBe(
      loadedPublic.length + loadedHeldOut.length,
    );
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

  it('loadHeldOutVariants generates dynamic blind variants on arbitrary SaaS routes across every VulnClass', () => {
    const arbitrarySaaSExploit: VariantScenario = {
      id: 'saas-workspace-import',
      description: 'Confirmed exploit against arbitrary SaaS workspace import endpoint',
      requests: [
        {
          method: 'POST',
          path: '/api/v2/SaaS/workspaces/import',
          headers: { 'content-type': 'application/json' },
          body: '{"workspaceName":"core-team","webhookUrl":"http://127.0.0.1:8080/internal","entryPath":"../../config.json","quota":10,"__proto__":{"role":"owner"}}',
        },
      ],
    };

    const origHash = hashScenarioRequests(arbitrarySaaSExploit);
    for (const vulnClass of vulnClassSchema.options) {
      const variants = loadHeldOutVariants(vulnClass, arbitrarySaaSExploit);
      expect(variants.length, vulnClass).toBeGreaterThanOrEqual(5);
      expect(variants.some((v) => v.id.startsWith('g3-blind-')), vulnClass).toBe(true);
      expect(JSON.stringify(variants), vulnClass).not.toContain('/me/preferences');

      const hashes = variants.map(hashScenarioRequests);
      expect(new Set(hashes).size, vulnClass).toBe(hashes.length);
      expect(hashes, vulnClass).not.toContain(origHash);

      for (const variant of variants) {
        expect(reviewVariantScenario(variant), `${vulnClass}:${variant.id}`).toMatchObject({ ok: true });
        const canonicalPath = variant.requests[0]?.path.replace(/\/+/g, '/').replace(/^\/\.\//, '/');
        expect(canonicalPath, `${vulnClass}:${variant.id}`).toBe('/api/v2/SaaS/workspaces/import');
      }
    }
  });
});
