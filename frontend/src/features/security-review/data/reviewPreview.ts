import { createRedTeamPreview } from '@/features/campaigns/data/redTeamPreview';
import { PREVIEW_INCIDENT_ID, PREVIEW_TARGET_ID, type ReviewWorkspace, type VexStatus } from '../model/reviewWorkspace';

export function createReviewPreview(): ReviewWorkspace {
  const stamp = '2026-11-30T10:00:00.000Z';
  const campaigns = createRedTeamPreview().map(({ campaign }) => ({ ...campaign, targetId: PREVIEW_TARGET_ID, orgId: 'synthetic-review-workspace' }));
  const statuses: VexStatus[] = ['not_present', 'present_not_reachable', 'reachable_not_triggerable', 'exploitable', 'under_investigation'];
  return {
    origin: 'synthetic', nextId: 100,
    target: { id: PREVIEW_TARGET_ID, name: 'Example Service · Synthetic', language: 'node_ts', branch: 'sample-branch', description: 'An isolated example repository for reviewing frontend workflows. No Git repository or application is started.' },
    campaigns,
    incidents: [
      { id: PREVIEW_INCIDENT_ID, targetId: PREVIEW_TARGET_ID, title: 'Sample confirmed cross-user access', confirmed: true },
      { id: 'preview-related-incident', targetId: PREVIEW_TARGET_ID, title: 'Sample earlier report of the same access issue', confirmed: true },
    ],
    invariants: [{ id: 'preview-invariant-1', targetId: PREVIEW_TARGET_ID, statement: 'A user can read only their own private records.', contentVersion: 1, revision: 1, status: 'declared', explanation: null, reviewedBy: null, reviewedVersion: null, reviewReason: null }],
    missedBugs: [{ id: 'preview-miss-1', targetId: PREVIEW_TARGET_ID, title: 'Example object-access gap missed by a sample campaign', vulnClass: 'CWE-639', route: 'GET /records/:id', description: 'Synthetic report: an owner check may be absent. This is an unverified human report, not an Arbiter finding.', reportedAt: stamp }],
    feedback: [],
    vex: statuses.map((status, index) => ({
      id: `preview-vex-${index + 1}`, targetId: PREVIEW_TARGET_ID, advisoryId: `EXAMPLE-ADVISORY-${index + 1}`, status, revision: 1, reviewedBy: null, reviewReason: null,
      evidence: [
        { step: 'Installed?', detail: status === 'not_present' ? 'Sample lockfile evidence: affected package version absent.' : 'Sample lockfile evidence: package present.' },
        ...(status === 'not_present' ? [] : [{ step: 'Reachable?', detail: status === 'present_not_reachable' ? 'Sample code graph: no reachable entrypoint.' : 'Sample route-to-symbol path.' }]),
        ...(['not_present', 'present_not_reachable'].includes(status) ? [] : [{ step: 'Triggerable?', detail: status === 'reachable_not_triggerable' ? 'Sample trigger conditions cannot be satisfied through app input.' : 'Sample trigger analysis; not a real upstream assessment.' }]),
        ...(['exploitable', 'under_investigation'].includes(status) ? [{ step: 'Exploitable?', detail: status === 'exploitable' ? 'Synthetic confirmed outcome, not an executed Arbiter run.' : 'No supported conclusion in this example.' }] : []),
      ],
    })),
    skills: [
      { id: 'preview-skill-1', targetId: PREVIEW_TARGET_ID, name: 'Object-access investigation', version: 2, revision: 1, trigger: 'missed_bug', status: 'proposed', before: 'Probe a route with one authenticated identity.', after: 'Use separate owner and attacker identities; preserve owner and anonymous controls.', regression: 'not_run', regressionVersion: null, decidedBy: null, decisionReason: null },
      { id: 'preview-skill-2', targetId: PREVIEW_TARGET_ID, name: 'Patch regression strategy', version: 3, revision: 1, trigger: 'held_out_bypass', status: 'proposed', before: 'Exercise only the original exploit payload.', after: 'Test the public exploit plus normal-use preservation before requesting review.', regression: 'failed', regressionVersion: 3, decidedBy: null, decisionReason: null },
    ],
  };
}
