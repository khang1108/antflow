import type { CampaignRecord } from './campaignWorkspace';
import { projectRemediationArtifact, type RemediationArtifact } from './campaignArtifacts';
import type { BranchPublication } from './campaignLifecycle';

export interface RemediationBranch {
  id: string; findingId: string; candidateId: string; createdAt: number;
  incident?: { id: string; recordedAt: number };
  worktree?: { ref: string; branchName?: string; recordedAt: number };
  publications?: readonly BranchPublication[];
  canary?: readonly { recordedAt: number; environment: 'staging'; status: 'pending' | 'canary' | 'passed' | 'rolled_back' | 'aborted'; summary: string }[];
  lineage?: readonly { stage: 'root_cause' | 'patch_author' | 'regression_writer'; sessionId: string; recordedAt: number }[];
  artifacts: readonly RemediationArtifact[];
  approvals: readonly { id: string; recordedAt: number; status: 'pending' | 'approved' | 'rejected' | 'expired' | 'consumed'; reason?: string }[];
  updates: readonly { recordedAt: number; state: 'queued' | 'patching' | 'verifying' | 'verified_fix' | 'rolling_out' | 'awaiting_approval' | 'approval_rejected' | 'approval_expired' | 'draft_pr' | 'merged' | 'reverted' | 'failed' | 'cancelled'; summary: string; artifactIds: readonly string[] }[];
}

export function projectRemediation(campaign: CampaignRecord, sequence: number, confirmedFindings: readonly { findingId: string; candidateId: string }[]) {
  const visible = (campaign.remediation ?? []).filter((branch) => branch.createdAt <= sequence &&
    !campaign.candidates?.some((candidate) => candidate.id === branch.candidateId && candidate.discoveredAt > sequence) &&
    !(campaign.verifiers?.some((run) => run.verdict?.findingId === branch.findingId && run.verdict.recordedAt > sequence) &&
      !campaign.verifiers.some((run) => run.verdict?.findingId === branch.findingId && run.verdict.recordedAt <= sequence)));
  const projected = visible.map((branch) => {
    const { incident, worktree, lineage, canary, publications, ...base } = branch;
    const artifacts = branch.artifacts.filter((artifact) => artifact.recordedAt <= sequence).map((artifact) => projectRemediationArtifact(artifact, sequence));
    return {
      ...base,
      ...(incident && incident.recordedAt <= sequence ? { incident } : {}),
      ...(worktree && worktree.recordedAt <= sequence ? { worktree } : {}),
      ...(canary ? { canary: canary.filter((entry) => entry.recordedAt <= sequence) } : {}),
      ...(publications ? { publications: publications.filter((entry) => entry.recordedAt <= sequence) } : {}),
      ...(lineage ? { lineage: lineage.filter((link) => link.recordedAt <= sequence && !campaign.sessions.some((session) => session.id === link.sessionId && session.startedAt > sequence)) } : {}),
      artifacts, approvals: branch.approvals.filter((approval) => approval.recordedAt <= sequence),
      updates: branch.updates.filter((update) => update.recordedAt <= sequence).map((update) => ({ ...update, artifactIds: update.artifactIds.filter((id) => !branch.artifacts.some((artifact) => artifact.id === id) || artifacts.some((artifact) => artifact.id === id)) })),
      findingConfirmed: confirmedFindings.some((finding) => finding.findingId === branch.findingId && finding.candidateId === branch.candidateId),
    };
  });
  return projected.map((branch) => ({ ...branch,
    isolationIssue: projected.some((other) => other.id !== branch.id && other.findingId !== branch.findingId &&
      ((branch.worktree && other.worktree?.ref === branch.worktree.ref) || branch.approvals.some((approval) => other.approvals.some((candidate) => candidate.id === approval.id))))
      ? 'Isolation conflict: worktree or approval is shared across findings. No independence claim is possible.' : null,
  }));
}
