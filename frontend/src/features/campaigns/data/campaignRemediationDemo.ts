import type { CampaignRecord } from '../model/campaignWorkspace';

export function createRemediationSample(base: CampaignRecord, id: string): CampaignRecord {
  const original = base.candidates?.[0];
  const run = base.verifiers?.find((item) => item.candidateId === original?.id && item.verdict?.outcome === 'confirmed');
  if (!original || !run?.verdict?.findingId) return { ...base, id, title: 'Remediation sample unavailable', remediation: [] };
  const candidateId = 'demo-candidate-second-confirmed';
  const findingId = 'demo-finding-second-confirmed';
  const verifierId = 'demo-verifier-second-confirmed';
  return {
    ...base, id, title: 'Independent remediation branches · Demo', status: 'Completed', outcome: 'Discovery completed; remediation still awaits approval',
    sessions: base.sessions.map((session) => ({ ...session, finishedAt: session.finishedAt ?? 6 })),
    candidates: [...(base.candidates ?? []), { ...original, id: candidateId, title: 'Second synthetic authorization finding', discoveredAt: 6, updates: original.updates.map((update) => ({ ...update, recordedAt: 6 })), attemptIds: [], verifierRunIds: [verifierId] }],
    tasks: base.tasks?.map((task) => task.id === 'ownership' ? { ...task, candidateIds: [...task.candidateIds, candidateId] } : task),
    verifiers: [...(base.verifiers ?? []), { ...run, id: verifierId, candidateId, startedAt: 6, checks: run.checks.map((check) => ({ ...check, id: `${check.id}-second`, recordedAt: 6 })),
      oracle: run.oracle ? { ...run.oracle, recordedAt: 6 } : undefined,
      reset: run.reset ? { ...run.reset, ref: 'demo-clean-reset-second', recordedAt: 6 } : undefined, verdict: { ...run.verdict, findingId, recordedAt: 6 } }],
    events: [...base.events,
      { id: `${id}-branch-start`, time: '00:21', actor: 'Demo orchestrator', title: 'Separate remediation branches created', detail: 'Synthetic findings have separate Incident/worktree/approval references.', phase: 'remediation', findingIds: [run.verdict.findingId, findingId], incidentIds: ['demo-incident-a', 'demo-incident-b'] },
      { id: `${id}-a-patch`, time: '00:25', actor: 'Demo Blue team', title: 'Finding A patch submitted', detail: 'Synthetic branch A continues independently.', phase: 'remediation', branchId: 'demo-remediation-a', findingIds: [run.verdict.findingId] },
      { id: `${id}-b-failed`, time: '00:28', actor: 'Demo verifier', title: 'Finding B regression failed', detail: 'Failure of B does not cancel A.', phase: 'remediation', branchId: 'demo-remediation-b', findingIds: [findingId] },
      { id: `${id}-a-approval`, time: '00:31', actor: 'Demo Gatekeeper', title: 'Finding A awaits human approval', detail: 'No PR URL, push, merge or deployment is manufactured.', phase: 'remediation', branchId: 'demo-remediation-a', findingIds: [run.verdict.findingId] },
    ],
    links: { recordedAt: 7, incidentIds: ['demo-incident-a', 'demo-incident-b'] },
    remediation: [
      { id: 'demo-remediation-a', findingId: run.verdict.findingId, candidateId: original.id, createdAt: 7, incident: { id: 'demo-incident-a', recordedAt: 7 }, worktree: { ref: 'demo-worktree-a', branchName: 'demo/fix-a', recordedAt: 7 },
        artifacts: [{ id: 'demo-diff-a', kind: 'diff_summary', label: 'Redacted patch summary A', recordedAt: 8 }], approvals: [{ id: 'demo-approval-a', status: 'pending', recordedAt: 10 }],
        updates: [{ recordedAt: 7, state: 'patching', summary: 'Dedicated worktree A · synthetic', artifactIds: [] }, { recordedAt: 10, state: 'awaiting_approval', summary: 'Recorded sample approval wait, not publication/merge/deployment.', artifactIds: ['demo-diff-a'] }] },
      { id: 'demo-remediation-b', findingId, candidateId, createdAt: 7, incident: { id: 'demo-incident-b', recordedAt: 7 }, worktree: { ref: 'demo-worktree-b', branchName: 'demo/fix-b', recordedAt: 7 },
        artifacts: [{ id: 'demo-regression-b', kind: 'regression', label: 'Failed synthetic regression B', recordedAt: 9 }], approvals: [],
        updates: [{ recordedAt: 7, state: 'patching', summary: 'Dedicated worktree B · synthetic', artifactIds: [] }, { recordedAt: 9, state: 'failed', summary: 'B failed independently; no approval or PR exists.', artifactIds: ['demo-regression-b'] }] },
    ],
  };
}
