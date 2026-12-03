import type {
  TelemetryDashboardResponse
} from '@/shared/api/telemetryApi';
import {
  formatCompactNumber,
  formatDurationMs
} from '../telemetryFormatters';

export function OperationsCostSummary({
  m7m8,
}: {
  m7m8: TelemetryDashboardResponse['kpis']['m7m8Operations'] | null;
}) {
  return (
    <div className="af-island overflow-hidden">
      <div className="grid grid-cols-1 divide-y divide-dashed divide-[var(--border-subtle-strong)] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="px-5 py-4 transition-colors hover:bg-[#16161d]/60">
          <div className="text-xs font-medium text-zinc-400">Fixes Without AI</div>
          <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-bold text-emerald-400">
              {m7m8 ? `${m7m8.deterministicZeroTokenFixes}` : '—'}
            </span>
            <span className="text-xs text-zinc-400">
              of {m7m8 ? m7m8.totalVerifiedFixes : '—'} verified fixes
            </span>
          </div>
          <p className="mt-1 text-[0.72rem] text-zinc-400">
            See how many fixes needed no AI.
          </p>
        </div>

        <div className="px-5 py-4 transition-colors hover:bg-[#16161d]/60">
          <div className="text-xs font-medium text-zinc-400">Resource Usage</div>
          <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-bold text-zinc-100">
              {m7m8 ? formatCompactNumber(m7m8.inputTokens + m7m8.outputTokens) : '—'}
            </span>
            <span className="text-xs text-zinc-400">
              tokens · {m7m8 ? `${m7m8.sandboxRuns} sandbox runs` : '—'}
            </span>
          </div>
          <p className="mt-1 text-[0.72rem] text-zinc-400 tabular-nums">
            {m7m8
              ? `In ${formatCompactNumber(m7m8.inputTokens)} / Out ${formatCompactNumber(
                m7m8.outputTokens,
              )} · ${formatDurationMs(m7m8.sandboxMs)}`
              : 'Loading usage…'}
          </p>
        </div>

        <div className="px-5 py-4 transition-colors hover:bg-[#16161d]/60">
          <div className="text-xs font-medium text-zinc-400">Permission Checks</div>
          <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-bold text-emerald-400">
              {m7m8 ? m7m8.iamUnauthorizedSuccessCount : '—'}
            </span>
            <span className="text-xs text-zinc-400">unauthorized actions</span>
          </div>
          <p className="mt-1 text-[0.72rem] text-zinc-400 tabular-nums">
            {m7m8 ? `${m7m8.iamDeniedCount} actions blocked` : '—'}
          </p>
        </div>
      </div>
    </div>
  );
}
