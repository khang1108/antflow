import { AlertTriangle, CheckCircle2, Lock, XCircle } from 'lucide-react';
import type { TrustReport, VerificationCheckId } from '@contracts/index';
import { SegmentedMeter } from '@/shared/ui/SegmentedMeter';
import { StatusPill } from '@/shared/ui/StatusPill';

// Design §9: a patch is verified by three checks in order. Older reports carry the retired Trust
// Gate ids (G1–G7); they are shown as recorded, under their old id.
const CHECK_LABELS: Record<VerificationCheckId, string> = {
  tests: "Fix repo's own tests",
  judge_fixed: 'Arbiter-judge: exploit no longer works',
  integrity: 'Diff integrity',
};
const CHECK_IDS: readonly VerificationCheckId[] = ['tests', 'judge_fixed', 'integrity'];

function checkLabel(id: string): string {
  return (CHECK_LABELS as Record<string, string>)[id] ?? `${id} (retired Trust Gate check)`;
}

interface TrustReportBlockProps {
  report: TrustReport;
}

export function TrustReportBlock({ report }: TrustReportBlockProps) {
  const verified = report.verdict === 'verified';
  const legacy = report.gates.length > 0 && report.gates.every((g) => !(CHECK_IDS as readonly string[]).includes(g.id));
  const ids: readonly string[] = legacy ? report.gates.map((g) => g.id) : CHECK_IDS;
  const passedCount = ids.filter((id) => report.gates.find((g) => g.id === id)?.passed).length;
  const passPct = Math.round((passedCount / Math.max(1, ids.length)) * 100);

  return (
    <div className="space-y-3.5 rounded-2xl border border-[var(--border-subtle-strong)] bg-[#121217] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-[0.75rem] font-semibold text-zinc-200">{legacy ? 'Trust Gate (retired)' : 'Patch verification'}</span>
          <StatusPill status={verified ? 'verified' : 'failed'} />
          {report.changeClass && (
            <span className="text-[0.75rem] text-zinc-400">
              Class: <span className="font-mono text-zinc-200">{report.changeClass}</span>
            </span>
          )}
          {report.autonomyLevel !== null && (
            <span className="inline-flex items-center gap-1 text-[0.75rem] text-zinc-400">
              <Lock className="h-3 w-3 text-zinc-400" />
              Level {report.autonomyLevel}
              {report.autonomyLevel === 2 ? ' (staging canary)' : ' (proposal / human review)'}
            </span>
          )}
        </div>
        <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-400" title={report.diffSha256}>
          diff:{report.diffSha256.slice(0, 12)}
        </span>
      </div>

      <SegmentedMeter
        value={passPct}
        segments={21}
        tone={verified ? 'emerald' : 'amber'}
        compact
        label="Checks passed"
        valueLabel={`${passedCount}/${ids.length} passed`}
      />

      {(report.changeClassReasons.length > 0 || report.autonomyReason) && (
        <div className="space-y-0.5 text-[0.75rem] text-zinc-400">
          {report.changeClassReasons.length > 0 && (
            <p>
              <span className="text-zinc-400">Classification: </span>
              {report.changeClassReasons.join(' · ')}
            </p>
          )}
          {report.autonomyReason && (
            <p>
              <span className="text-zinc-400">Autonomy: </span>
              {report.autonomyReason}
            </p>
          )}
        </div>
      )}

      {report.judgeSessionId && (
        <p className="text-[0.6875rem] text-zinc-500">
          Judge session <span className="font-mono text-zinc-400">{report.judgeSessionId}</span> (its cited requests are on the campaign page).
        </p>
      )}

      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {ids.map((id) => {
          const gate = report.gates.find((g) => g.id === id) ?? {
            id,
            passed: false,
            detail: 'not run',
          };
          return (
            <div
              key={gate.id}
              className="flex items-start gap-2 rounded-2xl border border-[var(--border-subtle-strong)] bg-[#17171e] px-3 py-2 text-[0.75rem]"
            >
              {gate.passed ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
              ) : (
                <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono font-medium text-zinc-200">
                    {checkLabel(gate.id)}
                  </span>
                  <span className={gate.passed ? 'text-[0.6875rem] text-emerald-400' : 'text-[0.6875rem] text-rose-400'}>
                    {gate.passed ? 'pass' : 'fail'}
                  </span>
                </div>
                <p className="mt-0.5 break-words text-[0.6875rem] text-zinc-400">{gate.detail}</p>
              </div>
            </div>
          );
        })}
      </div>

      {report.advisoryReview && (
        <div
          data-testid="gatekeeper-advisory-review"
          className="space-y-2 rounded-2xl border border-[var(--border-subtle-strong)] bg-[#17171e] px-3.5 py-3 text-[0.75rem]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-zinc-200">{report.advisoryReview.workerDisplayName}</span>
              <span
                className={
                  report.advisoryReview.verdict === 'PASS_ADVISORY'
                    ? 'rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[0.6875rem] text-emerald-300'
                    : report.advisoryReview.verdict === 'WARN_NEEDS_ATTENTION'
                      ? 'rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 font-mono text-[0.6875rem] text-amber-300'
                      : 'rounded-full border border-rose-500/30 bg-rose-500/10 px-2.5 py-0.5 font-mono text-[0.6875rem] text-rose-300'
                }
              >
                {report.advisoryReview.verdict}
              </span>
            </div>
            <span className="font-mono text-[0.6875rem] text-zinc-400">
              {report.advisoryReview.focusPolicyRef}
            </span>
          </div>
          {report.advisoryReview.summaryMarkdown && (
            <p className="break-words text-zinc-300">{report.advisoryReview.summaryMarkdown}</p>
          )}
          {report.advisoryReview.findings.length > 0 && (
            <ul className="space-y-1.5 border-t border-dashed border-[var(--border-subtle-strong)] pt-2">
              {report.advisoryReview.findings.map((item, idx) => (
                <li key={`${item.ruleRef}-${idx}`} className="space-y-0.5 text-[0.75rem]">
                  <div className="flex items-center gap-2 font-mono text-[0.6875rem]">
                    <span className="text-zinc-400">{item.ruleRef}</span>
                    <span className="text-amber-300">{item.severity}</span>
                  </div>
                  <p className="text-zinc-400">{item.rationale}</p>
                  <p className="text-zinc-400">Action: {item.recommendedAction}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {report.warnings.length > 0 && (
        <div className="flex items-start gap-2 rounded-2xl border border-[#27272f] border-l-2 border-l-amber-400 bg-[#17171e] px-3 py-2 text-[0.75rem] text-amber-300/90">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
          <div className="space-y-0.5">
            {report.warnings.map((w, idx) => (
              <div key={idx}>{w}</div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
