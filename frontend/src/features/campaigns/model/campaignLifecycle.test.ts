import { describe, expect, it } from 'vitest';
import { DEMO_CAMPAIGNS } from '../data/campaignDemo';
import { createLifecycleSample } from '../data/campaignLifecycleDemo';
import { projectCampaign } from './campaignWorkspace';
import { verifiedFixDisplayIssue } from './campaignArtifacts';
import { branchLifecycleEntries, safeRecordedPrUrl } from './campaignLifecycle';

describe('independent remediation lifecycle history', () => {
  it('keeps rejection/expiry/retry and staging rollback cursor-safe without rewriting discovery', () => {
    const sample = createLifecycleSample(DEMO_CAMPAIGNS[0], 'demo-lifecycle-case');
    const before = projectCampaign(sample, 10).remediation;
    expect(before[0]?.approvals.at(-1)?.status).toBe('pending');
    expect(before[1]?.canary).toEqual([]);
    const retry = projectCampaign(sample, 12).remediation;
    expect(verifiedFixDisplayIssue(retry[1]!)).toBeNull();
    const live = projectCampaign(sample, null).remediation;
    expect(live[0]?.approvals.map((approval) => approval.status)).toEqual(['pending', 'rejected', 'pending', 'expired', 'pending']);
    expect(live[1]?.updates.at(-1)?.state).toBe('reverted');
    expect(live[1]?.canary?.at(-1)?.environment).toBe('staging');
    expect(verifiedFixDisplayIssue(live[0]!)).toBeNull();
    expect(verifiedFixDisplayIssue(live[1]!)).not.toBeNull();
    expect(branchLifecycleEntries(live[0]!).some((entry) => entry.label.includes('expired'))).toBe(true);
    expect(sample.status).toBe('Completed');
  });
  it('never generates a PR URL or accepts a demo/unsafe publication URL', () => {
    expect(safeRecordedPrUrl(undefined)).toBeNull();
    expect(safeRecordedPrUrl({ recordedAt: 0, state: 'draft', source: 'demo' })).toBeNull();
    expect(safeRecordedPrUrl({ recordedAt: 0, state: 'draft', source: 'server', url: 'javascript:alert(1)' })).toBeNull();
    const sample = createLifecycleSample(DEMO_CAMPAIGNS[0], 'demo-pr-unavailable');
    expect(projectCampaign(sample, null).remediation.every((branch) => !safeRecordedPrUrl(branch.publications?.at(-1)))).toBe(true);
  });
});
