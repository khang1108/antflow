import { useEffect, useRef, useState } from 'react';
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

  const stateLabel =
    phase === 'attacking'
      ? 'Exploit Replay'
      : phase === 'contained'
        ? 'Shield :4330 Armed'
        : 'Standby';

  const stateToneClass =
    phase === 'attacking'
      ? 'text-[#fb7185]'
      : phase === 'contained'
        ? 'text-[#34d399]'
        : 'text-[#e4e4e7]';

  const indicatorBgClass =
    phase === 'attacking'
      ? 'bg-[#fb7185]'
      : phase === 'contained'
        ? 'bg-[#34d399]'
        : 'bg-zinc-500';

  const codeSnippet = [
    `# worktree: ${scenario.worktreeBranch}`,
    `# pruned: ${scenario.decoyGuard} (0 tokens)`,
    `# status: ${snapshot.oracleState}`,
    '',
    scenario.ruleSnippet,
  ].join('\n');

  return (
    <div className="mx-auto max-w-7xl px-5 sm:px-8" data-reveal="">
      <h2
        className="text-3xl font-bold tracking-[-0.03em] text-[#f4f4f5] sm:text-4xl"
        style={{ textWrap: 'balance' }}
      >
        Shield in Motion
      </h2>

      <div data-ui className="landing-glass mt-7 rounded-3xl p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div
            role="tablist"
            aria-label="Registered product target scenarios"
            className="flex flex-wrap items-center gap-2"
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
                  className={`cursor-pointer rounded-full px-4 py-2 text-sm font-medium transition-[background-color,color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] ${
                    isSelected
                      ? 'bg-[#1f1f24] text-[#fb923c]'
                      : 'bg-[#111114] text-zinc-300 hover:bg-[#17171b] hover:text-[#f4f4f5]'
                  }`}
                >
                  {item.shortLabel}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleSimulateAttack}
            disabled={phase === 'attacking'}
            className="inline-flex cursor-pointer items-center justify-center rounded-full bg-[#f97316] px-5 py-2.5 text-sm font-semibold text-[#0a1020] transition-[background-color,transform] duration-150 ease-[var(--ease-out)] hover:bg-[#fb923c] active:scale-[0.97] disabled:cursor-wait disabled:opacity-75"
          >
            Simulate Attack
          </button>
        </div>

        <div className="mt-5 grid gap-4 lg:grid-cols-12">
          <div className="flex flex-col justify-between gap-5 rounded-2xl bg-[#111114] p-5 lg:col-span-5">
            <div className="flex items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2.5" aria-live="polite">
                <span
                  aria-hidden="true"
                  className={`h-2.5 w-2.5 shrink-0 rounded-full ${indicatorBgClass}`}
                />
                <span className={`text-[15px] font-semibold ${stateToneClass}`}>
                  {stateLabel}
                </span>
              </div>
              <span className="text-[13px] font-medium text-[#fb923c]">{scenario.cwe}</span>
            </div>

            <div>
              <div className="text-lg font-bold text-[#f4f4f5]">{scenario.title}</div>
              <div className="mt-1 truncate text-sm text-[#e4e4e7]">{scenario.entryRoute}</div>
              <div className="mt-1 text-[13px] text-[#a1a1aa]">
                {scenario.sourceRepo} to {scenario.targetRepo} ({scenario.protocol})
              </div>
            </div>

            <div className="flex items-end justify-between gap-4 rounded-xl bg-[#17171b] px-4 py-3">
              <div>
                <div className="text-[13px] text-[#a1a1aa]">Attack pass</div>
                <div className={`text-3xl font-bold tabular-nums ${stateToneClass}`}>
                  {snapshot.attackPassPct}%
                </div>
              </div>
              <div className="text-right">
                <div className="text-[13px] text-[#a1a1aa]">Legit dropped</div>
                <div className="text-lg font-semibold tabular-nums text-[#34d399]">
                  {snapshot.legitBlocked}%
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7">
            <pre className="flex h-full items-center overflow-x-auto rounded-2xl bg-[#111114] p-5 font-mono text-[13px] leading-relaxed text-[#e4e4e7]"><code>{codeSnippet}</code></pre>
          </div>
        </div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-12">
        <figure className="landing-glass rounded-3xl p-3 lg:col-span-7">
          <img
            src={console3dCampusImg}
            alt="AntFlow 3D virtual office console showing three product department floors and eight active response team roles"
            width={1440}
            height={900}
            loading="lazy"
            decoding="async"
            className="w-full rounded-2xl object-cover"
          />
          <figcaption className="mt-3 px-2 pb-1 text-[16px] text-[#e4e4e7]">
            Eight specialists in 3D office
          </figcaption>
        </figure>

        <figure className="landing-glass rounded-3xl p-3 lg:col-span-5">
          <img
            src={consoleFleetGraphImg}
            alt="AntFlow Fleet Knowledge Graph linking finledger-pay and minibank-mobile across HTTP and Kafka channels with peer negotiation"
            width={1440}
            height={1325}
            loading="lazy"
            decoding="async"
            className="w-full rounded-2xl object-cover"
          />
          <figcaption className="mt-3 px-2 pb-1 text-[16px] text-[#e4e4e7]">
            Multi-repo Fleet Knowledge Graph view
          </figcaption>
        </figure>
      </div>
    </div>
  );
}
