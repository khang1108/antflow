import { CheckCircle2, FileCode2, Lock } from 'lucide-react';
import type { IncidentDetail } from '@contracts/index';

interface EvidenceBlockProps {
  detail: IncidentDetail;
}

export function EvidenceBlock({ detail }: EvidenceBlockProps) {
  const { oracles, exploitSummaries, reachablePaths } = detail.evidenceBlock;

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-white/10 bg-[#0d1526] p-4">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
          <Lock className="h-4 w-4 text-rose-400" />
          3. Exploit Evidence & Frozen Oracle
        </h2>
        <span className="text-[11px] text-slate-400">{oracles.length} oracle(s)</span>
      </div>

      {oracles.length === 0 ? (
        <div className="rounded-lg border border-white/5 bg-[#080e1a] p-3 text-xs text-slate-400">
          No Frozen Impact Oracle recorded yet.
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {oracles.map((oracle) => (
            <div
              key={oracle.findingId}
              className="rounded-lg border border-white/10 bg-[#080e1a] p-2.5 text-xs"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-white">{oracle.findingId}</span>
                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  clean: false → exploited: true
                </span>
              </div>
              <div className="mt-1 truncate font-mono text-[11px] text-slate-400">
                sha256: {oracle.scriptSha256}
              </div>
            </div>
          ))}
        </div>
      )}

      {exploitSummaries.length > 0 && (
        <div className="flex flex-col gap-2">
          {exploitSummaries.map((exp) => (
            <div
              key={exp.findingId}
              className="rounded-lg border border-rose-500/20 bg-rose-500/5 p-2.5 text-xs"
            >
              <div className="font-medium text-rose-200">{exp.summary}</div>
              {exp.requestPreview && (
                <pre className="mt-1.5 max-h-24 overflow-auto rounded bg-black/40 p-2 font-mono text-[11px] text-slate-300">
                  {exp.requestPreview}
                </pre>
              )}
              {exp.responsePreview && (
                <pre className="mt-1 max-h-24 overflow-auto rounded bg-black/40 p-2 font-mono text-[11px] text-slate-300">
                  {exp.responsePreview}
                </pre>
              )}
            </div>
          ))}
        </div>
      )}

      {reachablePaths.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
            <FileCode2 className="h-3.5 w-3.5" />
            Reachability Paths
          </div>
          {reachablePaths.map((p, idx) => (
            <div
              key={`${p.entrypoint}-${idx}`}
              className="rounded-lg border border-white/5 bg-[#080e1a] px-2.5 py-2 font-mono text-[11px] text-slate-300"
            >
              {p.entrypoint} → {p.callSite}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
