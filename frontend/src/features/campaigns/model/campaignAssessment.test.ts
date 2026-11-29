import { describe, expect, it } from 'vitest';
import { DEMO_CAMPAIGNS } from '../data/campaignDemo';
import { projectCampaign } from './campaignWorkspace';
import { createAdvisorySample } from '../data/campaignAdvisoryDemo';
import { describeAdvisory, displayImpactValue } from './campaignAssessment';

const advisory = DEMO_CAMPAIGNS[1];

describe('advisory/impact cursor projection', () => {
  it('preserves zero, unknown and monetary provenance without numeric extrapolation', () => {
    const fact = advisory.impact!.facts[0]!;
    expect(displayImpactValue(fact)).toBe('0');
    expect(displayImpactValue({ ...fact, value: null })).toBe('Unavailable');
    expect(displayImpactValue({ ...fact, dimension: 'money', value: 100, unit: undefined })).toContain('incomplete monetary provenance');
    expect(displayImpactValue({ ...fact, dimension: 'money', value: 100, unit: 'VND' })).toBe('100');
  });
  it('only displays supported canonical classifications and never treats failures as negative VEX', () => {
    const base = DEMO_CAMPAIGNS[0];
    for (const outcome of ['not_present', 'present_not_reachable', 'reachable_not_triggerable', 'exploitable'] as const) {
      const record = createAdvisorySample(base, outcome, `case-${outcome}`);
      expect(describeAdvisory(projectCampaign(record, null), record.tier).kind).toBe(outcome === 'exploitable' ? 'exploitable' : 'vex');
    }
    for (const kind of ['budget_exhausted', 'infrastructure_error', 'inconclusive'] as const) {
      const record = createAdvisorySample(base, kind, `case-${kind}`);
      const result = describeAdvisory(projectCampaign(record, null), record.tier);
      expect(result.kind).toBe(kind);
      expect(result.outcome).toBeUndefined();
    }
    const missing = createAdvisorySample(base, 'missing-dependency-evidence', 'missing');
    expect(describeAdvisory(projectCampaign(missing, null), missing.tier).kind).toBe('unsupported');
    const unverified = { ...createAdvisorySample(base, 'exploitable', 'invalid'), verifiers: [] };
    expect(describeAdvisory(projectCampaign(unverified, null), unverified.tier).kind).toBe('unsupported');
  });
  it('omits later stages/result/impact and uses data rather than the Campaign ID', () => {
    const early = projectCampaign({ ...advisory, id: 'renamed' }, 0);
    expect(early.advisory?.stages).toEqual([]);
    expect(early.advisory?.result).toBeUndefined();
    expect(early.impact?.facts).toEqual([]);
    expect(projectCampaign({ ...advisory, id: 'renamed' }, 2).advisory?.result).toMatchObject({ kind: 'outcome', outcome: 'present_not_reachable' });
  });

  it('keeps latest visible fact revisions without rewriting a past zero or exposing severity', () => {
    const first = advisory.impact!.facts[0]!;
    const record = { ...advisory, events: [...advisory.events, ...advisory.events], impact: { ...advisory.impact!, facts: [first, { ...first, recordedAt: 5, value: 4 }], severity: { recordedAt: 5, label: 'medium' as const, rationale: 'Demo supplied classification', sourceRef: 'demo-source' } } };
    expect(projectCampaign(record, 2).impact?.facts[0]?.value).toBe(0);
    expect(projectCampaign(record, 2).impact?.severity).toBeUndefined();
    expect(projectCampaign(record, 5).impact?.facts[0]?.value).toBe(4);
  });

  it('does not invent an assessment when no source metadata is supplied', () => {
    expect(projectCampaign(DEMO_CAMPAIGNS[0], null).advisory).toBeNull();
    expect(projectCampaign({ ...advisory, advisory: undefined, impact: undefined }, null)).toMatchObject({ advisory: null, impact: null });
  });
});
