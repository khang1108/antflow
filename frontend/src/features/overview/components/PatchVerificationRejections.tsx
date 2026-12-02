import type {
  TelemetryDashboardResponse
} from '@/shared/api/telemetryApi';
import { SegmentedMeter } from '@/shared/ui/SegmentedMeter';
import { ShieldCheck } from 'lucide-react';
import {
  formatPct,
  toPercentWidth
} from '../telemetryFormatters';

const TRUST_GATE_META: ReadonlyArray<{
  id: keyof TelemetryDashboardResponse['kpis']['m4m5Trust']['checkRejections'];
  label: string;
}> = [
    { id: 'tests', label: "Fix repo's tests" },
    { id: 'judge_fixed', label: 'Judge: exploit still works' },
    { id: 'integrity', label: 'Diff integrity' },
  ];

export function PatchVerificationRejections({
  m4m5,
  gateCounts,
  maxGateRejection,
}: {
  m4m5: TelemetryDashboardResponse['kpis']['m4m5Trust'] | null;
  gateCounts: TelemetryDashboardResponse['kpis']['m4m5Trust']['checkRejections'] | undefined;
  maxGateRejection: number;
}) {
  return (
    <section className="af-island af-island-hover p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-semibold tracking-tight text-zinc-100">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            Patch verification rejections
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Bad or incomplete patches caught by each deterministic gate before human PR review
          </p>
        </div>
        {m4m5 && (
          <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400 tabular-nums">
            <span>
              Pass rate: <strong className="text-zinc-100">{formatPct(m4m5.passRatePct)}</strong>
            </span>
            <span>
              Verified: <strong className="text-emerald-400">{m4m5.verifiedCount}</strong>
            </span>
            <span>
              Rejected: <strong className="text-amber-400">{m4m5.rejectedCount}</strong>
            </span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {TRUST_GATE_META.map((gate) => {
          const count = gateCounts ? gateCounts[gate.id] : 0;
          const barPct = toPercentWidth(count, maxGateRejection);
          return (
            <div
              key={gate.id}
              className="af-subcard p-3.5"
            >
              <div className="flex items-baseline justify-between gap-1">
                <span className="font-mono text-xs font-semibold text-zinc-200">{gate.id}</span>
                <span className="font-mono text-sm font-semibold text-zinc-100 tabular-nums">
                  {gateCounts ? count : '—'}
                </span>
              </div>
              <div className="mt-0.5 mb-2.5 truncate text-[0.74rem] text-zinc-400" title={gate.label}>
                {gate.label}
              </div>
              <SegmentedMeter
                value={count > 0 ? Math.max(10, barPct) : 0}
                segments={12}
                tone={count > 0 ? 'amber' : 'zinc'}
                compact
              />
            </div>
          );
        })}
      </div>
    </section>
  );
}
