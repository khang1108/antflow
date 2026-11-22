import { ArrowRight, CheckCircle2, FileCode2, Lock } from 'lucide-react';
import type { IncidentDetail } from '@contracts/index';

interface EvidenceBlockProps {
  detail: IncidentDetail;
}

export function EvidenceBlock({ detail }: EvidenceBlockProps) {
  const { oracles, exploitSummaries, reachablePaths } = detail.evidenceBlock;

  return (
    <section className="flex h-full flex-col gap-4 rounded-2xl border border-white/[0.08] bg-[#0c1424]/90 p-5 shadow-lg shadow-black/20">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-500/10 ring-1 ring-rose-500/25">
            <Lock className="h-4 w-4 text-rose-400" />
          </div>
          <div>
            <h2 className="text-sm font-semibold tracking-tight text-white">
              Exploit Evidence & Frozen Oracle
            </h2>
            <p className="text-[11px] text-slate-400">Deterministic sandbox proof</p>
          </div>
        </div>
        <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-[11px] tabular-nums text-slate-300">
          {oracles.length} oracle(s)
        </span>
      </div>

      {oracles.length === 0 ? (
        <div className="rounded-xl border border-white/[0.06] bg-[#080e1a]/80 p-3.5 text-xs text-slate-400">
          No Frozen Impact Oracle recorded yet.
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {oracles.map((oracle) => (
            <div
              key={oracle.findingId}
              className="rounded-xl border border-white/[0.08] bg-[#080e1a]/80 p-3 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono font-semibold text-white">{oracle.findingId}</span>
                <div className="flex items-center gap-1.5 text-[11px]">
                  <span className="rounded bg-slate-500/15 px-2 py-0.5 font-mono text-slate-300">
                    clean: false
                  </span>
                  <ArrowRight className="h-3 w-3 text-slate-500" />
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" />
                    exploited: true
                  </span>
                </div>
              </div>
              <div className="mt-2 truncate rounded bg-black/30 px-2 py-1 font-mono text-[11px] text-slate-400">
                SHA-256: {oracle.scriptSha256}
              </div>
            </div>
          ))}
        </div>
      )}

      {exploitSummaries.length > 0 && (
        <div className="flex flex-col gap-2.5">
          {exploitSummaries.map((exp) => (
            <div
              key={exp.findingId}
              className="rounded-xl border border-rose-500/20 bg-rose-500/[0.04] p-3 text-xs"
            >
              <div className="font-medium leading-snug text-rose-200">{exp.summary}</div>
              {exp.requestPreview && (
                <div className="mt-2">
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Request
                  </div>
                  <pre className="whitespace-pre-wrap break-all rounded-lg border border-white/5 bg-black/40 p-2.5 font-mono text-[11px] text-slate-200">
                    {exp.requestPreview}
                  </pre>
                </div>
              )}
              {exp.responsePreview && (
                <div className="mt-2">
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Response
                  </div>
                  <pre className="whitespace-pre-wrap break-all rounded-lg border border-white/5 bg-black/40 p-2.5 font-mono text-[11px] text-emerald-200/90">
                    {exp.responsePreview}
                  </pre>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {reachablePaths.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-500">
            <FileCode2 className="h-3.5 w-3.5" />
            Reachability Path
          </div>
          {reachablePaths.map((p, idx) => (
            <div
              key={`${p.entrypoint}-${idx}`}
              className="rounded-xl border border-white/[0.06] bg-[#080e1a]/80 px-3 py-2 font-mono text-[11px] text-slate-300"
            >
              {p.entrypoint} <span className="text-slate-500">→</span> {p.callSite}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
