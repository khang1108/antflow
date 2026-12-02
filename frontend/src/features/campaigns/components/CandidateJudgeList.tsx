import { useState } from 'react';
import type { CampaignDetailDto, FindingCandidateDto } from '@/shared/api/campaignsApi';
import { StatusPill } from '@/shared/ui/StatusPill';

const CANDIDATE_STATUS: Record<string, string> = {
  submitted: 'pending',
  confirmed: 'confirmed',
  rejected: 'rejected',
  needs_more_evidence: 'review',
};

function Json({ value }: { value: unknown }) {
  return (
    <pre className="max-h-48 overflow-auto rounded-xl bg-[#0f0f13] p-2 font-mono text-[0.625rem] leading-relaxed text-zinc-400">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

export function CandidateRow({ candidate, judge }: { candidate: FindingCandidateDto; judge: CampaignDetailDto['judgeSessions'][string] }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="rounded-2xl border border-[#26262f] bg-[#14141a] p-3 text-[0.75rem]">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-zinc-100">{candidate.title}</p>
          <p className="mt-0.5 text-[0.6875rem] text-zinc-500">
            {candidate.vulnClass} · {candidate.severity} · {candidate.playbookId} · by {candidate.submittedByAgent}
            {candidate.entryService && ` · entered via ${candidate.entryService}`}
            {candidate.confidence === 'lower' && ' · lower confidence'}
          </p>
        </div>
        <StatusPill status={CANDIDATE_STATUS[candidate.status] ?? candidate.status} />
      </div>
      {candidate.rejectionReason && <p className="mt-1 text-[0.6875rem] text-amber-300/80">{candidate.rejectionReason}</p>}
      {candidate.incidentId && <p className="mt-1 text-[0.6875rem] text-emerald-300/80">Incident {candidate.incidentId}</p>}
      {judge.length > 0 && (
        <button type="button" className="mt-1.5 text-[0.6875rem] text-zinc-400 underline" onClick={() => setOpen((v) => !v)}>
          {open ? 'Hide' : 'Show'} arbiter-judge sessions ({judge.length})
        </button>
      )}
      {open &&
        judge.map(({ session, citedRequests }) => (
          <div key={session.id} className="mt-2 space-y-1.5 rounded-xl border border-dashed border-[#2b2b34] p-2">
            <div className="flex flex-wrap items-center gap-2 text-[0.6875rem] text-zinc-400">
              <span className="font-mono">{session.purpose}</span>
              {session.verdict && <StatusPill status={session.verdict === 'confirmed' || session.verdict === 'fixed' ? 'confirmed' : session.verdict === 'inconclusive' ? 'inconclusive' : 'rejected'} />}
              <span>{session.verdict ?? 'no verdict'}</span>
              {session.verdictDowngraded && <span className="text-amber-300/80">downgraded: citations did not support it</span>}
              {session.modelId && <span className="font-mono text-zinc-600">{session.modelId}</span>}
            </div>
            {session.reasoning && <p className="whitespace-pre-wrap break-words text-[0.6875rem] text-zinc-300">{session.reasoning}</p>}
            {citedRequests.map((r) => (
              <details key={r.id} className="text-[0.6875rem] text-zinc-400">
                <summary className="cursor-pointer">
                  #{r.seq} · {r.serviceId} · {r.purpose}
                </summary>
                <div className="mt-1 grid gap-1 md:grid-cols-2">
                  <Json value={r.request} />
                  <Json value={r.response} />
                </div>
              </details>
            ))}
          </div>
        ))}
    </li>
  );
}
