import { ExternalLink, GitPullRequest, Swords } from 'lucide-react';
import type { IncidentDetail } from '@contracts/index';

interface RemediationBlockProps {
  detail: IncidentDetail;
}

export function RemediationBlock({ detail }: RemediationBlockProps) {
  const { findings } = detail.remediationBlock;

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-white/10 bg-[#0d1526] p-4">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
          <Swords className="h-4 w-4 text-emerald-400" />
          4. Red ↔ Blue Engagement & Draft PR
        </h2>
        <span className="text-[11px] text-slate-400">{findings.length} finding(s)</span>
      </div>

      {findings.length === 0 ? (
        <div className="rounded-lg border border-white/5 bg-[#080e1a] p-3 text-xs text-slate-400">
          No findings in remediation yet.
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {findings.map((finding) => (
            <div
              key={finding.id}
              className="flex flex-col gap-2.5 rounded-lg border border-white/10 bg-[#080e1a] p-3 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-medium text-white">{finding.title}</span>
                  <span className="ml-2 font-mono text-[11px] text-slate-400">
                    {finding.findingKey}
                  </span>
                </div>
                <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] text-slate-200">
                  {finding.status}
                </span>
              </div>

              {finding.rounds.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <div className="text-[11px] text-slate-400">Engagement Timeline</div>
                  {finding.rounds.map((r) => (
                    <div
                      key={r.round}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-white/5 bg-white/[0.02] px-2.5 py-1.5 text-[11px]"
                    >
                      <span className="font-mono text-slate-200">
                        Round {r.round} · {r.status}
                      </span>
                      <span className="text-slate-400">
                        variants: {r.variantsTried}
                        {r.winningVariantIds.length > 0
                          ? ` · bypassed by: ${r.winningVariantIds.join(', ')}`
                          : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {finding.finalVerification && (
                <div className="rounded border border-emerald-500/20 bg-emerald-500/5 px-2.5 py-1.5 text-[11px] text-emerald-200">
                  Held-out Final Verify: {finding.finalVerification.hiddenVariantsTried} tested,{' '}
                  {finding.finalVerification.hiddenVariantsWon} won · tests pass
                </div>
              )}

              {finding.prUrl && (
                <div className="flex items-center justify-between pt-1">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-slate-300">
                    <GitPullRequest className="h-3.5 w-3.5 text-emerald-400" />
                    Draft PR #{finding.prNumber ?? '—'}
                  </span>
                  <a
                    href={finding.prUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/30"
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
