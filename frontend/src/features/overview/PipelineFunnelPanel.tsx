import { ArrowRight } from 'lucide-react';
import type { TelemetryDashboardResponse } from '@/shared/api/telemetryApi';
import type { AppRoute } from '@/store/useWorkforceStore';
import { Button } from '@/shared/ui/Button';
import {
  buildPipelineFunnelSummary,
  formatPct,
  toPercentWidth,
  type PipelineFunnelStageRow,
} from './telemetryFormatters';

interface PipelineFunnelPanelProps {
  funnel: TelemetryDashboardResponse['pipelineFunnel'] | null;
  onNavigate: (route: AppRoute) => void;
}

const BAR_CLASS: Record<PipelineFunnelStageRow['barTone'], string> = {
  zinc: 'bg-zinc-500',
  sky: 'bg-sky-400',
  amber: 'bg-amber-400',
  emerald: 'bg-emerald-400',
  rose: 'bg-rose-400',
};

export function PipelineFunnelPanel({ funnel, onNavigate }: PipelineFunnelPanelProps) {
  const summary = funnel ? buildPipelineFunnelSummary(funnel) : null;

  return (
    <section className="flex flex-col rounded-lg border border-zinc-800 bg-[#111114]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 px-4 py-3">
        <div>
          <h2 className="text-xs font-semibold text-zinc-100">Security Intake &amp; Triage Funnel</h2>
          <p className="text-[0.75rem] text-zinc-500">
            How CVE advisories, code audits, and runtime alerts progress to verified fixes
          </p>
        </div>
        <Button variant="ghost" size="xs" onClick={() => onNavigate('incidents')}>
          All incidents <ArrowRight className="h-3 w-3" />
        </Button>
      </div>

      {!summary ? (
        <div className="px-4 py-8 text-center text-xs text-zinc-500">
          Loading pipeline funnel…
        </div>
      ) : (
        <div className="space-y-4 p-4">
          {/* 3-source intake breakdown */}
          <div className="grid grid-cols-3 gap-2">
            {summary.sources.map((src) => (
              <button
                key={src.key}
                type="button"
                onClick={() => onNavigate(src.key === 'cve' ? 'watchdog' : 'incidents')}
                className="rounded-md border border-zinc-800/80 bg-[#09090b] px-3 py-2 text-left transition-colors hover:border-zinc-700 hover:bg-[#17171b]"
              >
                <div className="truncate text-[0.75rem] text-zinc-400">{src.label}</div>
                <div className="mt-0.5 flex items-baseline gap-1.5 tabular-nums">
                  <span className="text-sm font-semibold text-zinc-100">{src.count}</span>
                  <span className="text-[0.75rem] text-zinc-500">
                    {formatPct(src.sharePct, 0)}
                  </span>
                </div>
              </button>
            ))}
          </div>

          {/* Stage bars */}
          <div className="space-y-2.5">
            {summary.stages.map((stage) => {
              const widthPct = toPercentWidth(stage.count, summary.totalIntake);
              return (
                <button
                  key={stage.key}
                  type="button"
                  onClick={() => onNavigate(stage.targetRoute)}
                  className="group block w-full rounded-md px-2 py-1.5 text-left transition-colors hover:bg-zinc-800/40"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <span className="font-medium text-zinc-200 group-hover:text-zinc-50">
                        {stage.label}
                      </span>
                      <span className="ml-2 hidden text-[0.75rem] text-zinc-500 sm:inline">
                        {stage.caption}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-baseline gap-2 tabular-nums">
                      <span className="font-mono text-xs font-medium text-zinc-100">
                        {stage.count}
                      </span>
                      <span className="w-11 text-right text-[0.75rem] text-zinc-500">
                        {formatPct(stage.sharePct, 0)}
                      </span>
                    </div>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-900">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${BAR_CLASS[stage.barTone]}`}
                      style={{ width: `${stage.count > 0 ? Math.max(3, widthPct) : 0}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
