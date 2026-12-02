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
          <div className="text-xs font-medium text-zinc-400">Deterministic 0-token fixes</div>
          <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-bold text-emerald-400">
              {m7m8 ? `${m7m8.deterministicZeroTokenFixes}` : '—'}
            </span>
            <span className="text-xs text-zinc-400">
              of {m7m8 ? m7m8.totalVerifiedFixes : '—'} verified fixes
            </span>
          </div>
          <p className="mt-1 text-[0.72rem] text-zinc-400">
            Resolved via rules &amp; AST codemods without LLM inference
          </p>
        </div>

        <div className="px-5 py-4 transition-colors hover:bg-[#16161d]/60">
          <div className="text-xs font-medium text-zinc-400">Token &amp; Sandbox Footprint</div>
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
              : 'Loading compute metrics…'}
          </p>
        </div>

        <div className="px-5 py-4 transition-colors hover:bg-[#16161d]/60">
          <div className="text-xs font-medium text-zinc-400">Agent Scope Guard · M8</div>
          <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-bold text-emerald-400">
              {m7m8 ? m7m8.iamUnauthorizedSuccessCount : '—'}
            </span>
            <span className="text-xs text-zinc-400">unauthorized tool executions</span>
          </div>
          <p className="mt-1 text-[0.72rem] text-zinc-400 tabular-nums">
            {m7m8 ? `${m7m8.iamDeniedCount} scope denial(s) enforced` : '—'}
          </p>
        </div>
      </div>
    </div>
  );
}
