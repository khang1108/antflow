import { useEffect, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import {
  PIPELINE_STAGES,
  TRUST_GATES,
  type PipelineTelemetryTone,
} from './landingData';

const TONE_STYLES: Record<PipelineTelemetryTone, string> = {
  default: 'text-[#f4f4f5]',
  orange: 'text-[#fb923c]',
  emerald: 'text-emerald-300',
  amber: 'text-amber-300',
  cyan: 'text-cyan-300',
  rose: 'text-rose-300',
};

export function InteractivePipelineDemo() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [reducedMotion] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [isPlaying, setIsPlaying] = useState(() => !reducedMotion);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % PIPELINE_STAGES.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [isPlaying]);

  const stage = PIPELINE_STAGES[activeIndex] ?? PIPELINE_STAGES[0];
  if (!stage) return null;

  const handleSelectStage = (index: number) => {
    setActiveIndex(index);
    setIsPlaying(false);
  };

  const handleStep = (delta: number) => {
    setIsPlaying(false);
    setActiveIndex((prev) => (prev + delta + PIPELINE_STAGES.length) % PIPELINE_STAGES.length);
  };

  return (
    <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-12 lg:gap-12">
      {/* Left 5 columns: Editorial heading, lead copy, and interactive stage list */}
      <div data-reveal className="lg:col-span-5">
        <h2
          className="text-3xl font-semibold tracking-tight text-[#f4f4f5] sm:text-4xl"
          style={{ textWrap: 'balance' }}
        >
          Five stages from signal to Draft PR
        </h2>
        <p className="mt-4 text-base leading-relaxed text-zinc-300">
          Every CVE advisory, diff audit, and Gateway traffic cluster travels through
          zero-token AST reachability, isolated Docker verification, and seven
          fail-closed trust gates before opening a single pull request.
        </p>

        <div
          className="mt-8 flex flex-col gap-2"
          role="tablist"
          aria-label="AntFlow audit pipeline stages"
        >
          {PIPELINE_STAGES.map((item, idx) => {
            const isActive = idx === activeIndex;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => handleSelectStage(idx)}
                className={`flex w-full items-center justify-between gap-4 rounded-xl px-4 py-3.5 text-left transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] ${
                  isActive
                    ? 'bg-zinc-900/70 text-[#f4f4f5]'
                    : 'bg-transparent text-zinc-400 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-zinc-900/40 [@media(hover:hover)_and_(pointer:fine)]:hover:text-zinc-200'
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{
                      backgroundColor: isActive ? item.accentHex : 'rgba(255,255,255,0.22)',
                    }}
                  />
                  <div className="min-w-0">
                    <div className="truncate text-[15px] font-medium text-[#f4f4f5]">
                      {item.title}
                    </div>
                    <div className="mt-0.5 truncate text-[13px] text-zinc-400">
                      {item.ownerRole}
                    </div>
                  </div>
                </div>

                <span
                  className="shrink-0 tabular-nums text-[13px] font-medium"
                  style={{ color: isActive ? item.accentHex : '#71717a' }}
                >
                  {item.code}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right 7 columns: Neutral grey frosted glass console [data-ui] */}
      <div
        data-ui
        data-reveal
        className="landing-glass overflow-hidden rounded-2xl lg:col-span-7"
      >
        {/* Console header & playback controls */}
        <div className="landing-glass-bar flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-200">
            <Terminal className="h-4 w-4" style={{ color: stage.accentHex }} />
            <span>antflow / tt77-audit-session / finledger-pay</span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleStep(-1)}
              aria-label="Previous pipeline stage"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.06] text-zinc-200 transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/[0.12]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsPlaying((prev) => !prev)}
              aria-label={isPlaying ? 'Pause pipeline walkthrough' : 'Play pipeline walkthrough'}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] ${
                isPlaying
                  ? 'bg-[#f4f4f5] text-zinc-950'
                  : 'bg-white/[0.06] text-zinc-200 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/[0.12]'
              }`}
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {isPlaying ? 'Pause' : 'Play'}
            </button>
            <button
              type="button"
              onClick={() => handleStep(1)}
              aria-label="Next pipeline stage"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.06] text-zinc-200 transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/[0.12]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Active stage detail */}
        <div key={stage.id} className="space-y-5 p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-lg font-semibold text-[#f4f4f5]">
                {stage.shieldState === 'attacking' ? (
                  <ShieldAlert className="h-4 w-4" style={{ color: stage.accentHex }} />
                ) : (
                  <ShieldCheck className="h-4 w-4" style={{ color: stage.accentHex }} />
                )}
                <span>{stage.title}</span>
              </div>
              <div className="mt-1 text-xs text-zinc-400">
                {stage.ownerRole} | {stage.sandbox} | Bedrock{' '}
                {stage.tier === 'strong' ? 'Strong' : 'Fast'}
              </div>
            </div>

            <span
              className="rounded-md px-2.5 py-1 text-xs font-semibold"
              style={{
                backgroundColor: `${stage.accentHex}1f`,
                color: stage.accentHex,
              }}
            >
              {stage.verdict}
            </span>
          </div>

          <p className="text-sm leading-relaxed text-zinc-300">{stage.summary}</p>

          {/* Input -> Output Artifact Summary */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-white/[0.04] p-3.5">
              <div className="text-xs text-zinc-400">Input artifact</div>
              <div className="mt-1 text-sm font-medium text-[#f4f4f5]">
                {stage.inputArtifact}
              </div>
            </div>

            <div className="rounded-xl bg-white/[0.04] p-3.5">
              <div className="flex items-center gap-1.5 text-xs text-zinc-400">
                <span>Output artifact</span>
                <ArrowRight className="h-3 w-3 text-zinc-500" />
              </div>
              <div className="mt-1 text-sm font-medium text-[#f4f4f5]">
                {stage.outputArtifact}
              </div>
            </div>
          </div>

          {/* Streamed Log Lines (<pre><code> only for monospace) */}
          <div className="rounded-xl bg-[#09090c] p-4">
            <div className="mb-2 flex items-center justify-between text-xs text-zinc-400">
              <span>Streamed execution trace</span>
              <span className="tabular-nums">{stage.logs.length} events</span>
            </div>
            <pre className="overflow-x-auto font-mono text-xs leading-relaxed text-zinc-200">
              <code>
                {stage.logs
                  .map((line) => `${line.time}  [${line.tag}]  ${line.message}`)
                  .join('\n')}
              </code>
            </pre>
          </div>

          {/* Fail-closed Trust Gates + Telemetry */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-zinc-400">Trust Gate Status (G1-G7)</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {TRUST_GATES.map((gate, gateIdx) => {
                  const gatePassed =
                    stage.shieldState === 'verified' ||
                    (stage.shieldState === 'deflecting' && gateIdx < 3) ||
                    (stage.shieldState === 'attacking' && gateIdx === 0);
                  return (
                    <span
                      key={gate.code}
                      title={`${gate.code}: ${gate.name} - ${gate.detail}`}
                      className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ${
                        gatePassed
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-white/[0.04] text-zinc-400'
                      }`}
                    >
                      {gate.code}
                    </span>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {stage.telemetry.map((metric) => (
                <div
                  key={metric.label}
                  className="rounded-xl bg-white/[0.04] px-3.5 py-2.5"
                >
                  <div className="text-xs text-zinc-400">{metric.label}</div>
                  <div
                    className={`mt-0.5 text-xs font-semibold ${
                      TONE_STYLES[metric.tone ?? 'default']
                    }`}
                  >
                    {metric.value}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
