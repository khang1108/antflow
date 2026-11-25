import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  GitBranch,
  RotateCcw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import console3dCampusImg from '../../assets/landing/console-3d-campus.png';
import consoleFleetGraphImg from '../../assets/landing/console-fleet-graph.png';
import {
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
    <div>
      <div className="max-w-3xl" data-reveal="">
        <h2 className="text-3xl font-semibold tracking-tight text-zinc-100 sm:text-4xl">
          Cross-repo containment across the fleet graph.
        </h2>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-zinc-400">
          Security Graphify prunes guarded decoys at zero LLM token cost before proving
          cross-service exploits in Docker and arming Shield Gateway :4330 with zero legitimate
          traffic dropped.
        </p>
      </div>

      <div data-ui className="landing-glass mt-8 rounded-2xl p-5 sm:p-6" data-reveal="">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div
            role="tablist"
            aria-label="Registered product target scenarios"
            className="flex flex-wrap gap-2"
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
                  className={`rounded-lg px-3.5 py-2 text-[14px] font-medium transition-[transform,background-color,color] duration-200 ease-out active:scale-[0.97] ${
                    isSelected
                      ? 'bg-zinc-100 text-zinc-950'
                      : 'bg-zinc-900/75 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100'
                  }`}
                >
                  {item.shortLabel}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleSimulateAttack}
              disabled={phase === 'attacking'}
              className="inline-flex items-center gap-2 rounded-lg bg-zinc-100 px-4 py-2 text-[14px] font-semibold text-zinc-950 transition-[transform,background-color] duration-200 ease-out hover:bg-white active:scale-[0.97] disabled:cursor-wait disabled:opacity-75"
            >
              <Zap className="h-4 w-4" aria-hidden="true" />
              <span>{ctaLabel}</span>
            </button>

            {phase === 'contained' && (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900/80 px-3.5 py-2 text-[14px] font-medium text-zinc-200 transition-[transform,background-color] duration-200 ease-out hover:bg-zinc-800 active:scale-[0.97]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-1.5 rounded-xl bg-zinc-950/75 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[14px] leading-relaxed text-zinc-200">
            {scenario.title} ({scenario.cwe}): {scenario.summary}
          </p>
          <span className="shrink-0 text-[14px] text-zinc-400">
            {scenario.sourceRepo} to {scenario.targetRepo}
          </span>
        </div>

        <div className="mt-4 grid gap-3 lg:grid-cols-12">
          <div className="flex flex-col justify-between gap-2.5 rounded-xl bg-zinc-950/70 p-4 lg:col-span-4">
            <div>
              <div className="flex items-center justify-between gap-2 text-[14px] text-zinc-400">
                <span>Ingress node</span>
                <span>{scenario.protocol}</span>
              </div>
              <div className="mt-1.5 text-[15px] font-semibold text-zinc-100">
                {scenario.sourceRepo}
              </div>
              <div className="mt-0.5 text-[14px] text-zinc-300">{scenario.entryRoute}</div>
            </div>

            <div className="rounded-lg bg-zinc-900/80 px-3 py-2 text-[14px] text-zinc-300">
              <div className="flex items-center gap-1.5 font-medium text-emerald-300">
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{scenario.decoyGuard} pruned (0 tokens)</span>
              </div>
              <div className="mt-0.5 truncate text-[14px] text-zinc-400 line-through">
                {scenario.decoyRoute}
              </div>
            </div>
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-xl bg-zinc-950/70 p-4 lg:col-span-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[15px] font-semibold text-zinc-100">Shield Gateway :4330</span>
              {phase === 'contained' ? (
                <ShieldCheck className="h-4 w-4 text-emerald-300" aria-hidden="true" />
              ) : phase === 'attacking' ? (
                <ShieldAlert className="h-4 w-4 text-rose-300" aria-hidden="true" />
              ) : (
                <Shield className="h-4 w-4 text-zinc-300" aria-hidden="true" />
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-lg bg-zinc-900/80 px-3 py-2">
                <div className="text-[14px] text-zinc-400">Attack pass</div>
                <div
                  className={`mt-0.5 text-[15px] font-semibold ${
                    phase === 'attacking'
                      ? 'text-rose-300'
                      : phase === 'contained'
                        ? 'text-emerald-300'
                        : 'text-zinc-100'
                  }`}
                >
                  {phase === 'contained' ? '100% to 0%' : `${snapshot.attackPassPct}%`}
                </div>
              </div>
              <div className="rounded-lg bg-zinc-900/80 px-3 py-2">
                <div className="text-[14px] text-zinc-400">Legit blocked</div>
                <div className="mt-0.5 text-[15px] font-semibold text-emerald-300">
                  {snapshot.legitBlocked}
                </div>
              </div>
            </div>

            <div className="text-[14px] text-zinc-300">{snapshot.oracleState}</div>
          </div>

          <div className="flex flex-col justify-between gap-2.5 rounded-xl bg-zinc-950/70 p-4 lg:col-span-4">
            <div className="space-y-2">
              <div
                className={`rounded-lg px-3 py-2 transition-colors duration-200 ease-out ${
                  isFinledgerTarget
                    ? phase === 'attacking'
                      ? 'bg-rose-950/60 text-zinc-100'
                      : phase === 'contained'
                        ? 'bg-emerald-950/50 text-zinc-100'
                        : 'bg-zinc-900/90 text-zinc-100'
                    : 'bg-zinc-900/40 text-zinc-400'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[14px] font-semibold">
                  <span>finledger-pay</span>
                  <span className="font-normal text-zinc-400">Node/TS</span>
                </div>
                <div className="mt-0.5 truncate text-[14px] text-zinc-300">
                  {isFinledgerTarget ? scenario.sinkSymbol : 'Standby in fleet graph'}
                </div>
              </div>

              <div
                className={`rounded-lg px-3 py-2 transition-colors duration-200 ease-out ${
                  isDocflowTarget
                    ? phase === 'attacking'
                      ? 'bg-rose-950/60 text-zinc-100'
                      : phase === 'contained'
                        ? 'bg-emerald-950/50 text-zinc-100'
                        : 'bg-zinc-900/90 text-zinc-100'
                    : 'bg-zinc-900/40 text-zinc-400'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[14px] font-semibold">
                  <span>docflow-vault-py</span>
                  <span className="font-normal text-zinc-400">Python</span>
                </div>
                <div className="mt-0.5 truncate text-[14px] text-zinc-300">
                  {isDocflowTarget ? scenario.sinkSymbol : 'Standby in fleet graph'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 truncate text-[14px] text-zinc-300">
              <GitBranch className="h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />
              <span className="truncate">{snapshot.worktreeStatus}</span>
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-col gap-1.5 text-[14px] sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex items-center gap-2 font-medium">
            {phase === 'attacking' ? (
              <>
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-300" aria-hidden="true" />
                <span className="text-rose-200">{snapshot.statusText}</span>
              </>
            ) : phase === 'contained' ? (
              <>
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" aria-hidden="true" />
                <span className="text-emerald-200">{snapshot.statusText}</span>
              </>
            ) : (
              <>
                <Activity className="h-4 w-4 shrink-0 text-zinc-300" aria-hidden="true" />
                <span className="text-zinc-200">{snapshot.statusText}</span>
              </>
            )}
          </div>
          <span className="text-zinc-400">{snapshot.legitRpsLabel}</span>
        </div>

        <pre className="mt-3 overflow-x-auto rounded-xl bg-zinc-950/90 px-4 py-3 font-mono text-[13px] leading-relaxed text-zinc-200">
          <code>{scenario.ruleSnippet}</code>
        </pre>
      </div>

      <div className="mt-14 grid gap-6 lg:grid-cols-12 lg:items-start" data-reveal="">
        <figure className="landing-glass rounded-2xl p-3 sm:p-4 lg:col-span-7">
          <img
            src={console3dCampusImg}
            alt="AntFlow 3D virtual office console showing three product department floors and eight active response team roles"
            width={1440}
            height={900}
            loading="lazy"
            decoding="async"
            className="w-full rounded-xl object-cover"
          />
          <figcaption className="mt-3 px-1 text-[15px] leading-relaxed text-zinc-200">
            Multi-department 3D campus mapping Fleet Command, finledger-pay, and minibank-mobile
            alongside the eight-role response roster.
          </figcaption>
        </figure>

        <figure className="landing-glass rounded-2xl p-3 sm:p-4 lg:col-span-5 lg:mt-10">
          <img
            src={consoleFleetGraphImg}
            alt="AntFlow Fleet Knowledge Graph linking finledger-pay and minibank-mobile across HTTP and Kafka channels with peer negotiation"
            width={1440}
            height={1325}
            loading="lazy"
            decoding="async"
            className="w-full rounded-xl object-cover"
          />
          <figcaption className="mt-3 px-1 text-[15px] leading-relaxed text-zinc-200">
            Fleet Knowledge Graph tracing cross-service HTTP and Kafka channels, attack paths, and
            peer-dispatch negotiation.
          </figcaption>
        </figure>
      </div>
    </div>
  );
}
