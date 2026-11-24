import { useEffect, useState } from 'react';
import { Pause, Play, ShieldCheck, Terminal } from 'lucide-react';
import { PIPELINE_STAGES, type PipelineLogLine } from './landingData';

const TAG_STYLES: Record<PipelineLogLine['tag'], string> = {
  INTAKE: 'text-zinc-300',
  GRAPH: 'text-[#fb923c]',
  RED: 'text-rose-400',
  BLUE: 'text-emerald-400',
  GATE: 'text-amber-300',
  PR: 'text-emerald-300',
};

const TONE_STYLES = {
  default: 'text-zinc-100',
  orange: 'text-[#fb923c]',
  emerald: 'text-emerald-400',
  amber: 'text-amber-300',
} as const;

export function InteractivePipelineDemo() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % PIPELINE_STAGES.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [isPlaying]);

  const stage = PIPELINE_STAGES[activeIndex] ?? PIPELINE_STAGES[0];
  if (!stage) return null;

  return (
    <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0d0d10]/95 shadow-2xl shadow-black/80 backdrop-blur-sm">
      {/* Workbench top bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] bg-[#111114] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-1.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
            <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
            <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
          </div>
          <span className="ml-1 inline-flex items-center gap-1.5 font-mono text-xs text-zinc-400">
            <Terminal className="h-3.5 w-3.5 text-[#fb923c]" />
            antflow · session/9a2f · finledger-pay
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#f97316]/30 bg-[#f97316]/10 px-2.5 py-0.5 font-mono text-[11px] text-[#fb923c]">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#fb923c]" />
            --network=none
          </span>
          <button
            type="button"
            onClick={() => setIsPlaying((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-300 transition-colors hover:border-white/20 hover:text-white"
            aria-label={isPlaying ? 'Pause pipeline walkthrough' : 'Play pipeline walkthrough'}
          >
            {isPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            {isPlaying ? 'Pause' : 'Play'}
          </button>
        </div>
      </div>

      {/* Stage selector tabs */}
      <div
        className="grid grid-cols-2 border-b border-white/[0.06] bg-[#0b0b0e] sm:grid-cols-5"
        role="tablist"
        aria-label="AntFlow pipeline stages"
      >
        {PIPELINE_STAGES.map((item, idx) => {
          const isActive = idx === activeIndex;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => {
                setActiveIndex(idx);
                setIsPlaying(false);
              }}
              className={`relative flex items-center gap-2 px-3.5 py-2.5 text-left transition-colors ${
                isActive
                  ? 'bg-zinc-900/80 text-white'
                  : 'text-zinc-500 hover:bg-zinc-900/30 hover:text-zinc-300'
              }`}
            >
              <span
                className={`font-mono text-[11px] ${
                  isActive ? 'text-[#fb923c]' : 'text-zinc-600'
                }`}
              >
                {item.step}
              </span>
              <span className="truncate text-xs font-medium">{item.shortTitle}</span>

              {isActive && (
                <span
                  key={`${item.id}-${isPlaying ? 'play' : 'pause'}`}
                  aria-hidden="true"
                  className={`absolute inset-x-0 bottom-0 h-[2px] bg-[#fb923c] ${
                    isPlaying ? 'landing-progress-bar' : ''
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Two-pane execution view */}
      <div
        key={stage.id}
        className="landing-fade-up grid divide-y divide-white/[0.06] lg:grid-cols-12 lg:divide-x lg:divide-y-0"
      >
        {/* Left: Terminal trace */}
        <div className="p-5 lg:col-span-7">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-100">{stage.title}</span>
            <span className="rounded border border-white/[0.08] bg-zinc-900 px-2 py-0.5 font-mono text-[11px] text-[#fb923c]">
              {stage.verdict}
            </span>
          </div>
          <p className="mb-4 text-xs text-zinc-400">{stage.summary}</p>

          <div className="space-y-2 rounded-lg border border-white/[0.06] bg-[#08080a] p-3.5 font-mono text-xs">
            {stage.logs.map((line, lineIdx) => (
              <div
                key={`${line.time}-${line.message}`}
                style={{ animationDelay: `${lineIdx * 60}ms` }}
                className="landing-fade-up flex items-start gap-2.5 leading-relaxed"
              >
                <span className="shrink-0 text-zinc-600">{line.time}</span>
                <span className={`shrink-0 font-semibold ${TAG_STYLES[line.tag]}`}>
                  [{line.tag}]
                </span>
                <span className="text-zinc-200">{line.message}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Right: Stage telemetry */}
        <div className="flex flex-col justify-between bg-[#0f0f13] p-5 lg:col-span-5">
          <div>
            <div className="mb-3 flex items-center justify-between">
              <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                Telemetry
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-zinc-300">
                <ShieldCheck className="h-3.5 w-3.5 text-[#fb923c]" />
                {stage.worker}
              </span>
            </div>

            <div className="space-y-2.5">
              {stage.telemetry.map((metric) => (
                <div
                  key={metric.label}
                  className="flex items-center justify-between rounded-lg border border-white/[0.06] bg-[#141418] px-3 py-2.5 transition-colors hover:border-white/[0.12]"
                >
                  <span className="text-xs text-zinc-400">{metric.label}</span>
                  <span
                    className={`font-mono text-xs font-medium ${
                      TONE_STYLES[metric.tone ?? 'default']
                    }`}
                  >
                    {metric.value}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between border-t border-white/[0.06] pt-3 text-[11px] text-zinc-500">
            <span>Tier: {stage.tier}</span>
            <span className="font-mono text-zinc-400">{stage.sandbox}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
