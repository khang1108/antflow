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
    <section className="flex flex-col rounded-2xl border border-white/[0.07] bg-gradient-to-b from-[#161826] via-[#131521] to-[#10111a] shadow-[0_12px_32px_-16px_rgba(0,0,0,0.7)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-white">Security Intake &amp; Triage Funnel</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            How CVE advisories, code audits, and runtime alerts progress to verified fixes
          </p>
        </div>
        <Button variant="ghost" size="xs" onClick={() => onNavigate('incidents')}>
          All incidents <ArrowRight className="h-3 w-3" />
        </Button>
      </div>

      {!summary ? (
        <div className="px-5 py-8 text-center text-xs text-slate-400">
          Loading pipeline funnel…
        </div>
      ) : (
        <div className="space-y-4 p-5">
          {/* 3-source intake breakdown */}
          <div className="grid grid-cols-3 gap-2.5">
            {summary.sources.map((src) => (
              <button
                key={src.key}
                type="button"
                onClick={() => onNavigate(src.key === 'cve' ? 'watchdog' : 'incidents')}
                className="rounded-xl border border-white/[0.07] bg-[#0e1019]/80 px-3 py-2.5 text-left transition-colors hover:border-white/20 hover:bg-white/[0.03]"
              >
                <div className="truncate text-xs text-slate-400">{src.label}</div>
                <div className="mt-0.5 flex items-baseline gap-1.5 tabular-nums">
                  <span className="text-sm font-semibold text-white">{src.count}</span>
                  <span className="text-xs text-slate-400">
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
                  className="group block w-full rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-white/[0.03]"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <span className="font-medium text-slate-200 group-hover:text-white">
                        {stage.label}
                      </span>
                      <span className="ml-2 hidden text-xs text-slate-400 sm:inline">
                        {stage.caption}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-baseline gap-2 tabular-nums">
                      <span className="font-mono text-xs font-medium text-white">
                        {stage.count}
                      </span>
                      <span className="w-11 text-right text-xs text-slate-400">
                        {formatPct(stage.sharePct, 0)}
                      </span>
                    </div>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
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
