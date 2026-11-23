import { AlertTriangle, CheckCircle2, Lock, ShieldCheck, XCircle } from 'lucide-react';
import type { TrustGateId, TrustReport } from '@contracts/index';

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
    <div className="space-y-2.5 rounded-lg border border-white/[0.08] bg-[#0d1728]/90 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <ShieldCheck className={`h-3.5 w-3.5 ${verified ? 'text-emerald-400' : 'text-rose-400'}`} />
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-200">
            Trust Gate G1–G7
          </span>
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
              verified
                ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                : 'bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/30'
            }`}
          >
            {verified ? 'verified' : 'failed'}
          </span>
        </div>
        <span className="font-mono text-[10px] text-slate-400" title={report.diffSha256}>
          diff:{report.diffSha256.slice(0, 12)}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-[10px]">
        {report.changeClass && (
          <span
            className={`rounded border px-2 py-0.5 font-medium ${
              report.changeClass === 'stateless'
                ? 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
            }`}
          >
            Change class: {report.changeClass}
          </span>
        )}
        {report.autonomyLevel !== null && (
          <span
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-medium ${
              report.autonomyLevel === 2
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-slate-500/30 bg-slate-500/10 text-slate-300'
            }`}
          >
            <Lock className="h-2.5 w-2.5" />
            Level {report.autonomyLevel}{' '}
            {report.autonomyLevel === 2 ? '· Auto-merge eligible' : '· Human approval required'}
          </span>
        )}
      </div>

      {report.changeClassReasons.length > 0 && (
        <p className="text-[11px] leading-relaxed text-slate-400">
          <span className="text-slate-500">Classification: </span>
          {report.changeClassReasons.join(' · ')}
        </p>
      )}
      {report.autonomyReason && (
        <p className="text-[11px] leading-relaxed text-slate-400">
          <span className="text-slate-500">Autonomy: </span>
          {report.autonomyReason}
        </p>
      )}

      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {GATE_IDS.map((id) => {
          // Fail closed: a gate that never reported is shown as failed, never as passed.
          const gate = report.gates.find((g) => g.id === id) ?? {
            id,
            passed: false,
            detail: 'not run',
          };
          return (
          <div
            key={gate.id}
            className="flex items-start gap-2 rounded border border-white/[0.06] bg-[#09101d] px-2.5 py-1.5 text-[11px]"
          >
            {gate.passed ? (
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
            ) : (
              <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-1">
                <span className="font-mono font-semibold text-slate-200">
                  {gate.id} · {GATE_LABELS[gate.id]}
                </span>
                <span className={gate.passed ? 'text-[10px] text-emerald-300' : 'text-[10px] text-rose-300'}>
                  {gate.passed ? 'pass' : 'fail'}
                </span>
              </div>
              <p className="mt-0.5 break-words text-[10px] text-slate-400">{gate.detail}</p>
            </div>
          </div>
          );
        })}
      </div>

      {report.warnings.length > 0 && (
        <div className="flex items-start gap-1.5 rounded border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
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
