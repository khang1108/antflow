import { ArrowRight, CheckCircle2 } from 'lucide-react';
import type { IncidentDetail } from '@contracts/index';
import { FindingFeedback } from '@/features/campaigns/components/FindingFeedback';

interface EvidenceBlockProps {
  detail: IncidentDetail;
}

export function EvidenceBlock({ detail }: EvidenceBlockProps) {
  const { oracles, exploitSummaries, reachablePaths } = detail.evidenceBlock;

  return (
    <section className="af-island space-y-5 p-5">
      <div className="flex items-center justify-between border-b border-dashed border-[#26262f] pb-3">
        <div>
          <h2 className="text-xs font-semibold text-zinc-100">Exploit Evidence & Frozen Oracle</h2>
          <p className="mt-0.5 text-[0.75rem] text-zinc-500">Deterministic sandbox proof</p>
        </div>
        <span className="rounded-full border border-[#282830] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.72rem] text-zinc-300 tabular-nums">
          {oracles.length} oracle(s)
        </span>
      </div>

      {oracles.length === 0 ? (
        <p className="text-xs text-zinc-500">No Frozen Impact Oracle recorded yet.</p>
      ) : (
        <div className="af-subcard divide-y divide-dashed divide-[#26262f]">
          {oracles.map((oracle) => (
            <div key={oracle.findingId} className="space-y-1.5 px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono font-medium text-zinc-100">{oracle.findingId}</span>
                <div className="flex items-center gap-1.5 font-mono text-[0.75rem]">
                  <span className="text-zinc-400">clean: false</span>
                  <ArrowRight className="h-3 w-3 text-zinc-600" />
                  <span className="inline-flex items-center gap-1 text-emerald-400">
                    <CheckCircle2 className="h-3 w-3" />
                    exploited: true
                  </span>
                </div>
              </div>
              <div className="truncate font-mono text-[0.75rem] text-zinc-500">
                SHA-256: {oracle.scriptSha256}
              </div>
            </div>
          ))}
        </div>
      )}

      {exploitSummaries.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-[0.75rem] font-medium text-zinc-400">Exploit Captures</h3>
          {exploitSummaries.map((exp) => (
            <div
              key={exp.findingId}
              className="af-subcard space-y-2.5 border-l-2 border-l-rose-400 p-4 text-xs"
            >
              <div className="font-medium leading-snug text-zinc-100">{exp.summary}</div>
              {exp.requestPreview && (
                <div>
                  <div className="mb-1 text-[0.6875rem] font-medium uppercase tracking-wider text-zinc-500">
                    Request
                  </div>
                  <pre className="whitespace-pre-wrap break-all rounded-2xl border border-[#26262f] bg-[#121217] p-3 font-mono text-[0.75rem] text-zinc-300">
                    {exp.requestPreview}
                  </pre>
                </div>
              )}
              {exp.responsePreview && (
                <div>
                  <div className="mb-1 text-[0.6875rem] font-medium uppercase tracking-wider text-zinc-500">
                    Response
                  </div>
                  <pre className="whitespace-pre-wrap break-all rounded-2xl border border-[#26262f] bg-[#121217] p-3 font-mono text-[0.75rem] text-emerald-300/90">
                    {exp.responsePreview}
                  </pre>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <FindingFeedback key={detail.incident.id} incomingScope={null} findings={oracles.map((oracle) => ({ id: oracle.findingId, label: oracle.findingId }))} />

      {reachablePaths.length > 0 && (
        <div className="space-y-1.5">
          <h3 className="text-[0.75rem] font-medium text-zinc-400">Reachability Path</h3>
          <div className="af-subcard divide-y divide-dashed divide-[#26262f]">
            {reachablePaths.map((p, idx) => (
              <div
                key={`${p.entrypoint}-${idx}`}
                className="px-3.5 py-2.5 font-mono text-[0.75rem] text-zinc-300"
              >
                {p.entrypoint} <span className="text-zinc-600">→</span> {p.callSite}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
