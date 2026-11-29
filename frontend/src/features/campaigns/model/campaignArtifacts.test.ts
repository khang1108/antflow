import { describe, expect, it } from 'vitest';
import { DEMO_CAMPAIGNS } from '../data/campaignDemo';
import { createRemediationSample } from '../data/campaignRemediationDemo';
import { projectRemediationArtifact, verifiedFixDisplayIssue } from './campaignArtifacts';
import { INITIAL_CAMPAIGN_WORKSPACE, projectCampaign } from './campaignWorkspace';
import { deriveCampaignFocus, eventMatchesFocus } from './campaignFocus';

const sample = () => createRemediationSample(DEMO_CAMPAIGNS[0], 'demo-artifact-case');
describe('public remediation artifact presentation', () => {
  it('requires a supplied exact-patch Trust verdict, all seven gates and functional regression', () => {
    const record = sample();
    const early = projectCampaign(record, 8).remediation[0]!;
    expect(early.artifacts.find((artifact) => artifact.kind === 'trust_report')?.trust).toBeUndefined();
    expect(verifiedFixDisplayIssue(early)).not.toBeNull();
    const live = projectCampaign(record, null).remediation;
    expect(verifiedFixDisplayIssue(live[0]!)).toBeNull();
    expect(verifiedFixDisplayIssue(live[1]!)).not.toBeNull();
    const incomplete = { ...live[0]!, artifacts: live[0]!.artifacts.map((artifact) => artifact.trust ? { ...artifact, trust: { ...artifact.trust, gates: artifact.trust.gates.filter((gate) => gate.id !== 'G7') } } : artifact) };
    expect(verifiedFixDisplayIssue(incomplete)).not.toBeNull();
    const mismatch = { ...live[0]!, artifacts: live[0]!.artifacts.map((artifact) => artifact.regression ? { ...artifact, regression: { ...artifact.regression, patchRef: 'other-patch' } } : artifact) };
    expect(verifiedFixDisplayIssue(mismatch)).not.toBeNull();
  });
  it('allowlists public payloads and strips private extra fields/G3 details', () => {
    const artifact = sample().remediation![0]!.artifacts.find((item) => item.trust)!;
    const unsafe = { ...artifact, privateVariants: 'private-marker', trust: { ...artifact.trust!, gates: artifact.trust!.gates.map((gate) => ({ ...gate, detail: gate.id === 'G3' ? 'private-marker' : gate.detail })) } };
    expect(JSON.stringify(projectRemediationArtifact(unsafe, 10))).not.toContain('private-marker');
    expect(projectRemediationArtifact(unsafe, 9).trust).toBeUndefined();
  });
  it('keeps artifact focus scoped to its branch and explicit handoffs without future fallback', () => {
    const record = sample(); const live = projectCampaign(record, null);
    const state = { ...INITIAL_CAMPAIGN_WORKSPACE, focusedArtifactId: 'demo-diff-a' };
    const focus = deriveCampaignFocus(live, state)!;
    expect(focus.kind).toBe('artifact');
    expect(focus.candidateIds).toEqual([record.remediation![0]!.candidateId]);
    expect(eventMatchesFocus(live.events[8]!, focus)).toBe(true);
    expect(eventMatchesFocus(live.events[9]!, focus)).toBe(false);
    expect(deriveCampaignFocus(projectCampaign(record, 7), state)?.available).toBe(false);
  });
});
