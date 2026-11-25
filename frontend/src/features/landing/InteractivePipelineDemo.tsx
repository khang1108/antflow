import { useEffect, useState } from 'react';
import {
  Activity,
  Container,
  GitPullRequest,
  Lock,
  Network,
  Pause,
  Play,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import {
  PIPELINE_STAGES,
  TRUST_GATES,
  type PipelineLogLine,
  type PipelineStage,
  type PipelineTelemetryTone,
} from './landingData';

const TAG_STYLES: Record<PipelineLogLine['tag'], string> = {
  INTAKE: 'text-cyan-300',
  GRAPH: 'text-violet-400',
  RED: 'text-rose-400',
  BLUE: 'text-emerald-400',
  SHIELD: 'text-teal-300',
  GATE: 'text-amber-300',
  PR: 'text-[#fb923c]',
};

const TONE_STYLES: Record<PipelineTelemetryTone, string> = {
  default: 'text-zinc-100',
  orange: 'text-[#fb923c]',
  emerald: 'text-emerald-400',
  amber: 'text-amber-300',
  cyan: 'text-cyan-300',
  violet: 'text-violet-300',
  rose: 'text-rose-400',
};

interface ArenaNodeMeta {
  id: string;
  label: string;
  sublabel: string;
  icon: 'signals' | 'graph' | 'shield' | 'docker' | 'trust' | 'pr';
}

const ARENA_NODES: readonly ArenaNodeMeta[] = [
  { id: 'signals', label: 'Signals', sublabel: 'CVE / Audit / Traffic', icon: 'signals' },
  { id: 'graph', label: 'AST Graphify', sublabel: '0 LLM Tokens', icon: 'graph' },
  { id: 'shield', label: 'Shield :4330', sublabel: 'Gateway Guard', icon: 'shield' },
  { id: 'docker', label: 'Docker / Worktree', sublabel: '--network=none', icon: 'docker' },
  { id: 'trust', label: 'Trust G1–G7', sublabel: 'Held-out Hidden', icon: 'trust' },
  { id: 'pr', label: 'Draft PR', sublabel: '1 Finding = 1 PR', icon: 'pr' },
];

const ARENA_CSS = `
@keyframes antflow-arena-bolt {
  0% {
    opacity: 0;
    transform: translate3d(-12%, 0, 0) scaleX(0.7);
  }
  20% {
    opacity: 1;
  }
  80% {
    opacity: 1;
  }
  100% {
    opacity: 0;
    transform: translate3d(112%, 0, 0) scaleX(1.1);
  }
}

@keyframes antflow-arena-deflect {
  0%, 100% {
    opacity: 0.72;
    transform: scale(1);
  }
  50% {
    opacity: 1;
    transform: scale(1.06);
  }
}

@keyframes antflow-arena-crimson-clash {
  0% {
    opacity: 0;
    transform: translate3d(20%, 0, 0);
  }
  35% {
    opacity: 1;
    transform: translate3d(44%, 0, 0);
  }
  65% {
    opacity: 0.85;
    transform: translate3d(38%, -4px, 0);
  }
  100% {
    opacity: 0;
    transform: translate3d(24%, 2px, 0);
  }
}

.arena-bolt {
  animation: antflow-arena-bolt 1.9s cubic-bezier(0.23, 1, 0.32, 1) infinite;
}

.arena-deflect {
  animation: antflow-arena-deflect 1.8s ease-in-out infinite;
}

.arena-clash {
  animation: antflow-arena-crimson-clash 1.5s cubic-bezier(0.23, 1, 0.32, 1) infinite;
}

@media (prefers-reduced-motion: reduce) {
  .arena-bolt,
  .arena-deflect,
  .arena-clash {
    animation: none;
  }
}
`;

function renderNodeIcon(icon: ArenaNodeMeta['icon'], color: string) {
  const cls = 'h-3.5 w-3.5';
  const style = { color };
  switch (icon) {
    case 'signals':
      return <Activity className={cls} style={style} />;
    case 'graph':
      return <Network className={cls} style={style} />;
    case 'shield':
      return <Shield className={cls} style={style} />;
    case 'docker':
      return <Container className={cls} style={style} />;
    case 'trust':
      return <Lock className={cls} style={style} />;
    case 'pr':
      return <GitPullRequest className={cls} style={style} />;
  }
}

function getBattleBanner(stage: PipelineStage): {
  label: string;
  badgeText: string;
  badgeTone: string;
} {
  switch (stage.shieldState) {
    case 'standby':
      return {
        label: 'Signal Correlation Stream',
        badgeText: '3 Sources Synced',
        badgeTone: '#22d3ee',
      };
    case 'scanning':
      return {
        label: 'Zero-Token AST Reachability',
        badgeText: '2 Decoys Pruned',
        badgeTone: '#a855f7',
      };
    case 'attacking':
      return {
        label: 'Red Team Live Exploit Duel',
        badgeText: 'HEAD PoC: RED',
        badgeTone: '#fb7185',
      };
    case 'deflecting':
      return {
        label: 'Shield :4330 + Worktree Patch',
        badgeText: '0% Attack Leak',
        badgeTone: '#34d399',
      };
    case 'verified':
      return {
        label: 'Fail-Closed Gate & Draft PR',
        badgeText: 'G1–G7 Verified',
        badgeTone: '#fb923c',
      };
  }
}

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

  const banner = getBattleBanner(stage);
  const clipLeftPct = activeIndex * 20;
  const clipRightPct = (PIPELINE_STAGES.length - 1 - activeIndex) * 20;

  return (
    <div
      className="relative overflow-hidden rounded-2xl border bg-[#0b0b0f]/95 shadow-2xl shadow-black/85 backdrop-blur-md transition-[border-color,box-shadow] duration-300"
      style={{
        borderColor: `${stage.accentHex}44`,
        boxShadow: `0 24px 70px -24px rgba(0, 0, 0, 0.9), 0 0 48px -18px ${stage.glowRgba}`,
      }}
    >
      <style>{ARENA_CSS}</style>

      {/* Ambient phase-reactive top spotlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-44 transition-opacity duration-300"
        style={{
          background: `radial-gradient(65% 110% at 50% 0%, ${stage.glowRgba}, transparent 72%)`,
        }}
      />

      {/* Workbench top bar */}
      <div className="relative flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] bg-[#101015]/90 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-1.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500/70" />
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400/70" />
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/70" />
          </div>
          <span className="ml-1 inline-flex items-center gap-1.5 font-mono text-xs text-zinc-300">
            <Terminal className="h-3.5 w-3.5" style={{ color: stage.accentHex }} />
            antflow · battle-arena · finledger-pay
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] transition-colors"
            style={{
              borderColor: `${stage.accentHex}55`,
              backgroundColor: `${stage.accentHex}18`,
              color: stage.accentHex,
            }}
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: stage.accentHex }}
            />
            {stage.sandbox}
          </span>
          <button
            type="button"
            onClick={() => setIsPlaying((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-zinc-900/90 px-2.5 py-1 text-xs font-medium text-zinc-200 transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] [@media(hover:hover)_and_(pointer:fine)]:hover:border-white/25 [@media(hover:hover)_and_(pointer:fine)]:hover:text-white"
            aria-label={isPlaying ? 'Pause battle arena walkthrough' : 'Play battle arena walkthrough'}
          >
            {isPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            {isPlaying ? 'Pause' : 'Play'}
          </button>
        </div>
      </div>

      {/* Duplicate-layer clip-path inset stage tabs */}
      <div className="relative border-b border-white/[0.07] bg-[#0a0a0e]">
        {/* Base interactive layer */}
        <div
          className="grid grid-cols-2 sm:grid-cols-5"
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
                style={
                  isActive
                    ? {
                        borderColor: `${item.accentHex}55`,
                        backgroundColor: `${item.accentHex}14`,
                      }
                    : undefined
                }
                className={`relative flex items-center gap-2 border-b-2 border-transparent px-3.5 py-2.5 text-left transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] sm:border-b-0 ${
                  isActive
                    ? 'text-white sm:bg-transparent sm:text-zinc-500'
                    : 'text-zinc-500 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/[0.03] [@media(hover:hover)_and_(pointer:fine)]:hover:text-zinc-300'
                }`}
              >
                <span
                  className="font-mono text-[11px]"
                  style={isActive ? { color: item.accentHex } : undefined}
                >
                  {item.step}
                </span>
                <span className="truncate text-xs font-medium">{item.shortTitle}</span>
              </button>
            );
          })}
        </div>

        {/* Clipped vivid overlay layer (desktop 5-col wipe) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 hidden sm:grid sm:grid-cols-5"
          style={{
            clipPath: `inset(0 ${clipRightPct}% 0 ${clipLeftPct}%)`,
            transition: reducedMotion
              ? 'none'
              : 'clip-path 260ms cubic-bezier(0.23, 1, 0.32, 1)',
          }}
        >
          {PIPELINE_STAGES.map((item, idx) => {
            const isCurrent = idx === activeIndex;
            return (
              <div
                key={`overlay-${item.id}`}
                className="relative flex items-center gap-2 px-3.5 py-2.5 text-left"
                style={{
                  background: `linear-gradient(180deg, ${item.accentHex}1a 0%, ${item.accentHex}0d 100%)`,
                }}
              >
                <span className="font-mono text-[11px] font-bold" style={{ color: item.accentHex }}>
                  {item.step}
                </span>
                <span className="truncate text-xs font-semibold text-white">{item.shortTitle}</span>
                <span
                  key={isCurrent ? `${item.id}-${isPlaying ? 'play' : 'pause'}` : item.id}
                  className={`absolute inset-x-0 bottom-0 h-[2px] ${
                    isCurrent && isPlaying ? 'landing-progress-bar' : ''
                  }`}
                  style={{ backgroundColor: item.accentHex }}
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* Animated Visual Cyber Battle Strip */}
      <div className="relative border-b border-white/[0.07] bg-[#08080c]/95 px-4 py-4 sm:px-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className="inline-flex h-5 w-5 items-center justify-center rounded-md border"
              style={{
                borderColor: `${stage.accentHex}55`,
                backgroundColor: `${stage.accentHex}1a`,
                color: stage.accentHex,
              }}
            >
              {stage.shieldState === 'attacking' ? (
                <ShieldAlert className="h-3 w-3" />
              ) : (
                <ShieldCheck className="h-3 w-3" />
              )}
            </span>
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-200">
              {banner.label}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {TRUST_GATES.map((gate, gateIdx) => {
              const gatePassed =
                stage.shieldState === 'verified' ||
                (stage.shieldState === 'deflecting' && gateIdx < 3) ||
                (stage.shieldState === 'attacking' && gateIdx === 0);
              return (
                <span
                  key={gate.code}
                  title={`${gate.code}: ${gate.name}`}
                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors duration-200 ${
                    gatePassed
                      ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                      : 'border-white/[0.08] bg-zinc-900/80 text-zinc-500'
                  }`}
                >
                  {gate.code}
                </span>
              );
            })}
            <span
              className="ml-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold"
              style={{
                borderColor: `${banner.badgeTone}55`,
                backgroundColor: `${banner.badgeTone}1a`,
                color: banner.badgeTone,
              }}
            >
              {banner.badgeText}
            </span>
          </div>
        </div>

        {/* 6-node SVG + CSS Battle Track */}
        <div className="relative rounded-xl border border-white/[0.06] bg-[#0c0d14] p-3">
          {/* SVG conduit backdrop + animated GPU pulse bolts */}
          <div className="pointer-events-none absolute inset-x-6 top-1/2 hidden -translate-y-1/2 overflow-hidden sm:block">
            <svg
              viewBox="0 0 1000 32"
              preserveAspectRatio="none"
              className="h-8 w-full"
              aria-hidden="true"
            >
              <line
                x1="20"
                y1="16"
                x2="980"
                y2="16"
                stroke="rgba(255,255,255,0.08)"
                strokeWidth="2"
                strokeDasharray="6 6"
              />
              <line
                x1="20"
                y1="16"
                x2={Math.max(80, Math.min(980, (stage.activeNodeIndex / 5) * 960 + 20))}
                y2="16"
                stroke={stage.accentHex}
                strokeOpacity="0.6"
                strokeWidth="2.5"
              />
            </svg>

            {/* GPU-composited pulse bolt */}
            {!reducedMotion && (
              <div
                className="arena-bolt absolute top-1/2 left-0 h-1.5 w-24 -translate-y-1/2 rounded-full blur-[1px]"
                style={{
                  background: `linear-gradient(90deg, transparent, ${stage.accentHex}, #ffffff)`,
                }}
              />
            )}

            {/* Crimson clash bolt deflected at Shield :4330 */}
            {!reducedMotion &&
              (stage.shieldState === 'attacking' || stage.shieldState === 'deflecting') && (
                <div
                  className="arena-clash absolute top-1/2 left-[18%] h-1.5 w-20 -translate-y-1/2 rounded-full"
                  style={{
                    background: 'linear-gradient(90deg, transparent, #fb7185, #fecdd3)',
                  }}
                />
              )}
          </div>

          <div className="relative grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            {ARENA_NODES.map((node, nodeIdx) => {
              const isPrimaryActive = nodeIdx === stage.activeNodeIndex;
              const isShieldNode = node.id === 'shield';
              const isDockerNode = node.id === 'docker';
              const isDeflecting =
                isShieldNode &&
                (stage.shieldState === 'deflecting' || stage.shieldState === 'verified');
              const isRedAttack = isDockerNode && stage.shieldState === 'attacking';
              const isBluePatched = isDockerNode && stage.shieldState === 'deflecting';

              const nodeAccent = isDeflecting
                ? '#34d399'
                : isRedAttack
                  ? '#fb7185'
                  : isBluePatched
                    ? '#2dd4bf'
                    : isPrimaryActive
                      ? stage.accentHex
                      : '#71717a';

              const highlighted = isPrimaryActive || isDeflecting || isRedAttack || isBluePatched;

              return (
                <div
                  key={node.id}
                  className="relative flex flex-col justify-between rounded-lg border px-2.5 py-2 transition-[border-color,background-color] duration-200"
                  style={{
                    borderColor: highlighted ? `${nodeAccent}66` : 'rgba(255,255,255,0.07)',
                    backgroundColor: highlighted ? `${nodeAccent}14` : 'rgba(15,16,23,0.9)',
                    boxShadow: highlighted ? `0 0 20px -8px ${nodeAccent}` : undefined,
                  }}
                >
                  {/* Emerald hexagonal deflection aura around Shield :4330 */}
                  {isDeflecting && (
                    <span
                      aria-hidden="true"
                      className="arena-deflect pointer-events-none absolute -inset-[2px] rounded-lg border border-emerald-400/50"
                    />
                  )}

                  <div className="relative flex items-center justify-between gap-1.5">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-black/50">
                      {renderNodeIcon(node.icon, nodeAccent)}
                    </span>
                    <span
                      className="font-mono text-[9px] font-semibold uppercase tracking-wider"
                      style={{ color: highlighted ? nodeAccent : '#71717a' }}
                    >
                      {isDeflecting
                        ? '0% Leak'
                        : isRedAttack
                          ? 'RED PoC'
                          : isBluePatched
                            ? 'GREEN'
                            : isPrimaryActive
                              ? 'ACTIVE'
                              : `0${nodeIdx + 1}`}
                    </span>
                  </div>

                  <div className="relative mt-2">
                    <div className="truncate text-[11px] font-semibold text-zinc-100">
                      {node.label}
                    </div>
                    <div className="truncate font-mono text-[10px] text-zinc-400">
                      {isDeflecting
                        ? 'block_signature ON'
                        : isRedAttack
                          ? '2/2 race proven'
                          : isBluePatched
                            ? '42/42 tests PASS'
                            : node.sublabel}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Two-pane execution view */}
      <div
        key={stage.id}
        className="landing-fade-up relative grid divide-y divide-white/[0.06] lg:grid-cols-12 lg:divide-x lg:divide-y-0"
      >
        {/* Left: Terminal trace */}
        <div className="p-5 lg:col-span-7">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-zinc-100">{stage.title}</span>
            <span
              className="rounded border px-2 py-0.5 font-mono text-[11px] font-semibold"
              style={{
                borderColor: `${stage.accentHex}4d`,
                backgroundColor: `${stage.accentHex}14`,
                color: stage.accentHex,
              }}
            >
              {stage.verdict}
            </span>
          </div>
          <p className="mb-4 text-xs text-zinc-400">{stage.summary}</p>

          <div className="space-y-2 rounded-lg border border-white/[0.06] bg-[#07070a] p-3.5 font-mono text-xs">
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
        <div className="flex flex-col justify-between bg-[#0d0e14]/90 p-5 lg:col-span-5">
          <div>
            <div className="mb-3 flex items-center justify-between">
              <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                Arena Telemetry
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-zinc-200">
                <ShieldCheck className="h-3.5 w-3.5" style={{ color: stage.accentHex }} />
                {stage.worker}
              </span>
            </div>

            <div className="space-y-2.5">
              {stage.telemetry.map((metric) => (
                <div
                  key={metric.label}
                  className="flex items-center justify-between rounded-lg border border-white/[0.06] bg-[#13141c] px-3 py-2.5 transition-colors hover:border-white/[0.14]"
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
            <span>
              Model tier:{' '}
              <span className="font-mono uppercase text-zinc-300">{stage.tier}</span>
            </span>
            <span className="font-mono text-zinc-400">{stage.sandbox}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
