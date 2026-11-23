import { CheckCircle2, ExternalLink, GitPullRequest, Swords } from 'lucide-react';
import type { IncidentDetail } from '@contracts/index';
import { TrustReportBlock } from './TrustReportBlock';

interface RemediationBlockProps {
  detail: IncidentDetail;
}

export function RemediationBlock({ detail }: RemediationBlockProps) {
  const { findings } = detail.remediationBlock;

  return (
    <section className="flex h-full flex-col gap-4 rounded-2xl border border-white/[0.08] bg-[#0c1424]/90 p-5 shadow-lg shadow-black/20">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 ring-1 ring-emerald-500/25">
            <Swords className="h-4 w-4 text-emerald-400" />
          </div>
          <div>
            <h2 className="text-sm font-semibold tracking-tight text-white">
              Red ↔ Blue Engagement & Draft PR
            </h2>
            <p className="text-[11px] text-slate-400">Adversarial patch verification</p>
          </div>
        </div>
        <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-[11px] tabular-nums text-slate-300">
          {findings.length} finding(s)
        </span>
      </div>

      {findings.length === 0 ? (
        <div className="rounded-xl border border-white/[0.06] bg-[#080e1a]/80 p-3.5 text-xs text-slate-400">
          No findings in remediation yet.
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {findings.map((finding) => (
            <div
              key={finding.id}
              className="flex flex-col gap-3 rounded-xl border border-white/[0.08] bg-[#080e1a]/80 p-3.5 text-xs"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-semibold text-white">{finding.title}</div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                    {finding.findingKey}
                    {finding.branchName ? ` · ${finding.branchName}` : ''}
                  </div>
                </div>
                <span className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[11px] font-medium text-emerald-300">
                  {finding.status}
                </span>
              </div>

              {finding.rounds.length > 0 && (
                <div className="flex flex-col gap-2">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                    Engagement Timeline
                  </div>
                  <div className="relative flex flex-col gap-2 pl-4 before:absolute before:bottom-2 before:left-[5px] before:top-2 before:w-px before:bg-white/10">
                    {finding.rounds.map((r) => {
                      const isBypassed = r.status === 'bypassed';
                      const isHeld = r.status === 'held';
                      return (
                        <div
                          key={r.round}
                          className="relative flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-[11px]"
                        >
                          <span
                            className={`absolute -left-[15px] top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full ring-2 ring-[#080e1a] ${
                              isBypassed
                                ? 'bg-rose-400'
                                : isHeld
                                  ? 'bg-emerald-400'
                                  : 'bg-sky-400'
                            }`}
                          />
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold text-slate-200">
                              Round {r.round}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                                isBypassed
                                  ? 'bg-rose-500/15 text-rose-300'
                                  : isHeld
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : 'bg-slate-500/15 text-slate-300'
                              }`}
                            >
                              {r.status}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-slate-400">
                            <span className="tabular-nums">variants: {r.variantsTried}</span>
                            {r.winningVariantIds.map((vid) => (
                              <span
                                key={vid}
                                className="rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] text-rose-300"
                              >
                                {vid}
                              </span>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {finding.trustReport ? (
                <TrustReportBlock report={finding.trustReport} />
              ) : (
                <div className="rounded-lg border border-white/[0.06] bg-[#080e1a] px-3 py-2 text-[11px] text-slate-400">
                  Trust Gate G1–G7 verification pending.
                </div>
              )}

              {finding.finalVerification && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-200">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span>
                    Held-out Final Verify: <strong>{finding.finalVerification.hiddenVariantsTried}</strong>{' '}
                    tested, <strong>{finding.finalVerification.hiddenVariantsWon}</strong> won ·
                    tests pass
                  </span>
                </div>
              )}

              {finding.prUrl && (
                <div className="flex items-center justify-between border-t border-white/[0.06] pt-2.5">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-slate-300">
                    <GitPullRequest className="h-3.5 w-3.5 text-emerald-400" />
                    Draft PR #{finding.prNumber ?? '—'}
                  </span>
                  <a
                    href={finding.prUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/20 px-3 py-1.5 text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-500/30 transition hover:bg-emerald-500/30"
                  >
                    Open on GitHub
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
