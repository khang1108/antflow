import { Timer } from 'lucide-react';
import type { IncidentMetrics } from '@contracts/index';
import { SegmentedMeter } from '@/shared/ui/SegmentedMeter';

interface ExposureClockProps {
  metrics: IncidentMetrics | null;
}

type Ratio = IncidentMetrics['m2']['attackerSuccessBefore'];

/** Baselines cited in the spec (§1, §9.3): Verizon DBIR median remediation, HackerOne average. */
const REFERENCE_DAYS = [
  { source: 'Verizon DBIR', days: 43 },
  { source: 'HackerOne', days: 62 },
];

function duration(ms: number | null): string {
  if (ms === null) return '—';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

function pct(r: Ratio): string {
  return r.pct === null ? 'no data' : `${r.pct}% (${r.numerator}/${r.denominator})`;
}

/**
 * Demo metrics measured from stored events, never estimated: M1 time to each milestone, M2 attacker
 * success before/after containment and after a canary rollback, M3 legit requests blocked, M6
 * rollback latency. "no data" means the denominator is 0, not a fake 0%.
 */
export function ExposureClock({ metrics }: ExposureClockProps) {
  if (!metrics) return null;
  const { m1, m2, m3, m6 } = metrics;
  const milestones = [
    { label: 'Contained (human-approved block)', at: m1.containedAt, ms: m1.toContainmentMs },
    { label: 'Verified fix (patch verification)', at: m1.verifiedFixAt, ms: m1.toVerifiedFixMs },
    { label: 'PR merged (not deployment evidence)', at: m1.protectedAt, ms: m1.toProtectedMs },
  ];

  return (
    <section className="af-island p-5" data-testid="exposure-clock">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
        <h2 className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
          <Timer className="h-3.5 w-3.5 text-sky-400" /> Exposure clock
        </h2>
        <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-3 py-0.5 text-[0.72rem] text-zinc-400">
          Baseline: {REFERENCE_DAYS.map((r) => `${r.days} days (${r.source})`).join(' · ')}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div className="af-subcard p-4">
          <div className="mb-2 text-[0.75rem] font-medium text-zinc-400">M1 · time from incident open</div>
          <ul className="divide-y divide-dashed divide-[var(--border-subtle-strong)] text-xs">
            {milestones.map((m) => (
              <li key={m.label} className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                <span className={m.at ? 'text-zinc-200' : 'text-zinc-400'}>{m.label}</span>
                <span className="font-mono tabular-nums text-zinc-100">{duration(m.ms)}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="af-subcard space-y-3 p-4">
          <div className="text-[0.75rem] font-medium text-zinc-400">Gateway traffic (M2 / M3 / M6)</div>
          <dl className="space-y-1.5 text-xs">
            <div className="flex justify-between gap-2"><dt className="text-zinc-400">Attacker success · before</dt><dd className="font-mono tabular-nums text-rose-300" data-testid="m2-before">{pct(m2.attackerSuccessBefore)}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-zinc-400">Attacker success · after containment</dt><dd className="font-mono tabular-nums text-emerald-300" data-testid="m2-after">{pct(m2.attackerSuccessAfterContainment)}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-zinc-400">Attacker success · after canary rollback</dt><dd className="font-mono tabular-nums text-zinc-200">{pct(m2.attackerSuccessAfterRollback)}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-zinc-400">Legit requests blocked</dt><dd className="font-mono tabular-nums text-zinc-200" data-testid="m3">{pct(m3.legitBlocked)}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-zinc-400">Canary rollback latency</dt><dd className="font-mono tabular-nums text-zinc-200" data-testid="m6">{m6.rollbackLatencyMs === null ? '—' : `${m6.rollbackLatencyMs} ms · ${m6.candidateRequestsBeforeRollback ?? 0} req on candidate`}</dd></div>
          </dl>
          {m2.attackerSuccessAfterContainment.pct !== null && (
            <SegmentedMeter
              value={Math.max(0, 100 - m2.attackerSuccessAfterContainment.pct)}
              segments={20}
              tone={m2.attackerSuccessAfterContainment.pct === 0 ? 'emerald' : 'amber'}
              compact
              label="Containment Block Effectiveness"
              valueLabel={`${(100 - m2.attackerSuccessAfterContainment.pct).toFixed(1)}%`}
            />
          )}
        </div>
      </div>
    </section>
  );
}
