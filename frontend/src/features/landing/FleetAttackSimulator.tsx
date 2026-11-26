import { useEffect, useRef, useState } from 'react';
import console3dCampusImg from '../../assets/landing/console-3d-campus.png';
import consoleFleetGraphImg from '../../assets/landing/console-fleet-graph.png';
import {
  FLEET_SIM_SCENARIOS,
  computeSimulationSnapshot,
  type FleetSimScenario,
  type SimulationPhase,
} from './landingShowcaseData';

export interface FleetAttackSimulatorProps {
  locale?: 'en' | 'vi';
  phaseOverride?: SimulationPhase;
}

const ATTACK_PHASE_DURATION_MS = 1300;

interface SimulatorLocaleCopy {
  heading: string;
  tablistLabel: string;
  simulateButton: string;
  phaseAttacking: string;
  phaseContained: string;
  phaseStandby: string;
  attackPassLabel: string;
  legitDroppedLabel: string;
  channelArrow: string;
  commentWorktree: string;
  commentPruned: string;
  commentStatus: string;
  tokensLabel: string;
  campusAlt: string;
  campusCaption: string;
  fleetAlt: string;
  fleetCaption: string;
  scenarioTitles: Record<FleetSimScenario['id'], string>;
}

const SIMULATOR_COPY: Record<'en' | 'vi', SimulatorLocaleCopy> = {
  en: {
    heading: 'Shield in Motion',
    tablistLabel: 'Registered product target scenarios',
    simulateButton: 'Simulate Attack',
    phaseAttacking: 'Exploit Replay',
    phaseContained: 'Shield :4330 Armed',
    phaseStandby: 'Standby',
    attackPassLabel: 'Attack pass',
    legitDroppedLabel: 'Legit dropped',
    channelArrow: 'to',
    commentWorktree: 'worktree',
    commentPruned: 'pruned',
    commentStatus: 'status',
    tokensLabel: '0 tokens',
    campusAlt:
      'AntFlow 3D virtual office console showing three product department floors and eight active response team roles',
    campusCaption: 'Eight specialists in 3D office',
    fleetAlt:
      'AntFlow Fleet Knowledge Graph linking finledger-pay and minibank-mobile across HTTP and Kafka channels with peer negotiation',
    fleetCaption: 'Multi-repo Fleet Knowledge Graph view',
    scenarioTitles: {
      'saga-race': 'Saga Transfer Race',
      'miniapp-cmrf': 'Cross-MiniApp CMRF Hijack',
      'webhook-ssrf': 'Chained SSRF and Zip-Slip',
    },
  },
  vi: {
    heading: 'Lá Chắn Vận Hành Thực Tế',
    tablistLabel: 'Kịch bản các repo sản phẩm đã đăng ký',
    simulateButton: 'Mô Phỏng Tấn Công',
    phaseAttacking: 'Đang Tái Hiện Khai Thác',
    phaseContained: 'Đã Bật Shield :4330',
    phaseStandby: 'Sẵn Sàng',
    attackPassLabel: 'Tỉ lệ lọt tấn công',
    legitDroppedLabel: 'Lưu lượng sạch bị chặn',
    channelArrow: 'tới',
    commentWorktree: 'worktree',
    commentPruned: 'loại bỏ mồi nhử',
    commentStatus: 'trạng thái',
    tokensLabel: '0 token',
    campusAlt:
      'Sàn vận hành 3D AntFlow hiển thị ba khối sản phẩm và tám chuyên gia ứng phó đang hoạt động',
    campusCaption: 'Tám chuyên gia trên sàn 3D',
    fleetAlt:
      'Đồ thị Fleet Knowledge Graph liên kết finledger-pay và minibank-mobile qua kênh HTTP và Kafka',
    fleetCaption: 'Góc nhìn Fleet Knowledge Graph liên repo',
    scenarioTitles: {
      'saga-race': 'Đua Giao Dịch Saga (Saga Race)',
      'miniapp-cmrf': 'Chiếm Quyền Callback MiniApp CMRF',
      'webhook-ssrf': 'Chuỗi SSRF & Zip-Slip Lưu Trữ',
    },
  },
};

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

