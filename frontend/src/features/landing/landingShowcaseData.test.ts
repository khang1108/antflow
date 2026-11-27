import { describe, expect, it } from 'vitest';
import { DESK_BY_SLUG, SLUG_BY_ROLE_TITLE } from '@/features/office/state/placements';
import {
  FLEET_SIM_SCENARIOS,
  SHOWCASE_WORKERS,
  computeSimulationSnapshot,
} from './landingShowcaseData';

describe('landingShowcaseData', () => {
  describe('SHOWCASE_WORKERS', () => {
    it('contains all 8 core workers mapped 1-to-1 to DESK_BY_SLUG and SLUG_BY_ROLE_TITLE', () => {
      const expectedCount = Object.keys(DESK_BY_SLUG).length;
      expect(SHOWCASE_WORKERS).toHaveLength(expectedCount);
      expect(SHOWCASE_WORKERS).toHaveLength(8);

      const slugs = new Set<string>();
      const deskIds = new Set<string>();
      const roleTitles = new Set<string>();

      for (const worker of SHOWCASE_WORKERS) {
        expect(DESK_BY_SLUG[worker.slug]).toBe(worker.deskId);
        expect(SLUG_BY_ROLE_TITLE[worker.roleTitle]).toBe(worker.slug);
        expect(worker.tier === 'fast' || worker.tier === 'strong').toBe(true);
        expect(worker.roleTag.length).toBeGreaterThan(0);
        expect(worker.pod.length).toBeGreaterThan(0);
        expect(worker.iamScope.length).toBeGreaterThan(0);
        expect(worker.superpower.length).toBeGreaterThan(0);

        slugs.add(worker.slug);
        deskIds.add(worker.deskId);
        roleTitles.add(worker.roleTitle);
      }

      expect(slugs.size).toBe(8);
      expect(deskIds.size).toBe(8);
      expect(roleTitles.size).toBe(8);
      expect(SHOWCASE_WORKERS.filter((w) => w.featured)).toHaveLength(3);
    });

    it('uses neutral editorial copy without em-dashes or gradient/color decoration fields', () => {
      const forbiddenGradPattern = new RegExp(['grad', 'ient\\('].join(''));
      for (const worker of SHOWCASE_WORKERS) {
        const serialized = JSON.stringify(worker);
        expect(serialized).not.toContain('—');
        expect(serialized).not.toMatch(forbiddenGradPattern);
        expect(serialized).not.toContain('glowRgba');
        expect(serialized).not.toContain('foilGradient');
      }
    });
  });

  describe('FLEET_SIM_SCENARIOS and computeSimulationSnapshot', () => {
    it('defines 3 multi-repo scenarios covering the 3 registered targets cleanly', () => {
      expect(FLEET_SIM_SCENARIOS).toHaveLength(3);
      const ids = new Set(FLEET_SIM_SCENARIOS.map((s) => s.id));
      const focusRepos = new Set(FLEET_SIM_SCENARIOS.map((s) => s.focusRepo));
      const branches = new Set(FLEET_SIM_SCENARIOS.map((s) => s.worktreeBranch));
      expect(ids.size).toBe(3);
      expect(focusRepos).toEqual(
        new Set(['finledger-pay', 'superapp-mini-gateway', 'docflow-vault-py']),
      );
      expect(branches.size).toBe(3);

      const forbiddenGradPattern = new RegExp(['grad', 'ient\\('].join(''));
      for (const scenario of FLEET_SIM_SCENARIOS) {
        const serialized = JSON.stringify(scenario);
        expect(serialized).not.toContain('—');
        expect(serialized).not.toMatch(forbiddenGradPattern);
        expect(scenario.blastNodes.length).toBeGreaterThanOrEqual(3);
        expect(scenario.ruleSnippet.length).toBeGreaterThan(0);
      }
    });

    it('transitions deterministically across normal -> attacking -> contained for every scenario', () => {
      for (const scenario of FLEET_SIM_SCENARIOS) {
        const normal = computeSimulationSnapshot(scenario.id, 'normal');
        expect(normal.scenarioId).toBe(scenario.id);
        expect(normal.attackPassPct).toBe(0);
        expect(normal.legitBlocked).toBe(0);
        expect(normal.shieldActive).toBe(false);
        expect(normal.decoyPruned).toBe(true);

        const attacking = computeSimulationSnapshot(scenario.id, 'attacking');
        expect(attacking.scenarioId).toBe(scenario.id);
        expect(attacking.attackPassPct).toBe(100);
        expect(attacking.legitBlocked).toBe(0);
        expect(attacking.shieldActive).toBe(false);
        expect(attacking.decoyPruned).toBe(true);
        expect(attacking.statusText).toContain('Exploit proven in sandbox');

        const contained = computeSimulationSnapshot(scenario.id, 'contained');
        expect(contained.scenarioId).toBe(scenario.id);
        expect(contained.attackPassPct).toBe(0);
        expect(contained.legitBlocked).toBe(0);
        expect(contained.shieldActive).toBe(true);
        expect(contained.decoyPruned).toBe(true);
        expect(contained.oracleState).toContain('G1-G7 verified');
      }
    });

    it('falls back safely when given an unknown scenario id', () => {
      const fallback = computeSimulationSnapshot('non-existent-id', 'contained');
      expect(fallback.scenarioId).toBe('saga-race');
      expect(fallback.attackPassPct).toBe(0);
      expect(fallback.shieldActive).toBe(true);
    });
  });
});
