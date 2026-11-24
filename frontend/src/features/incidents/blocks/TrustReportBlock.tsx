import { AlertTriangle, CheckCircle2, Lock, XCircle } from 'lucide-react';
import type { TrustGateId, TrustReport } from '@contracts/index';
import { StatusPill } from '@/shared/ui/StatusPill';

// Mirrors the backend gate definitions (trustGate.ts). G3 is a count only: held-out content never reaches the UI.
const GATE_LABELS: Record<TrustGateId, string> = {
  G1: 'Original exploit',
  G2: 'Public & Red variants',
  G3: 'Held-out variants (count only)',
  G4: 'Target tests',
  G5: 'App health & invariants',
  G6: 'Diff scope',
  G7: 'Diff integrity',
};

const GATE_IDS: readonly TrustGateId[] = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7'];

interface TrustReportBlockProps {
  report: TrustReport;
}

export function TrustReportBlock({ report }: TrustReportBlockProps) {
  const verified = report.verdict === 'verified';

  return (
    <div className="space-y-3 rounded-md border border-zinc-800 bg-[#111114] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-[0.75rem] font-semibold text-zinc-200">Trust Gate G1–G7</span>
          <StatusPill status={verified ? 'verified' : 'failed'} subtle />
          {report.changeClass && (
            <span className="text-[0.75rem] text-zinc-400">
              Class: <span className="font-mono text-zinc-200">{report.changeClass}</span>
            </span>
          )}
          {report.autonomyLevel !== null && (
            <span className="inline-flex items-center gap-1 text-[0.75rem] text-zinc-400">
              <Lock className="h-3 w-3 text-zinc-500" />
              Level {report.autonomyLevel}
              {report.autonomyLevel === 2 ? ' (auto-merge eligible)' : ' (human approval)'}
            </span>
          )}
        </div>
        <span className="font-mono text-[0.6875rem] text-zinc-500" title={report.diffSha256}>
          diff:{report.diffSha256.slice(0, 12)}
        </span>
      </div>

      {(report.changeClassReasons.length > 0 || report.autonomyReason) && (
        <div className="space-y-0.5 text-[0.75rem] text-zinc-400">
          {report.changeClassReasons.length > 0 && (
            <p>
              <span className="text-zinc-500">Classification: </span>
              {report.changeClassReasons.join(' · ')}
            </p>
          )}
          {report.autonomyReason && (
            <p>
              <span className="text-zinc-500">Autonomy: </span>
              {report.autonomyReason}
            </p>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {GATE_IDS.map((id) => {
          const gate = report.gates.find((g) => g.id === id) ?? {
            id,
            passed: false,
            detail: 'not run',
          };
          return (
            <div
              key={gate.id}
              className="flex items-start gap-2 rounded border border-zinc-800/80 bg-[#09090b] px-2.5 py-1.5 text-[0.75rem]"
            >
              {gate.passed ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
              ) : (
                <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono font-medium text-zinc-200">
                    {gate.id} · {GATE_LABELS[gate.id]}
                  </span>
                  <span className={gate.passed ? 'text-[0.6875rem] text-emerald-400' : 'text-[0.6875rem] text-rose-400'}>
                    {gate.passed ? 'pass' : 'fail'}
                  </span>
                </div>
                <p className="mt-0.5 break-words text-[0.6875rem] text-zinc-500">{gate.detail}</p>
              </div>
            </div>
          );
        })}
      </div>

      {report.warnings.length > 0 && (
        <div className="flex items-start gap-2 rounded border border-zinc-800 border-l-2 border-l-amber-400 bg-[#09090b] px-2.5 py-1.5 text-[0.75rem] text-amber-300/90">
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
