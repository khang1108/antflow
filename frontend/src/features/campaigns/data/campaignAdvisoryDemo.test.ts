import { describe, expect, it } from 'vitest';
import { createAdvisorySample, DEMO_ADVISORY_REVIEW } from './campaignAdvisoryDemo';
import { DEMO_CAMPAIGNS } from './campaignDemo';
import { ADVISORY_SCENARIOS, type AdvisoryOutcome } from '../model/campaignModels';

const audit = DEMO_CAMPAIGNS[0];

describe('S4-01 advisory/impact presentation records', () => {
  it.each(['not_present', 'present_not_reachable', 'reachable_not_triggerable', 'exploitable'] as const)('stores canonical %s as data with evidence references', (outcome: AdvisoryOutcome) => {
    const record = createAdvisorySample(audit, outcome, `demo-${outcome}`);
    expect(record.advisory?.result).toMatchObject({ kind: 'outcome', outcome });
    expect(record.advisory?.stages.map((stage) => stage.id)).toEqual(['installed', 'reachable', 'triggerable', 'independently_exploitable']);
    expect(record.advisory?.stages.every((stage) => stage.reason.length > 0)).toBe(true);
    if (outcome !== 'exploitable') {
      expect(record.candidates).toEqual([]);
      expect(record.verifiers).toEqual([]);
      expect(record.findingIds).toBeUndefined();
      expect(record.incidentIds).toBeUndefined();
      expect(record.advisory?.result).toHaveProperty('vexRef');
    } else {
      expect(record.advisory?.result).toHaveProperty('verifierRunId', 'object-verifier');
    }
  });

  it('does not give infrastructure/budget/inconclusive/cancelled outcomes a negative VEX', () => {
    for (const scenario of ['infrastructure_error', 'budget_exhausted', 'inconclusive', 'cancelled', 'control-disproved'] as const) {
      const record = createAdvisorySample(audit, scenario, `demo-${scenario}`);
      expect(record.advisory?.result?.kind).not.toBe('outcome');
      expect(record.advisory?.result).not.toHaveProperty('outcome');
      expect(record.advisory?.result).not.toHaveProperty('vexRef');
      expect(record.incidentIds).toBeUndefined();
      expect(record.events.at(-1)?.detail).not.toContain('Candidate confirmed');
    }
    expect(createAdvisorySample(audit, 'cancelled', 'cancelled').status).toBe('Cancelled');
  });

  it('represents absent dependency evidence without inventing a proof', () => {
    const record = createAdvisorySample(audit, 'missing-dependency-evidence', 'missing-proof');
    expect(record.advisory?.stages[0]?.state).toBe('yes');
    expect(record.advisory?.stages[0]?.evidenceIds).toEqual([]);
  });

  it('distinguishes a measured sample zero from unknown monetary exposure and preserves provenance', () => {
    const facts = DEMO_ADVISORY_REVIEW.impact.facts;
    expect(facts[0]).toMatchObject({ value: 0, unit: 'responses', sampleSize: 10, sourceRef: 'demo-reachability-record' });
    expect(facts[0]?.method).toContain('Synthetic');
    expect(facts[0]?.conditions).toContain('not a claim of zero vulnerabilities');
    expect(facts[1]).toMatchObject({ value: null, dimension: 'money' });
    expect(DEMO_ADVISORY_REVIEW.impact.severity).toBeUndefined();
  });

  it('keeps all fixtures explicitly synthetic without rewriting the source Campaign', () => {
    const before = JSON.stringify(audit);
    for (const scenario of ADVISORY_SCENARIOS) {
      const record = createAdvisorySample(audit, scenario, `demo-${scenario}`);
      expect(record.advisory?.advisoryRef).toContain('DEMO-');
      expect(record.outcome).toContain('Demo');
      expect(record.events.every((event) => event.id.startsWith(`demo-${scenario}`))).toBe(true);
    }
    expect(JSON.stringify(audit)).toBe(before);
    expect(DEMO_CAMPAIGNS[1].advisory?.advisoryRef).toBe('DEMO-ADV-001');
  });
});
