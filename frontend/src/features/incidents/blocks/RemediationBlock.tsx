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
    <section className="af-island space-y-4 p-5">
      <div className="flex items-center justify-between border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
        <div>
          <h2 className="text-xs font-semibold text-zinc-100">Remediation & Verification</h2>
          <p className="mt-0.5 text-[0.75rem] text-zinc-400">
            Red ↔ Blue engagement, patch verification (tests → arbiter-judge → integrity), and Draft PR status
          </p>
        </div>
        <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.72rem] text-zinc-300 tabular-nums">
          {findings.length} finding(s)
        </span>
      </div>

      {findings.length === 0 ? (
        <p className="text-xs text-zinc-400">No findings in remediation yet.</p>
      ) : (
        <div className="space-y-4">
          {findings.map((finding) => (
            <div
              key={finding.id}
              className="af-subcard space-y-3.5 p-4 text-xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-semibold text-zinc-100">{finding.title}</div>
                  <div className="mt-0.5 font-mono text-[0.75rem] text-zinc-400">
                    {finding.findingKey}
                    {finding.branchName ? ` · ${finding.branchName}` : ''}
                  </div>
                </div>
                <StatusPill status={finding.status} />
              </div>

              {finding.rounds.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[0.75rem] font-medium text-zinc-400">Engagement Rounds</div>
                  <div className="divide-y divide-dashed divide-[var(--border-subtle-strong)] rounded-2xl border border-[var(--border-subtle-strong)] bg-[#121217]">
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
                        <div className="flex flex-wrap items-center gap-2 text-zinc-400 tabular-nums">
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
                <div className="text-[0.75rem] text-zinc-400">
                  Patch verification pending (tests → arbiter-judge → diff integrity).
                </div>
              )}

              {finding.finalVerification && (
                <div className="flex items-center gap-2 text-[0.75rem] text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Verified (design §9): tests pass · arbiter-judge{' '}
                    <strong className="font-medium">{finding.finalVerification.judgeVerdict}</strong>{' '}
                    <span className="font-mono text-zinc-400">{finding.finalVerification.judgeSessionId}</span>
                    {finding.finalVerification.verifiedOn.length > 0 && (
                      <>
                        {' '}on{' '}
                        {finding.finalVerification.verifiedOn
                          .map((m) => `${m.targetId}${m.patched ? ' (patched)' : ''}@${m.commitSha?.slice(0, 7) ?? 'base'}`)
                          .join(', ')}
                      </>
                    )}
                  </span>
                </div>
              )}

              {finding.prUrl && (
                <div className="flex items-center justify-between border-t border-dashed border-[var(--border-subtle-strong)] pt-3">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[0.75rem] text-zinc-300">
                    <GitPullRequest className="h-3.5 w-3.5 text-emerald-400" />
                    Draft PR #{finding.prNumber ?? '—'}
                  </span>
                  <a
                    href={finding.prUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#2c2c35] bg-[#1b1b23] px-3 py-1 text-[0.75rem] font-medium text-zinc-100 transition-colors hover:border-zinc-500 hover:bg-[#24242f]"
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
