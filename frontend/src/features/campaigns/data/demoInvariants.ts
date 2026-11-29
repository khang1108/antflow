import type { CampaignCommandRequest } from '../model/campaignCommands';
import { invariantCheckIssue, invariantFreezeIssue, type InvariantVersion } from '../model/targetSecurity';

export const INVARIANT_SCENARIOS = ['distinguishable', 'rejected', 'unavailable'] as const;
export type InvariantScenario = typeof INVARIANT_SCENARIOS[number];
export interface DemoCommandIssue { status: 'denied' | 'stale'; message: string }

export function createDemoInvariants() {
  let versions: InvariantVersion[] = [];
  let nextId = 1;
  return {
    getVersions: () => versions,
    reset: () => { versions = []; nextId = 1; },
    validate: (request: CampaignCommandRequest, actorId: string): DemoCommandIssue | null => {
      if (request.action === 'draft_invariant') {
        if (!request.text.trim() || request.text.length > 2000) return { status: 'denied', message: 'Business intent must contain 1–2000 characters; do not include secrets.' };
        const latest = versions.filter((version) => version.targetId === request.scope.targetId).at(-1);
        return (latest?.id ?? null) !== request.baseVersionId ? { status: 'stale', message: 'Current invariant changed; reload before creating a new version.' } : null;
      }
      if (request.action !== 'review_invariant' && request.action !== 'freeze_invariant') return null;
      const current = versions.filter((version) => version.targetId === request.scope.targetId).at(-1);
      if (!current || current.id !== request.versionId || current.revision !== request.expectedVersionRevision) return { status: 'stale', message: 'Invariant version changed/unavailable. Refresh and review the exact current version.' };
      if (request.action === 'review_invariant') {
        if (current.status !== 'unreviewed') return { status: 'denied', message: 'Only an unreviewed current version can be reviewed. Create a new version to revise it.' };
        if (current.authorId === actorId) return { status: 'denied', message: 'Demo policy requires a different check reviewer; actual backend policy is not connected.' };
        if (!request.reason.trim() || request.reason.length > 1000) return { status: 'denied', message: 'A bounded review reason is required.' };
        const issue = request.decision === 'approved' ? invariantCheckIssue(current) : null;
        if (request.decision === 'approved' && (!request.reviewedExplanation || issue)) return { status: 'denied', message: issue ?? 'Review the plain-language explanation before approval.' };
      } else {
        const issue = invariantFreezeIssue(current);
        if (issue) return { status: 'denied', message: issue };
      }
      return null;
    },
    apply: (request: CampaignCommandRequest, actorId: string, auditRef: string, scenario: InvariantScenario) => {
      if (request.action === 'draft_invariant') {
        const id = `demo-invariant-${nextId++}`;
        const version: InvariantVersion = {
          id, targetId: request.scope.targetId, version: versions.filter((item) => item.targetId === request.scope.targetId).length + 1, revision: 1,
          authorId: actorId, text: request.text.trim(), explanation: 'Fixed Demo operationalizer preview: a synthetic POST scenario and response probe distinguish a violation flag. This is not generated from your service or executed against any runtime.',
          status: scenario === 'distinguishable' ? 'unreviewed' : 'rejected', auditRef,
          check: {
            scenario: { id: `${id}-scenario`, description: 'Synthetic violation scenario; no HTTP is executed.', requests: [{ method: 'POST', path: '/demo/resource', body: { synthetic: true } }] },
            impactCheck: { probes: [], responseProbes: [{ requestIndex: 0, jsonPath: 'violation', op: 'eq', value: true }], combinator: 'all' },
            ...(scenario === 'unavailable' ? {} : { validState: { result: false, evidenceRef: `${id}-valid-demo` }, violatingState: { result: scenario === 'distinguishable', evidenceRef: `${id}-violating-demo` } }),
            simulated: true,
          },
        };
        versions = [...versions, version];
      } else if (request.action === 'review_invariant') versions = versions.map((version) => version.id === request.versionId && version.targetId === request.scope.targetId ? {
        ...version, revision: version.revision + 1, status: request.decision === 'approved' ? 'reviewed' : 'rejected', auditRef,
        review: { actorId, decision: request.decision, reasonSummary: `Reason supplied (${request.reason.trim().length} characters); text omitted from demo history.`, reviewedVersionId: version.id },
      } : version);
      else if (request.action === 'freeze_invariant') versions = versions.map((version) => version.id === request.versionId && version.targetId === request.scope.targetId ? { ...version, revision: version.revision + 1, status: 'frozen', auditRef } : version);
    },
  };
}
