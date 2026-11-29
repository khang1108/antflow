import { Button } from '@/shared/ui/Button';
import type { projectCampaign } from '../model/campaignWorkspace';

type Snapshot = ReturnType<typeof projectCampaign>;
export function RemediationBranches({ snapshot, onFocusCandidate }: { snapshot: Snapshot; onFocusCandidate: (id: string) => void }) {
  return <section className="campaign-remediation" aria-label="Independent remediation branches">
    <h3>Per-finding remediation branches · Demo</h3>
    <p>Discovery and remediation are separate lifecycles. A sibling failure does not cancel another finding's worktree or approval.</p>
    {snapshot.remediation.length === 0 && <p>No branch records visible in this snapshot; this is not proof that no remediation exists.</p>}
    {snapshot.remediation.map((branch) => <article key={branch.id}>
      <h4>{branch.findingId}</h4>
      {!branch.findingConfirmed && <p role="status">Confirmed finding/candidate mapping unavailable. No verification claim is made.</p>}
      {branch.isolationIssue && <p role="status">{branch.isolationIssue}</p>}
      <p>Recorded state: {branch.updates.at(-1)?.state ?? 'Unavailable'} · {branch.updates.at(-1)?.summary ?? 'No update supplied'}</p>
      <dl className="campaign-evidence-meta"><div><dt>Incident</dt><dd>{branch.incident?.id ?? 'Unavailable'}</dd></div><div><dt>Worktree</dt><dd>{branch.worktree?.ref || 'Unavailable'}</dd></div><div><dt>Branch</dt><dd>{branch.worktree?.branchName ?? 'Unavailable'}</dd></div><div><dt>Approval</dt><dd>{branch.approvals.at(-1) ? `${branch.approvals.at(-1)?.id} / ${branch.approvals.at(-1)?.status}` : 'Not supplied'}</dd></div></dl>
      <p>Artifacts: {branch.artifacts.map((artifact) => `${artifact.label} (${artifact.id})`).join(' · ') || 'None visible'}</p>
      <p>Draft PR: unavailable. No publication, merge, production deployment or containment removal is inferred.</p>
      <Button size="xs" variant="secondary" disabled={!snapshot.candidates.some((candidate) => candidate.id === branch.candidateId)} onClick={() => onFocusCandidate(branch.candidateId)}>Inspect linked candidate</Button>
    </article>)}
  </section>;
}
