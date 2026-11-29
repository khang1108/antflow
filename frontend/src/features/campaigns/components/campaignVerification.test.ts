import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ArbiterEvidenceInspector } from './ArbiterEvidenceInspector';
import { DEMO_CAMPAIGNS } from '../data/campaignDemo';
import { confirmationDisplayIssue } from '../model/campaignVerification';
import { createDemoCampaignSource } from '../data/campaignSource';
import { createVerificationSample, VERIFICATION_SCENARIOS, type VerificationScenario } from '../data/campaignVerificationSamples';
import { projectCampaign } from '../model/campaignWorkspace';

const audit = DEMO_CAMPAIGNS[0];
const sample = (scenario: VerificationScenario) => createVerificationSample(audit, scenario, `sample-${scenario}`);
const inspect = (scenario: VerificationScenario) => {
  const record = sample(scenario);
  const snapshot = projectCampaign(record, null);
  return renderToStaticMarkup(createElement(ArbiterEvidenceInspector, { runs: snapshot.verifiers.filter((run) => run.candidateId === record.candidates?.[0]?.id), snapshot, tier: record.tier }));
};

describe('S3-06 deterministic recorded Arbiter display', () => {
  it.each(VERIFICATION_SCENARIOS.filter((scenario) => !['complete', 'red-authored', 'invariant-usable'].includes(scenario)))('%s is explicitly unverified despite a recorded confirmation claim', (scenario) => {
    const snapshot = projectCampaign(sample(scenario), null);
    expect(snapshot.confirmedCandidates).toEqual([]);
    const html = inspect(scenario);
    expect(html).toContain('Unverified recorded claim');
    expect(html).not.toContain('Recorded sample finding ref');
  });

  it('renders all clean/exploit/independent controls with instance and oracle provenance', () => {
    const html = inspect('complete');
    expect(html).toContain('Clean baseline');
    expect(html).toContain('After exploit');
    expect(html).toContain('Independent principal control');
    expect(html).toContain('demo-clean-reset-object');
    expect(html).toContain('api1-bola@demo-1');
    expect(html).toContain('Arbiter result: confirmed · Demo');
    expect(html).toContain('No real Incident has been created');
    expect(html).not.toContain('href=');
  });

  it('supports lower-confidence Red-authored and reviewed-usable invariant records without promoting missing review', () => {
    expect(projectCampaign(sample('red-authored'), null).confirmedCandidates).toHaveLength(1);
    expect(inspect('red-authored')).toContain('lower');
    expect(projectCampaign(sample('invariant-usable'), null).confirmedCandidates).toHaveLength(1);
    expect(inspect('invariant-not-reviewed')).toContain('not_reviewed');
    expect(inspect('invariant-rejected')).toContain('rejected');
  });

  it('requires every independent control to be false, not just one passing control', () => {
    const good = audit.verifiers?.[0];
    expect(good).toBeDefined();
    if (!good) return;
    const extra = { ...good, checks: [...good.checks, { id: 'additional-control', kind: 'control' as const, label: 'Another independent control', recordedAt: 6, outcome: 'true' as const, independent: true, evidenceIds: [] }] };
    expect(confirmationDisplayIssue(extra, 'T1')).toContain('controls');
    expect(confirmationDisplayIssue({ ...good, instance: 'exploration' }, 'T1')).toContain('Exploration');
    expect(confirmationDisplayIssue(good, 'T3')).toContain('analysis');
  });

  it('omits nested future checks/verdicts at an earlier cursor instead of only hiding the table', () => {
    const snapshot = projectCampaign(audit, 5);
    const html = renderToStaticMarkup(createElement(ArbiterEvidenceInspector, { runs: snapshot.verifiers.filter((run) => run.id === 'object-verifier'), snapshot, tier: 'T1' }));
    expect(html).toContain('Unavailable / not recorded');
    expect(html).not.toContain('Independent principal control');
    expect(html).not.toContain('demo-finding-object');
    expect(html).not.toContain('Arbiter result: confirmed');
  });

  it('adds isolated verification samples without rewriting any original history', () => {
    const source = createDemoCampaignSource();
    source.enable();
    const before = source.getSnapshot();
    source.addVerificationSample('failed-control');
    const after = source.getSnapshot();
    expect(before.campaigns).toHaveLength(3);
    expect(after.campaigns).toHaveLength(4);
    expect(after.campaigns[0]).toBe(before.campaigns[0]);
    expect(projectCampaign(after.campaigns.at(-1)!, null).confirmedCandidates).toEqual([]);
    source.setScenario('stale');
    source.addVerificationSample('complete');
    expect(source.getSnapshot().campaigns).toHaveLength(4);
  });
});
