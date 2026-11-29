import type { CampaignRecord } from '../model/campaignWorkspace';
import type { RemediationArtifact } from '../model/campaignArtifacts';
import { createRemediationSample } from './campaignRemediationDemo';
import { createDemoRemediationArtifacts } from './campaignArtifactDemo';

export function createLifecycleSample(base: CampaignRecord, id: string): CampaignRecord {
  const sample = createRemediationSample(base, id);
  const a = sample.remediation?.[0]; const b = sample.remediation?.[1];
  if (!a || !b) return sample;
  const patchRef = `${b.findingId}:demo-patch-v2`;
  const retry = createDemoRemediationArtifacts('a', b.findingId).map((artifact): RemediationArtifact => ({
    ...artifact, id: `${artifact.id}-retry-b`, label: `${artifact.kind} B retry · synthetic`, recordedAt: artifact.kind === 'diff_summary' ? 11 : 12,
    ...(artifact.diff ? { diff: { ...artifact.diff, recordedAt: 11, patchRef } } : {}),
    ...(artifact.regression ? { regression: { ...artifact.regression, recordedAt: 12, patchRef, sourceRef: 'demo-retry-regression-b' } } : {}),
    ...(artifact.trust ? { trust: { ...artifact.trust, recordedAt: 12, patchRef, sourceRef: 'demo-retry-trust-b', gates: artifact.trust.gates.map((gate) => ({ ...gate, recordedAt: 12 })) } } : {}),
    ...(artifact.heldout ? { heldout: { ...artifact.heldout, recordedAt: 12, sourceRef: 'demo-retry-public-heldout-b' } } : {}),
  }));
  return { ...sample, title: 'Approval retries & staging rollback · Demo', events: [...sample.events,
    { id: `${id}-retry`, time: '00:34', actor: 'Demo human / Blue', title: 'A rejected; B retries with a new patch', detail: 'Independent synthetic branches; no real approvals or worktrees.', phase: 'remediation', threadId: 'demo-thread-b', branchId: b.id, findingIds: [a.findingId, b.findingId], artifactIds: retry.filter((artifact) => artifact.recordedAt === 11).map((artifact) => artifact.id) },
    { id: `${id}-reverified`, time: '00:38', actor: 'Demo verifier', title: 'B retry records verified fix; A re-requests review', detail: 'Fixed sample Trust/functional outcomes, not executed tests.', phase: 'remediation', threadId: 'demo-thread-b', branchId: b.id, findingIds: [b.findingId], artifactIds: retry.map((artifact) => artifact.id) },
    { id: `${id}-canary`, time: '00:40', actor: 'Demo staging controller', title: 'B staging canary; A review expired', detail: 'Staging only; not production deployment.', phase: 'remediation', threadId: 'demo-thread-b', branchId: b.id, findingIds: [a.findingId, b.findingId] },
    { id: `${id}-rollback`, time: '00:42', actor: 'Demo staging controller', title: 'B staging rollback; A pending review', detail: 'Rollback never lifts containment; merge/deployment/PR remain unavailable.', phase: 'remediation', threadId: 'demo-thread-b', branchId: b.id, findingIds: [a.findingId, b.findingId] },
  ], remediation: [
    { ...a, publications: [{ recordedAt: 7, source: 'demo', state: 'unavailable', reason: 'No real publisher/PR record connected.' }], approvals: [...a.approvals,
      { id: 'demo-approval-a', recordedAt: 11, status: 'rejected', reason: 'Synthetic human review rejection.' },
      { id: 'demo-approval-a-retry', recordedAt: 12, status: 'pending' }, { id: 'demo-approval-a-retry', recordedAt: 13, status: 'expired' },
      { id: 'demo-approval-a-final', recordedAt: 14, status: 'pending' },
    ], updates: [...a.updates, { recordedAt: 11, state: 'approval_rejected', summary: 'A rejected without affecting B.', artifactIds: [] },
      { recordedAt: 12, state: 'awaiting_approval', summary: 'New synthetic approval request; no real approval created.', artifactIds: [] },
      { recordedAt: 13, state: 'approval_expired', summary: 'Synthetic TTL expired.', artifactIds: [] }, { recordedAt: 14, state: 'awaiting_approval', summary: 'A still awaits human review independently.', artifactIds: [] }] },
    { ...b, artifacts: [...b.artifacts, ...retry], publications: [{ recordedAt: 7, source: 'demo', state: 'unavailable', reason: 'No real PR URL is supplied.' }],
      updates: [...b.updates, { recordedAt: 11, state: 'verifying', summary: 'New patch version for B retry.', artifactIds: retry.filter((artifact) => artifact.kind === 'diff_summary').map((artifact) => artifact.id) },
        { recordedAt: 12, state: 'verified_fix', summary: 'Recorded synthetic verified fix; not approved/published.', artifactIds: retry.map((artifact) => artifact.id) },
        { recordedAt: 13, state: 'rolling_out', summary: 'Staging canary only.', artifactIds: [] }, { recordedAt: 14, state: 'reverted', summary: 'Staging candidate rolled back; containment unchanged.', artifactIds: [] }],
      canary: [{ recordedAt: 13, environment: 'staging', status: 'canary', summary: 'Synthetic staging trial, no production changes.' }, { recordedAt: 14, environment: 'staging', status: 'rolled_back', summary: 'Synthetic performance regression; containment not lifted.' }],
    },
  ] };
}