export function FleetAttackSimulator({
  locale = 'en',
  phaseOverride,
}: FleetAttackSimulatorProps = {}) {
  const [selectedId, setSelectedId] = useState<FleetSimScenario['id']>('saga-race');
  const [phase, setPhase] = useState<SimulationPhase>('normal');
  const timerRef = useRef<number | null>(null);

  const activePhase: SimulationPhase = phaseOverride ?? phase;
  const scenario = resolveScenario(selectedId);
  const snapshot = computeSimulationSnapshot(scenario.id, activePhase);
  const copy = SIMULATOR_COPY[locale];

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
    if (phaseOverride === undefined) {
      setPhase('normal');
    }
  };

  const handleSimulateAttack = () => {
    if (phaseOverride !== undefined) return;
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
    activePhase === 'attacking'
      ? copy.phaseAttacking
      : activePhase === 'contained'
        ? copy.phaseContained
        : copy.phaseStandby;

  const stateToneClass =
    activePhase === 'attacking'
      ? 'text-[#fb7185]'
      : activePhase === 'contained'
        ? 'text-[#34d399]'
        : 'text-[#e4e4e7]';

  const indicatorBgClass =
    activePhase === 'attacking'
      ? 'bg-[#fb7185]'
      : activePhase === 'contained'
        ? 'bg-[#34d399]'
        : 'bg-zinc-500';

  const codeSnippet = [
    `# ${copy.commentWorktree}: ${scenario.worktreeBranch}`,
    `# ${copy.commentPruned}: ${scenario.decoyGuard} (${copy.tokensLabel})`,
    `# ${copy.commentStatus}: ${snapshot.oracleState}`,
    '',
    scenario.ruleSnippet,
  ].join('\n');

  return (
    <div className="mx-auto max-w-7xl px-5 sm:px-8" data-reveal="">
      <h2
        className="text-3xl font-bold tracking-[-0.03em] text-[#f4f4f5] sm:text-4xl"
        style={{ textWrap: 'balance' }}
      >
        {copy.heading}
      </h2>

      <div data-ui className="landing-glass mt-7 rounded-3xl p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div
            role="tablist"
            aria-label={copy.tablistLabel}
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
                  className={`cursor-pointer rounded-full px-4 py-2 text-sm font-medium transition-[background-color,color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 ${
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
            disabled={activePhase === 'attacking' || phaseOverride !== undefined}
            className="inline-flex cursor-pointer items-center justify-center rounded-full bg-[#f97316] px-5 py-2.5 text-sm font-semibold text-[#0a1020] transition-[background-color,transform,opacity] duration-150 ease-[var(--ease-out)] hover:bg-[#fb923c] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 disabled:cursor-not-allowed disabled:opacity-65"
          >
            {copy.simulateButton}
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
              <div className="text-lg font-bold text-[#f4f4f5]">
                {copy.scenarioTitles[scenario.id]}
              </div>
              <div className="mt-1 truncate text-sm text-[#e4e4e7]">{scenario.entryRoute}</div>
              <div className="mt-1 text-[13px] text-[#a1a1aa]">
                {scenario.sourceRepo} {copy.channelArrow} {scenario.targetRepo} ({scenario.protocol})
              </div>
            </div>

            <div className="flex items-end justify-between gap-4 rounded-xl bg-[#17171b] px-4 py-3">
              <div>
                <div className="text-[13px] text-[#a1a1aa]">{copy.attackPassLabel}</div>
                <div className={`text-3xl font-bold tabular-nums ${stateToneClass}`}>
                  {snapshot.attackPassPct}%
                </div>
              </div>
              <div className="text-right">
                <div className="text-[13px] text-[#a1a1aa]">{copy.legitDroppedLabel}</div>
                <div className="text-lg font-semibold tabular-nums text-[#34d399]">
                  {snapshot.legitBlocked}%
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7">
            <pre className="flex h-full items-center overflow-x-auto rounded-2xl bg-[#111114] p-5 font-mono text-[13px] leading-relaxed text-[#e4e4e7]">
              <code>{codeSnippet}</code>
            </pre>
          </div>
        </div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-12">
        <figure className="landing-glass rounded-3xl p-3 lg:col-span-7">
          <img
            src={console3dCampusImg}
            alt={copy.campusAlt}
            width={1440}
            height={900}
            loading="lazy"
            decoding="async"
            className="w-full rounded-2xl object-cover"
          />
          <figcaption className="mt-3 px-2 pb-1 text-[16px] text-[#e4e4e7]">
            {copy.campusCaption}
          </figcaption>
        </figure>

        <figure className="landing-glass rounded-3xl p-3 lg:col-span-5">
          <img
            src={consoleFleetGraphImg}
            alt={copy.fleetAlt}
            width={1440}
            height={1325}
            loading="lazy"
            decoding="async"
            className="w-full rounded-2xl object-cover"
          />
          <figcaption className="mt-3 px-2 pb-1 text-[16px] text-[#e4e4e7]">
            {copy.fleetCaption}
          </figcaption>
        </figure>
      </div>
    </div>
  );
}
