import { describe, expect, it } from 'vitest';
import { DEMO_CAMPAIGNS } from '../data/campaignDemo';
import { createRemediationSample } from '../data/campaignRemediationDemo';
import { projectCampaign } from './campaignWorkspace';
import { campaignSessionPositions } from './campaignSessionLayout';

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
  it('projects Blue lineage without future sessions and keeps one persistent owner for logical sub-sessions', () => {
    const sample = createRemediationSample(DEMO_CAMPAIGNS[0], 'demo-lineage-case');
    const early = projectCampaign(sample, 7);
    expect(early.remediation.every((branch) => branch.lineage?.length === 1)).toBe(true);
    expect(JSON.stringify(early)).not.toContain('demo-blue-patch-a');
    const live = projectCampaign(sample, null);
    const blue = live.sessions.filter((session) => session.ownerWorkerId === 'demo-worker-blue');
    expect(blue).toHaveLength(6);
    expect(new Set(blue.map((session) => session.ownerWorkerId)).size).toBe(1);
    expect(live.remediation[0]?.lineage?.map((link) => link.stage)).toEqual(['root_cause', 'patch_author', 'regression_writer']);
    const positions = campaignSessionPositions(live.sessions);
    expect(positions.size).toBe(live.sessions.length);
    expect([...positions.values()].every((position) => Number.isFinite(position.x) && Number.isFinite(position.y))).toBe(true);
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
