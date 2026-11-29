import { branchLifecycleEntries, safeRecordedPrUrl } from '../model/campaignLifecycle';
import type { projectCampaign } from '../model/campaignWorkspace';

type Branch = ReturnType<typeof projectCampaign>['remediation'][number];
export function BranchLifecycleTimeline({ branch, allowServerLinks }: { branch: Branch; allowServerLinks: boolean }) {
  const publication = branch.publications?.at(-1);
  const url = allowServerLinks ? safeRecordedPrUrl(publication) : null;
  return <div className="campaign-branch-timeline">
    <h4>Remediation trunk & branch lifecycle</h4>
    <p>Draft PR: {publication?.state ?? 'Unavailable'} · {publication?.reason ?? 'No authorized publication reference supplied.'}</p>
    {url ? <a href={url} target="_blank" rel="noopener noreferrer">Open recorded GitHub PR ({publication?.state})</a> : <p>No real authorized PR link available. Demo refs never manufacture URLs.</p>}
    <details><summary>Branch records ({branchLifecycleEntries(branch).length})</summary><ol>{branchLifecycleEntries(branch).map((entry, index) => <li key={`${entry.recordedAt}:${entry.kind}:${index}`}><strong>Record {entry.recordedAt + 1} · {entry.kind}</strong><p>{entry.label}</p></li>)}</ol></details>
    {branch.canary?.length ? <p>Latest staging canary: {branch.canary.at(-1)?.status}. Rollback is staging-only and never removes containment.</p> : <p>No staging canary metadata supplied.</p>}
    <p>A verified fix, approved action, published Draft PR, human merge and production deployment are distinct. Merge alone does not prove deployment/protection or lift containment; manual attestation/removal is separate.</p>
  </div>;
}
