import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  GitBranch,
  Layers,
  Network,
  RotateCcw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import {
  ARCHITECTURE_PILLARS,
  FLEET_SIM_SCENARIOS,
  computeSimulationSnapshot,
  type FleetSimScenario,
  type SimulationPhase,
} from './landingShowcaseData';

const ATTACK_PHASE_DURATION_MS = 1300;

function resolveScenario(id: FleetSimScenario['id']): FleetSimScenario {
  const found = FLEET_SIM_SCENARIOS.find((item) => item.id === id);
  if (found) return found;
  const first = FLEET_SIM_SCENARIOS[0];
  if (first) return first;
  throw new Error('FLEET_SIM_SCENARIOS must contain at least one scenario');
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function FleetAttackSimulator() {
  const [selectedId, setSelectedId] = useState<FleetSimScenario['id']>('saga-race');
  const [phase, setPhase] = useState<SimulationPhase>('normal');
  const timerRef = useRef<number | null>(null);

  const scenario = resolveScenario(selectedId);
  const snapshot = computeSimulationSnapshot(scenario.id, phase);

  const clearPendingTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleSelectScenario = (id: FleetSimScenario['id']) => {
    clearPendingTimer();
    setSelectedId(id);
    setPhase('normal');
  };

  const handleSimulateAttack = () => {
    clearPendingTimer();
    if (prefersReducedMotion()) {
      setPhase('contained');
      return;
    }
    setPhase('attacking');
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setPhase('contained');
    }, ATTACK_PHASE_DURATION_MS);
  };

  const handleReset = () => {
    clearPendingTimer();
    setPhase('normal');
  };

  const isFinledgerTarget = scenario.targetRepo === 'finledger-pay';
  const isDocflowTarget = scenario.targetRepo === 'docflow-vault-py';

  const ctaLabel =
    phase === 'attacking'
      ? 'Attacking Sandbox...'
      : phase === 'contained'
        ? 'Replay Attack'
        : 'Simulate Attack';

  return (
    <div className="space-y-14">
      <style>{`
        @keyframes antflow-packet-flow {
          0% {
            transform: translate3d(-12px, 0, 0);
            opacity: 0;
          }
          18% {
            opacity: 1;
          }
          82% {
            opacity: 1;
          }
          100% {
            transform: translate3d(132px, 0, 0);
            opacity: 0;
          }
        }
        @keyframes antflow-packet-blocked {
          0% {
            transform: translate3d(-10px, 0, 0) scale(1);
            opacity: 0;
          }
          22% {
            opacity: 1;
          }
          68% {
            transform: translate3d(62px, 0, 0) scale(1.1);
            opacity: 1;
          }
          100% {
            transform: translate3d(66px, 0, 0) scale(0.45);
            opacity: 0;
          }
        }
        @keyframes antflow-shockwave {
          0% {
            transform: scale(0.92);
            opacity: 0.75;
          }
          100% {
            transform: scale(1.22);
            opacity: 0;
          }
        }
        .fleet-packet-legit {
          animation: antflow-packet-flow 1.8s cubic-bezier(0.23, 1, 0.32, 1) infinite;
        }
        .fleet-packet-attack {
          animation: antflow-packet-flow 0.9s linear infinite;
        }
        .fleet-packet-blocked {
          animation: antflow-packet-blocked 1.15s cubic-bezier(0.23, 1, 0.32, 1) infinite;
        }
        .fleet-shockwave {
          animation: antflow-shockwave 1s cubic-bezier(0.23, 1, 0.32, 1) infinite;
        }
        @media (hover: hover) and (pointer: fine) {
          .fleet-cta-btn:hover:not(:disabled) {
            transform: scale(1.02);
          }
          .fleet-bento-card:hover {
            transform: translateY(-2px);
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .fleet-packet-legit,
          .fleet-packet-attack,
          .fleet-packet-blocked,
          .fleet-shockwave {
            animation: none;
            opacity: 0.65;
          }
          .fleet-cta-btn:hover:not(:disabled),
          .fleet-bento-card:hover {
            transform: none;
          }
        }
      `}</style>

      {/* Interactive Fleet Attack Simulator */}
      <div className="relative overflow-hidden rounded-3xl border border-white/[0.1] bg-[#0b0c10]/95 p-5 backdrop-blur-xl sm:p-7">
        {/* Subtle top prismatic hairline */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
          style={{
            background:
              'linear-gradient(90deg, transparent 0%, #22d3ee 25%, #ec4899 55%, #fb923c 80%, transparent 100%)',
          }}
        />

        {/* Header + Controls */}
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3 py-1 font-mono text-xs text-cyan-300">
              <Network className="h-3.5 w-3.5" />
              MULTI-REPO FLEET KNOWLEDGE GRAPH · 0 LLM TOKENS
            </div>
            <h2 className="mt-3 text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Live Cross-Repo Attack &amp; Shield `:4330` Simulator
            </h2>
            <p className="mt-1.5 max-w-2xl text-sm text-zinc-400">
              Watch <span className="font-mono text-zinc-200">Security Graphify</span> prune guarded
              decoys, prove real cross-service exploits in{' '}
              <span className="font-mono text-zinc-200">--network=none</span> Docker, and arm{' '}
              <span className="font-mono text-emerald-300">Shield Gateway :4330</span> with zero
              legit traffic blocked.
            </p>
          </div>

          {/* CTA Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleSimulateAttack}
              disabled={phase === 'attacking'}
              className="fleet-cta-btn group relative inline-flex items-center gap-2 overflow-hidden rounded-xl border border-[#fb923c]/60 bg-gradient-to-r from-[#dc2626]/90 via-[#ea580c]/90 to-[#ec4899]/90 px-4 py-2.5 text-sm font-semibold text-white transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] disabled:cursor-wait disabled:opacity-85"
            >
              <Zap className="h-4 w-4 text-amber-200" />
              <span>{ctaLabel}</span>
            </button>

            {phase === 'contained' && (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 py-2.5 text-xs font-medium text-zinc-200 transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-white/[0.08] active:scale-[0.97]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            )}
          </div>
        </div>

        {/* 3 Scenario Selector Pills */}
        <div
          role="tablist"
          aria-label="Multi-repo attack scenarios"
          className="mt-6 flex flex-wrap gap-2.5"
        >
          {FLEET_SIM_SCENARIOS.map((item) => {
            const isSelected = item.id === scenario.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => handleSelectScenario(item.id)}
                style={
                  isSelected
                    ? {
                        borderColor: `${item.accentHex}88`,
                        backgroundColor: `${item.accentHex}1c`,
                      }
                    : undefined
                }
                className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-left transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] ${
                  isSelected
                    ? 'text-white'
                    : 'border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:border-white/[0.16] hover:text-zinc-200'
                }`}
              >
                <span
                  aria-hidden="true"
                  style={{ backgroundColor: item.accentHex }}
                  className="h-2 w-2 rounded-full"
                />
                <span className="text-xs font-semibold sm:text-sm">{item.shortLabel}</span>
                <span className="hidden rounded border border-white/[0.1] bg-black/50 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300 sm:inline">
                  {item.protocol}
                </span>
              </button>
            );
          })}
        </div>

        {/* Scenario Summary Banner */}
        <div className="mt-4 flex flex-col gap-2 rounded-2xl border border-white/[0.08] bg-black/50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs leading-relaxed text-zinc-300">{scenario.summary}</p>
          <span className="shrink-0 font-mono text-[11px] text-zinc-400">
            Path: <span className="text-zinc-100">{scenario.sourceRepo}</span> →{' '}
            <span className="text-zinc-100">{scenario.targetRepo}</span>
          </span>
        </div>

        {/* Topology Canvas (Responsive Grid + Animated Conduits) */}
        <div className="relative mt-5 overflow-hidden rounded-2xl border border-white/[0.08] bg-[#07080b] p-4 sm:p-6">
          {/* Subtle architectural dot grid */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-30"
            style={{
              backgroundImage:
                'radial-gradient(rgba(148,163,184,0.22) 1px, transparent 1px)',
              backgroundSize: '20px 20px',
            }}
          />

          {/* SVG Topology Backdrop Conduits (desktop) */}
          <svg
            aria-hidden="true"
            viewBox="0 0 900 220"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 hidden h-full w-full lg:block"
          >
            {/* Active path to finledger-pay */}
            <path
              d="M 270 72 C 400 72, 490 62, 630 62"
              fill="none"
              stroke={
                isFinledgerTarget
                  ? phase === 'attacking'
                    ? '#fb7185'
                    : phase === 'contained'
                      ? '#34d399'
                      : '#22d3ee'
                  : 'rgba(148,163,184,0.18)'
              }
              strokeWidth={isFinledgerTarget ? 2.2 : 1.2}
              strokeDasharray={isFinledgerTarget ? undefined : '5 5'}
              opacity={isFinledgerTarget ? 0.65 : 0.4}
            />
            {/* Active path to docflow-vault-py */}
            <path
              d="M 270 82 C 410 82, 490 158, 630 158"
              fill="none"
              stroke={
                isDocflowTarget
                  ? phase === 'attacking'
                    ? '#fb7185'
                    : phase === 'contained'
                      ? '#34d399'
                      : '#22d3ee'
                  : 'rgba(148,163,184,0.18)'
              }
              strokeWidth={isDocflowTarget ? 2.2 : 1.2}
              strokeDasharray={isDocflowTarget ? undefined : '5 5'}
              opacity={isDocflowTarget ? 0.65 : 0.4}
            />
            {/* Pruned decoy branch */}
            <path
              d="M 270 164 C 370 164, 410 184, 520 184"
              fill="none"
              stroke="rgba(52,211,153,0.35)"
              strokeWidth={1.4}
              strokeDasharray="4 6"
            />
          </svg>

          <div className="relative z-10 grid items-center gap-4 lg:grid-cols-12">
            {/* Column 1: Ingress Repo (superapp-mini-gateway) + Pruned Decoy */}
            <div className="space-y-3 lg:col-span-4">
              <div
                style={{ borderColor: `${scenario.accentHex}55` }}
                className="rounded-2xl border bg-[#101219]/95 p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded bg-white/[0.08] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-cyan-300">
                    ENTRY_HTTP · Node/TS
                  </span>
                  <span className="font-mono text-[10px] text-zinc-400">Ingress</span>
                </div>
                <div className="mt-2 font-mono text-sm font-bold text-white">
                  {scenario.sourceRepo}
                </div>
                <div className="mt-1 truncate font-mono text-xs text-zinc-300">
                  {scenario.entryRoute}
                </div>
              </div>

              {/* Pruned Decoy Guard Node */}
              <div className="rounded-xl border border-dashed border-emerald-400/35 bg-emerald-950/20 px-3.5 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-emerald-300">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {scenario.decoyGuard}
                  </span>
                  <span className="rounded bg-emerald-400/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                    Pruned · 0 LLM tokens
                  </span>
                </div>
                <div className="mt-1 truncate font-mono text-[11px] text-zinc-400 line-through">
                  {scenario.decoyRoute}
                </div>
              </div>
            </div>

            {/* Column 2: Animated Conduit + Shield Gateway :4330 */}
            <div className="flex flex-col items-center justify-center gap-3 py-2 lg:col-span-4">
              {/* Protocol Badge */}
              <div className="rounded-full border border-white/[0.12] bg-black/70 px-3 py-1 font-mono text-[11px] text-zinc-200">
                {scenario.protocol}
              </div>

              {/* Animated Packet Lane */}
              <div className="relative flex h-12 w-full max-w-[260px] items-center justify-center overflow-hidden rounded-full border border-white/[0.08] bg-black/75 px-3">
                {/* Base track */}
                <div
                  aria-hidden="true"
                  className={`h-[2px] w-full rounded-full ${
                    phase === 'attacking'
                      ? 'bg-gradient-to-r from-rose-500/80 via-orange-400/90 to-rose-500/80'
                      : phase === 'contained'
                        ? 'bg-gradient-to-r from-cyan-400/70 via-emerald-400/80 to-cyan-400/70'
                        : 'bg-gradient-to-r from-cyan-400/40 via-emerald-400/50 to-cyan-400/40'
                  }`}
                />

                {/* Moving packets */}
                <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-4 flex items-center">
                  <span className="fleet-packet-legit h-2.5 w-2.5 rounded-full bg-cyan-300 shadow-[0_0_10px_#22d3ee]" />
                </div>

                {phase === 'attacking' && (
                  <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-4 flex items-center">
                    <span className="fleet-packet-attack h-3 w-3 rounded-full bg-rose-500 shadow-[0_0_14px_#fb7185]" />
                  </div>
                )}

                {phase === 'contained' && (
                  <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-4 flex items-center">
                    <span className="fleet-packet-blocked h-3 w-3 rounded-full bg-rose-500 shadow-[0_0_12px_#fb7185]" />
                  </div>
                )}

                {/* Center Hexagonal Shield Gateway :4330 */}
                <div
                  className={`relative z-10 flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-[11px] font-semibold transition-transform duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] ${
                    phase === 'contained'
                      ? 'scale-105 border-emerald-400/70 bg-emerald-950/90 text-emerald-200 shadow-[0_0_24px_rgba(52,211,153,0.35)]'
                      : phase === 'attacking'
                        ? 'border-rose-400/60 bg-rose-950/85 text-rose-200'
                        : 'border-cyan-400/35 bg-[#12151f] text-cyan-200'
                  }`}
                >
                  {phase === 'contained' ? (
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" />
                  ) : phase === 'attacking' ? (
                    <ShieldAlert className="h-3.5 w-3.5 text-rose-300" />
                  ) : (
                    <Shield className="h-3.5 w-3.5 text-cyan-300" />
                  )}
                  <span>Shield :4330</span>
                </div>
              </div>

              {/* Containment rule pill */}
              <div
                className={`rounded-lg border px-2.5 py-1 font-mono text-[10px] ${
                  phase === 'contained'
                    ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                    : 'border-white/[0.08] bg-black/50 text-zinc-400'
                }`}
              >
                {phase === 'contained'
                  ? `ARMED · ${scenario.containmentRule}`
                  : `Playbook ready · ${scenario.containmentRule}`}
              </div>
            </div>

            {/* Column 3: Target Fleet Repos (finledger-pay & docflow-vault-py) */}
            <div className="space-y-3 lg:col-span-4">
              {/* finledger-pay */}
              <div
                className={`relative rounded-2xl border p-4 transition-transform duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] ${
                  isFinledgerTarget
                    ? phase === 'attacking'
                      ? 'scale-[1.02] border-rose-500/75 bg-rose-950/25'
                      : phase === 'contained'
                        ? 'border-emerald-400/60 bg-emerald-950/20'
                        : 'border-white/[0.16] bg-[#101219]/95'
                    : 'border-white/[0.07] bg-[#0c0d12]/75 opacity-65'
                }`}
              >
                {isFinledgerTarget && phase === 'attacking' && (
                  <div
                    aria-hidden="true"
                    className="fleet-shockwave pointer-events-none absolute inset-0 rounded-2xl border-2 border-rose-500/70"
                  />
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-bold text-white">finledger-pay</span>
                  <span className="rounded border border-white/[0.1] bg-black/50 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                    Node/TS · Ledger
                  </span>
                </div>
                <div className="mt-1.5 font-mono text-xs text-zinc-300">
                  {isFinledgerTarget ? scenario.sinkSymbol : 'Idle in fleet graph · verified'}
                </div>
              </div>

              {/* docflow-vault-py */}
              <div
                className={`relative rounded-2xl border p-4 transition-transform duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] ${
                  isDocflowTarget
                    ? phase === 'attacking'
                      ? 'scale-[1.02] border-rose-500/75 bg-rose-950/25'
                      : phase === 'contained'
                        ? 'border-emerald-400/60 bg-emerald-950/20'
                        : 'border-white/[0.16] bg-[#101219]/95'
                    : 'border-white/[0.07] bg-[#0c0d12]/75 opacity-65'
                }`}
              >
                {isDocflowTarget && phase === 'attacking' && (
                  <div
                    aria-hidden="true"
                    className="fleet-shockwave pointer-events-none absolute inset-0 rounded-2xl border-2 border-rose-500/70"
                  />
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-bold text-white">docflow-vault-py</span>
                  <span className="rounded border border-white/[0.1] bg-black/50 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                    Python · FastAPI
                  </span>
                </div>
                <div className="mt-1.5 font-mono text-xs text-zinc-300">
                  {isDocflowTarget ? scenario.sinkSymbol : 'Idle in fleet graph · verified'}
                </div>
              </div>
            </div>
          </div>

          {/* Live Status Banner + Telemetry Grid */}
          <div className="relative z-10 mt-5 border-t border-white/[0.08] pt-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="inline-flex items-center gap-2 font-mono text-xs font-semibold">
                {phase === 'attacking' ? (
                  <>
                    <AlertTriangle className="h-4 w-4 text-rose-400" />
                    <span className="text-rose-300">{snapshot.statusText}</span>
                  </>
                ) : phase === 'contained' ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    <span className="text-emerald-300">{snapshot.statusText}</span>
                  </>
                ) : (
                  <>
                    <Activity className="h-4 w-4 text-cyan-300" />
                    <span className="text-zinc-200">{snapshot.statusText}</span>
                  </>
                )}
              </div>

              <span className="font-mono text-[11px] text-zinc-400">{snapshot.legitRpsLabel}</span>
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-white/[0.08] bg-black/60 px-3.5 py-2.5">
                <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                  Attack Pass
                </div>
                <div
                  className={`mt-1 font-mono text-sm font-bold ${
                    phase === 'attacking'
                      ? 'text-rose-400'
                      : phase === 'contained'
                        ? 'text-emerald-300'
                        : 'text-zinc-200'
                  }`}
                >
                  {phase === 'contained' ? '100% → 0%' : `${snapshot.attackPassPct}%`}
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.08] bg-black/60 px-3.5 py-2.5">
                <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                  Legit Blocked
                </div>
                <div className="mt-1 font-mono text-sm font-bold text-emerald-300">
                  {snapshot.legitBlocked}
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.08] bg-black/60 px-3.5 py-2.5">
                <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                  Trust Oracle
                </div>
                <div
                  className={`mt-1 truncate font-mono text-sm font-bold ${
                    phase === 'attacking'
                      ? 'text-rose-300'
                      : phase === 'contained'
                        ? 'text-emerald-300'
                        : 'text-cyan-300'
                  }`}
                >
                  {snapshot.oracleState}
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.08] bg-black/60 px-3.5 py-2.5">
                <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                  Blue Worktree
                </div>
                <div className="mt-1 flex items-center gap-1.5 truncate font-mono text-xs font-semibold text-zinc-100">
                  <GitBranch className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span className="truncate">{snapshot.worktreeStatus}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 6 Architecture Bento Cards */}
      <div>
        <div className="mb-6 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-white/[0.1] bg-white/[0.04] px-3 py-1 font-mono text-xs text-purple-300">
              <Layers className="h-3.5 w-3.5" />
              ZERO-TRUST ARCHITECTURE PILLARS
            </div>
            <h3 className="mt-2.5 text-xl font-bold tracking-tight text-white sm:text-2xl">
              Built for Verifiable Fintech Security
            </h3>
          </div>
          <p className="font-mono text-xs text-zinc-400">
            Evidence before KPIs · NHNN TT-77 &amp; TT-50 aligned
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {ARCHITECTURE_PILLARS.map((pillar) => (
            <div
              key={pillar.id}
              style={{
                borderColor: `${pillar.accentHex}38`,
              }}
              className="fleet-bento-card group relative flex flex-col justify-between overflow-hidden rounded-2xl border bg-[#101116]/90 p-5 backdrop-blur-md transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]"
            >
              {/* Colored top-border beam */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
                style={{
                  background: `linear-gradient(90deg, transparent 0%, ${pillar.accentHex} 50%, transparent 100%)`,
                }}
              />

              {/* Subtle corner glow */}
              <div
                aria-hidden="true"
                style={{
                  background: `radial-gradient(circle at top right, ${pillar.glowRgba}, transparent 62%)`,
                }}
                className="pointer-events-none absolute inset-0"
              />

              <div className="relative z-10">
                <div className="flex items-center justify-between gap-2">
                  <span
                    style={{ color: pillar.accentHex }}
                    className="font-mono text-[11px] font-semibold uppercase tracking-wider"
                  >
                    {pillar.eyebrow}
                  </span>
                  <span
                    style={{
                      borderColor: `${pillar.accentHex}44`,
                      backgroundColor: `${pillar.accentHex}14`,
                      color: pillar.accentHex,
                    }}
                    className="rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold"
                  >
                    {pillar.metric}
                  </span>
                </div>

                <h4 className="mt-3 text-base font-semibold tracking-tight text-white">
                  {pillar.title}
                </h4>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">
                  {pillar.description}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
