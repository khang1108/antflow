import type { RemediationBranch } from './campaignRemediation';

export interface BranchPublication { recordedAt: number; state: 'unavailable' | 'draft' | 'merged' | 'closed'; source: 'server' | 'demo'; url?: string; reason?: string }
export function safeRecordedPrUrl(publication: BranchPublication | undefined): string | null {
  if (!publication?.url || publication.source !== 'server' || publication.state === 'unavailable') return null;
  try {
    const url = new URL(publication.url);
    return url.protocol === 'https:' && url.hostname === 'github.com' && !url.port && !url.username && !url.password && !url.search && !url.hash && /^\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/[1-9]\d*$/.test(url.pathname) ? url.href : null;
  } catch { return null; }
}
export function branchLifecycleEntries(branch: RemediationBranch) {
  return [
    ...branch.updates.map((update) => ({ recordedAt: update.recordedAt, kind: 'state', label: `${update.state} · ${update.summary}` })),
    ...branch.approvals.map((approval) => ({ recordedAt: approval.recordedAt, kind: 'approval', label: `${approval.id}: ${approval.status}${approval.reason ? ` · ${approval.reason}` : ''}` })),
    ...(branch.canary ?? []).map((canary) => ({ recordedAt: canary.recordedAt, kind: 'staging canary', label: `${canary.status} · ${canary.summary}` })),
  ].sort((a, b) => a.recordedAt - b.recordedAt);
}
