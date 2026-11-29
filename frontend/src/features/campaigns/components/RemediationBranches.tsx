import { Button } from '@/shared/ui/Button';
import type { projectCampaign } from '../model/campaignWorkspace';

type Snapshot = ReturnType<typeof projectCampaign>;
export function RemediationBranches({ snapshot, onFocusCandidate, onFocusSession }: { snapshot: Snapshot; onFocusCandidate: (id: string) => void; onFocusSession: (id: string) => void }) {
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
      <h4>Blue session lineage</h4>
      <p>Logical sessions may share one persistent worker; no physical Chibi is created. No raw Red reasoning or held-out payload is included.</p>
      {(branch.lineage ?? []).map((link) => {
        const session = snapshot.sessions.find((item) => item.id === link.sessionId);
        return <div className="campaign-lineage-row" key={`${link.stage}:${link.sessionId}`}><strong>{link.stage}</strong><p>{session?.task ?? 'Session metadata unavailable'}</p><p>Session {link.sessionId} · responsible worker {session?.ownerWorkerId ?? 'Unavailable — no role-based mapping guessed'} · {session?.owner ?? 'Owner unavailable'}</p><Button size="xs" variant="ghost" disabled={!session} onClick={() => onFocusSession(link.sessionId)}>Inspect Blue session</Button></div>;
      })}
      <p>Artifacts: {branch.artifacts.map((artifact) => `${artifact.label} (${artifact.id})`).join(' · ') || 'None visible'}</p>
      <p>Draft PR: unavailable. No publication, merge, production deployment or containment removal is inferred.</p>
      <Button size="xs" variant="secondary" disabled={!snapshot.candidates.some((candidate) => candidate.id === branch.candidateId)} onClick={() => onFocusCandidate(branch.candidateId)}>Inspect linked candidate</Button>
    </article>)}
  </section>;
}
