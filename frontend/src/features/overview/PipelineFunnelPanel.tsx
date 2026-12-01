import { ArrowRight } from 'lucide-react';
import type { TelemetryDashboardResponse } from '@/shared/api/telemetryApi';
import type { AppRoute } from '@/store/useWorkforceStore';
import { Button } from '@/shared/ui/Button';
import { SegmentedMeter, type SegmentedMeterTone } from '@/shared/ui/SegmentedMeter';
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

const METER_TONE: Record<PipelineFunnelStageRow['barTone'], SegmentedMeterTone> = {
  zinc: 'zinc',
  platinum: 'zinc',
  amber: 'amber',
  emerald: 'emerald',
  rose: 'rose',
};

export function PipelineFunnelPanel({ funnel, onNavigate }: PipelineFunnelPanelProps) {
  const summary = funnel ? buildPipelineFunnelSummary(funnel) : null;

  return (
    <section className="af-island af-island-hover flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
            Security Intake &amp; Triage Funnel
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            How advisories, audits, and runtime alerts progress to verified fixes
          </p>
        </div>
        <Button variant="secondary" size="xs" onClick={() => onNavigate('incidents')}>
          All incidents <ArrowRight className="h-3 w-3" />
        </Button>
      </div>

      {!summary ? (
        <div className="px-5 py-8 text-center text-xs text-zinc-400">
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
                className="af-subcard px-3 py-2.5 text-left transition-colors hover:border-zinc-600 hover:bg-[#1c1c24]"
              >
                <div className="truncate text-[0.72rem] text-zinc-400">{src.label}</div>
                <div className="mt-0.5 flex items-baseline gap-1.5 tabular-nums">
                  <span className="text-sm font-semibold text-zinc-100">{src.count}</span>
                  <span className="text-xs text-zinc-400">
                    {formatPct(src.sharePct, 0)}
                  </span>
                </div>
              </button>
            ))}
          </div>

          {/* Segmented stage meters */}
          <div className="space-y-1.5">
            {summary.stages.map((stage) => {
              const widthPct = toPercentWidth(stage.count, summary.totalIntake);
              return (
                <button
                  key={stage.key}
                  type="button"
                  title={stage.caption}
                  onClick={() => onNavigate(stage.targetRoute)}
                  className="af-row-capsule group block w-full px-2.5 py-2 text-left"
                >
                  <SegmentedMeter
                    value={stage.count > 0 ? Math.max(4, widthPct) : 0}
                    segments={22}
                    tone={METER_TONE[stage.barTone]}
                    compact
                    label={
                      <span>
                        <span className="font-medium text-zinc-200 group-hover:text-white">
                          {stage.label}
                        </span>
                        <span className="ml-2 text-[0.74rem] font-normal text-zinc-400">
                          {stage.caption}
                        </span>
                      </span>
                    }
                    valueLabel={
                      <span>
                        {stage.count}{' '}
                        <span className="ml-1 text-zinc-400">
                          {formatPct(stage.sharePct, 0)}
                        </span>
                      </span>
                    }
                  />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
