import { CheckCircle2, ExternalLink, GitPullRequest } from 'lucide-react';
import type { IncidentDetail } from '@contracts/index';
import { StatusPill } from '@/shared/ui/StatusPill';
import { TrustReportBlock } from './TrustReportBlock';

interface RemediationBlockProps {
  detail: IncidentDetail;
}

export function RemediationBlock({ detail }: RemediationBlockProps) {
  const { findings } = detail.remediationBlock;

  return (
    <section className="space-y-4 rounded-lg border border-zinc-800 bg-[#111114] p-4">
      <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3">
        <div>
          <h2 className="text-xs font-semibold text-zinc-100">Remediation & Verification</h2>
          <p className="mt-0.5 text-[0.75rem] text-zinc-500">
            Red ↔ Blue engagement, Trust Gate G1–G7, and Draft PR status
          </p>
        </div>
        <span className="font-mono text-[0.75rem] text-zinc-400 tabular-nums">
          {findings.length} finding(s)
        </span>
      </div>

      {findings.length === 0 ? (
        <p className="text-xs text-zinc-500">No findings in remediation yet.</p>
      ) : (
        <div className="space-y-4">
          {findings.map((finding) => (
            <div
              key={finding.id}
              className="space-y-3.5 rounded-md border border-zinc-800 bg-[#09090b] p-4 text-xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-medium text-zinc-100">{finding.title}</div>
                  <div className="mt-0.5 font-mono text-[0.75rem] text-zinc-500">
                    {finding.findingKey}
                    {finding.branchName ? ` · ${finding.branchName}` : ''}
                  </div>
                </div>
                <StatusPill status={finding.status} />
              </div>

              {finding.rounds.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[0.75rem] font-medium text-zinc-400">Engagement Rounds</div>
                  <div className="divide-y divide-zinc-800/60 rounded-md border border-zinc-800/80 bg-[#111114]">
                    {finding.rounds.map((r) => (
                      <div
                        key={r.round}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[0.75rem]"
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono font-medium text-zinc-200">
                            Round {r.round}
                          </span>
                          <StatusPill status={r.status} subtle />
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-zinc-500 tabular-nums">
                          <span>{r.variantsTried} variants</span>
                          {r.winningVariantIds.length > 0 && (
                            <span className="font-mono text-rose-400">
                              bypassed: {r.winningVariantIds.join(', ')}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {finding.trustReport ? (
                <TrustReportBlock report={finding.trustReport} />
              ) : (
                <div className="text-[0.75rem] text-zinc-500">
                  Trust Gate G1–G7 verification pending.
                </div>
              )}

              {finding.finalVerification && (
                <div className="flex items-center gap-2 text-[0.75rem] text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Held-out Final Verify:{' '}
                    <strong className="font-medium">
                      {finding.finalVerification.hiddenVariantsTried}
                    </strong>{' '}
                    tested,{' '}
                    <strong className="font-medium">
                      {finding.finalVerification.hiddenVariantsWon}
                    </strong>{' '}
                    won · tests pass
                  </span>
                </div>
              )}

              {finding.prUrl && (
                <div className="flex items-center justify-between border-t border-zinc-800/80 pt-3">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[0.75rem] text-zinc-300">
                    <GitPullRequest className="h-3.5 w-3.5 text-emerald-400" />
                    Draft PR #{finding.prNumber ?? '—'}
                  </span>
                  <a
                    href={finding.prUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[0.75rem] font-medium text-zinc-100 transition-colors hover:border-zinc-600 hover:bg-zinc-800"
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
