import type { TelemetryDashboardResponse } from '@/shared/api/telemetryApi';
import { StatusPill } from '@/shared/ui/StatusPill';
import { FlaskConical } from 'lucide-react';
import { formatDurationMs, formatRelativeTime } from '../telemetryFormatters';

export function CanaryRollouts({
  m6,
  rollouts,
  onOpenIncident,
  nowMs,
}: {
  m6: TelemetryDashboardResponse['kpis']['m6Rollout'] | undefined;
  rollouts: TelemetryDashboardResponse['activeDefenses']['recentRollouts'];
  onOpenIncident: (id: string) => void;
  nowMs: number;
}) {
  return (
    <section className="af-island af-island-hover">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dashed border-[var(--border-subtle-strong)] px-5 py-4">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-semibold tracking-tight text-zinc-100">
            <FlaskConical className="h-4 w-4 text-zinc-300" />
            Staging Canary Rollouts &amp; M6 Rollback Latency
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Pre-merge canary runs comparing candidate patches against stable traffic on 127.0.0.1
          </p>
        </div>
        {m6 && (
          <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400 tabular-nums">
            <span>
              Median rollback:{' '}
              <strong className="font-mono text-zinc-100">
                {formatDurationMs(m6.medianRollbackLatencyMs)}
              </strong>
            </span>
            <span className="text-emerald-400">{m6.passedCount} passed</span>
            <span className={m6.rolledBackCount > 0 ? 'text-rose-400' : 'text-zinc-400'}>
              {m6.rolledBackCount} rolled back
            </span>
            {m6.activeCount > 0 && <span className="text-zinc-200">{m6.activeCount} active</span>}
          </div>
        )}
      </div>

      {rollouts.length === 0 ? (
        <div className="px-5 py-8 text-center text-xs text-zinc-400">
          No staging canary rollouts recorded in this window.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-dashed border-[var(--border-subtle-strong)] text-[0.72rem] text-zinc-400">
                <th className="px-5 py-3 font-medium">Target / Finding</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Weight</th>
                <th className="px-4 py-3 font-medium">M6 Rollback</th>
                <th className="px-4 py-3 font-medium">Notes</th>
                <th className="px-5 py-3 text-right font-medium">Started</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dashed divide-[var(--border-subtle-strong)]">
              {rollouts.map((r) => (
                <tr
                  key={r.id}
                  onClick={() => onOpenIncident(r.incidentId)}
                  className="cursor-pointer transition-colors hover:bg-[#191922]"
                >
                  <td className="px-5 py-3">
                    <div className="font-mono text-zinc-200">{r.targetId}</div>
                    <div className="font-mono text-[0.72rem] text-zinc-400">{r.findingId}</div>
                  </td>
                  <td className="px-4 py-3">
                    <StatusPill status={r.status} subtle />
                  </td>
                  <td className="px-4 py-3 font-mono text-zinc-300 tabular-nums">
                    {r.currentWeightPct !== null ? `${r.currentWeightPct}%` : '—'}
                  </td>
                  <td className="px-4 py-3 font-mono text-zinc-300 tabular-nums">
                    {formatDurationMs(r.rollbackLatencyMs)}
                  </td>
                  <td className="max-w-xs truncate px-4 py-3 text-zinc-400">
                    {r.rollbackReason ?? 'Healthy'}
                  </td>
                  <td className="px-5 py-3 text-right font-mono text-[0.72rem] text-zinc-400 tabular-nums">
                    {formatRelativeTime(r.startedAt, nowMs)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
