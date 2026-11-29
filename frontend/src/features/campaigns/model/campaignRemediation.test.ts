import { describe, expect, it } from 'vitest';
import { DEMO_CAMPAIGNS } from '../data/campaignDemo';
import { createRemediationSample } from '../data/campaignRemediationDemo';
import { projectCampaign } from './campaignWorkspace';

describe('independent cursor-safe remediation references', () => {
  it('keeps branch failures independent and omits future Incident/worktree/approval data', () => {
    const sample = createRemediationSample(DEMO_CAMPAIGNS[0], 'demo-branch-case');
    expect(projectCampaign(sample, 6).remediation).toEqual([]);
    expect(JSON.stringify(projectCampaign(sample, 5))).not.toContain('demo-candidate-second-confirmed');
    const beforeApproval = projectCampaign(sample, 7).remediation;
    expect(beforeApproval).toHaveLength(2);
    expect(beforeApproval.every((branch) => branch.findingConfirmed && !branch.isolationIssue && branch.approvals.length === 0)).toBe(true);
    const live = projectCampaign(sample, null).remediation;
    expect(live[0]?.updates.at(-1)?.state).toBe('awaiting_approval');
    expect(live[1]?.updates.at(-1)?.state).toBe('failed');
    expect(live[0]?.worktree?.ref).not.toBe(live[1]?.worktree?.ref);
    expect(sample.status).toBe('Completed');
    expect(DEMO_CAMPAIGNS[0].remediation).toBeUndefined();
  });
  it('flags shared worktrees and does not borrow confirmation from another campaign/candidate', () => {
    const sample = createRemediationSample(DEMO_CAMPAIGNS[0], 'demo-conflict-case');
    const branches = sample.remediation!;
    const conflict = { ...sample, remediation: branches.map((branch) => ({ ...branch, worktree: branches[0]!.worktree })) };
    expect(projectCampaign(conflict, null).remediation.every((branch) => Boolean(branch.isolationIssue))).toBe(true);
    const unconfirmed = { ...sample, verifiers: [] };
    expect(projectCampaign(unconfirmed, null).remediation.every((branch) => !branch.findingConfirmed)).toBe(true);
  });
});
