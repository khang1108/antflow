import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  FileCheck2,
  GitBranch,
  GitPullRequest,
  Lock,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import {
  PIPELINE_STAGES,
  TRUST_GATES,
  type PipelineTelemetryTone,
} from './landingData';
import {
  FLEET_SIM_SCENARIOS,
  computeSimulationSnapshot,
  type FleetSimScenario,
  type SimulationPhase,
} from './landingShowcaseData';

export interface ShieldTrustStageProps {
  activeStep: number;
  onSelectStep?: (step: number) => void;
  locale?: 'en' | 'vi';
}

const ATTACK_PHASE_DURATION_MS = 1300;

const TONE_STYLES: Record<PipelineTelemetryTone, string> = {
  default: 'text-[#f4f4f5]',
  orange: 'text-[#fb923c]',
  emerald: 'text-[#34d399]',
  amber: 'text-[#fbbf24]',
  cyan: 'text-[#38bdf8]',
  rose: 'text-[#fb7185]',
};

interface ShieldTrustCopy {
  headerBar: string;
  tablistStepsLabel: string;
  tablistReposLabel: string;
  stepTabs: readonly { code: string; label: string }[];
  simulateButton: string;
  resetButton: string;
  phaseAttacking: string;
  phaseContained: string;
  attackPassLabel: string;
  legitDroppedLabel: string;
  oracleLabel: string;
  oracleRed: string;
  oracleGreenShield: string;
  oracleGreenTrust: string;
  worktreeLabel: string;
  decoyPrunedLabel: string;
  containmentRuleLabel: string;
  blastPathLabel: string;
  trustGateHeading: string;
  trustGateCountPrefix: string;
  heldOutNote: string;
  approvalBadgeTitle: string;
  approvalBadgeHash: string;
  approvalBadgeMeta: string;
  draftPrTitle: string;
  draftPrSubtitle: string;
  draftPrCompliance: string;
  traceTitle: string;
  eventsSuffix: string;
  scenarioTitles: Record<FleetSimScenario['id'], string>;
  scenarioSummaries: Record<FleetSimScenario['id'], string>;
  gateMeta: Record<string, { name: string; detail: string }>;
  stageTelemetryLabels: Record<string, readonly string[]>;
}

const STAGE_COPY: Record<'en' | 'vi', ShieldTrustCopy> = {
  en: {
    headerBar: 'antflow / act-03 / shield-and-7-gate-trust',
    tablistStepsLabel: 'Act 3 containment and trust gate steps',
    tablistReposLabel: 'Registered product target scenarios',
    stepTabs: [
      { code: 'ATK', label: 'Exploit Surge' },
      { code: 'SHD', label: 'Shield & Patch' },
      { code: 'PR', label: '7-Gate & Draft PR' },
    ],
    simulateButton: 'Simulate Attack',
    resetButton: 'Sync Scroll',
    phaseAttacking: 'RED: Exploit proven in sandbox',
    phaseContained: 'Shield :4330 Armed',
    attackPassLabel: 'Attack pass',
    legitDroppedLabel: 'Legit dropped',
    oracleLabel: 'Dual Oracle',
    oracleRed: 'RED: Exploit proven in sandbox',
    oracleGreenShield: 'RED -> GREEN (Shield + Worktree)',
    oracleGreenTrust: 'GREEN: 7/7 Trust Gates verified',
    worktreeLabel: 'Isolated Worktree',
    decoyPrunedLabel: 'Decoy pruned (0 tokens)',
    containmentRuleLabel: 'Human-approved Shield :4330 rule',
    blastPathLabel: 'Cross-repo blast path',
    trustGateHeading: 'Fail-Closed Trust Gates (G1-G7)',
    trustGateCountPrefix: 'Passed',
    heldOutNote: 'G4 runs hidden held_out variants never shown to Blue Team.',
    approvalBadgeTitle: 'Single-Use Action-Bound Human Approval',
    approvalBadgeHash: 'SHA256(github_draft_pr:9a2f:V1:d8e1a4c9...)',
    approvalBadgeMeta: 'Consumed once per finding | Never auto-merged to main',
    draftPrTitle: 'Draft PR #148 (1 Finding = 1 PR)',
    draftPrSubtitle: 'Clean branch pushed via backend credential only after SHA256 sign-off.',
    draftPrCompliance: 'TT-77 / TT-50 Compliance Audit Pack attached',
    traceTitle: 'Stage Execution Trace',
    eventsSuffix: 'events',
    scenarioTitles: {
      'saga-race': 'Saga Transfer Race',
      'miniapp-cmrf': 'Cross-MiniApp CMRF Hijack',
      'webhook-ssrf': 'Chained SSRF and Zip-Slip',
    },
    scenarioSummaries: {
      'saga-race':
        'Concurrent HTTP and Kafka saga replay double-debits wallet balance across gateway and ledger.',
      'miniapp-cmrf':
        'Unvalidated 302 callback redirect leaks mini-app OAuth grant across superapp-mini-gateway into finledger-pay.',
      'webhook-ssrf':
        'Gateway webhook relay hits Python FastAPI gRPC fetcher, chaining metadata SSRF into Zip-Slip archive write.',
    },
    gateMeta: {
      G1: { name: 'Exploit Proven', detail: 'Reproduces on HEAD (RED).' },
      G2: { name: 'Patch Verified', detail: 'Blocked on worktree (GREEN).' },
      G3: { name: 'Suite Intact', detail: 'Full testCommand passes.' },
      G4: { name: 'Held-Out Set', detail: 'Hidden mutated variants blocked.' },
      G5: { name: 'Diff Scope', detail: 'Authorized files only.' },
      G6: { name: 'Test Guard', detail: '0 existing tests edited.' },
      G7: { name: 'Integrity', detail: 'Verified diffSha256.' },
    },
    stageTelemetryLabels: {
      'shield-blue': ['Shield :4330', 'Dual Oracle', 'Test Guard'],
      'trust-pr': ['Trust Gates', 'Isolation', 'Compliance'],
    },
  },
  vi: {
    headerBar: 'antflow / hoi-03 / la-chan-va-trust-gate-7-cong',
    tablistStepsLabel: 'Các bước lá chắn và kiểm duyệt ở Hồi 3',
    tablistReposLabel: 'Kịch bản 3 repo mục tiêu đã đăng ký',
    stepTabs: [
      { code: 'ATK', label: 'Xung Đột Khai Thác' },
      { code: 'SHD', label: 'Shield & Vá Worktree' },
      { code: 'PR', label: '7 Cổng & Draft PR' },
    ],
    simulateButton: 'Mô Phỏng Tấn Công',
    resetButton: 'Theo Cuộn Trang',
    phaseAttacking: 'RED: Đã chứng minh khai thác trong sandbox',
    phaseContained: 'Đã Bật Shield :4330',
    attackPassLabel: 'Tỉ lệ lọt tấn công',
    legitDroppedLabel: 'Lưu lượng sạch bị chặn',
    oracleLabel: 'Dual Oracle',
    oracleRed: 'RED: Chứng minh lỗi trên HEAD',
    oracleGreenShield: 'RED -> GREEN (Shield + Worktree)',
    oracleGreenTrust: 'GREEN: Đạt 7/7 Trust Gate',
    worktreeLabel: 'Worktree Cô Lập',
    decoyPrunedLabel: 'Mồi nhử đã loại (0 token)',
    containmentRuleLabel: 'Luật Shield :4330 được con người phê duyệt',
    blastPathLabel: 'Đường lan truyền liên repo',
    trustGateHeading: '7 Cổng Trust Gate Đóng Kín (G1-G7)',
    trustGateCountPrefix: 'Đạt',
    heldOutNote: 'G4 chạy bộ biến thể held_out ẩn mà Blue Team không bao giờ nhìn thấy.',
    approvalBadgeTitle: 'Phê Duyệt Con Người Dùng Một Lần Gắn Hash',
    approvalBadgeHash: 'SHA256(github_draft_pr:9a2f:V1:d8e1a4c9...)',
    approvalBadgeMeta: 'Dùng đúng một lần cho mỗi lỗi | Không bao giờ tự merge vào main',
    draftPrTitle: 'Draft PR #148 (1 Lỗ Hổng = 1 PR)',
    draftPrSubtitle: 'Nhánh sạch chỉ được đẩy bằng credential ở backend sau khi ký SHA256.',
    draftPrCompliance: 'Đính kèm hồ sơ tuân thủ TT-77 / TT-50',
    traceTitle: 'Nhật Ký Thực Thi Chặng',
    eventsSuffix: 'sự kiện',
    scenarioTitles: {
      'saga-race': 'Đua Giao Dịch Saga (Saga Race)',
      'miniapp-cmrf': 'Chiếm Quyền Callback MiniApp CMRF',
      'webhook-ssrf': 'Chuỗi SSRF & Zip-Slip Lưu Trữ',
    },
    scenarioSummaries: {
      'saga-race':
        'Phát lại song song HTTP và Kafka saga khiến ví bị trừ tiền hai lần giữa gateway và sổ cái.',
      'miniapp-cmrf':
        'Chuyển hướng 302 chưa kiểm tra làm rò rỉ mã OAuth mini-app từ superapp-mini-gateway sang finledger-pay.',
      'webhook-ssrf':
        'Webhook gateway gọi gRPC FastAPI Python, nối chuỗi SSRF metadata thành ghi đè tệp Zip-Slip.',
    },
    gateMeta: {
      G1: { name: 'Chứng minh lỗi', detail: 'Tái hiện trên HEAD (RED).' },
      G2: { name: 'Xác minh bản vá', detail: 'Chặn đứng trên worktree (GREEN).' },
      G3: { name: 'Toàn vẹn test', detail: 'Toàn bộ testCommand đạt.' },
      G4: { name: 'Bộ Held-Out ẩn', detail: 'Chặn mọi biến thể đột biến.' },
      G5: { name: 'Phạm vi diff', detail: 'Chỉ sửa tệp được phép.' },
      G6: { name: 'Bảo vệ test cũ', detail: '0 tệp test sẵn có bị sửa.' },
      G7: { name: 'Toàn vẹn SHA256', detail: 'Khớp chính xác diffSha256.' },
    },
    stageTelemetryLabels: {
      'shield-blue': ['Shield :4330', 'Dual Oracle', 'Bảo Vệ Test'],
      'trust-pr': ['Trust Gate', 'Cô Lập PR', 'Tuân Thủ'],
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

export function ShieldTrustStage({
  activeStep,
  onSelectStep,
  locale = 'en',
}: ShieldTrustStageProps) {
  const safeScrollStep: 0 | 1 | 2 = activeStep >= 2 ? 2 : activeStep <= 0 ? 0 : 1;
  const [selectedId, setSelectedId] = useState<FleetSimScenario['id']>('saga-race');
  const [manualOverride, setManualOverride] = useState<{
    boundToScrollStep: 0 | 1 | 2;
    phase: SimulationPhase;
    step: 0 | 1 | 2;
  } | null>(null);
  const timerRef = useRef<number | null>(null);

  const isManualActive =
    manualOverride !== null && manualOverride.boundToScrollStep === safeScrollStep;

  const effectiveStep: 0 | 1 | 2 = isManualActive ? manualOverride.step : safeScrollStep;
  const effectivePhase: SimulationPhase = isManualActive
    ? manualOverride.phase
    : effectiveStep === 0
      ? 'attacking'
      : 'contained';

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
        timerRef.current = null;
      }
    };
  }, [safeScrollStep]);

  const scenario = resolveScenario(selectedId);
  const snapshot = computeSimulationSnapshot(scenario.id, effectivePhase);
  const copy = STAGE_COPY[locale];

  const pipelineStage =
    effectiveStep === 2
      ? (PIPELINE_STAGES[4] ?? PIPELINE_STAGES[3])
      : (PIPELINE_STAGES[3] ?? PIPELINE_STAGES[4]);

  const handleSimulateAttack = () => {
    clearPendingTimer();
    if (prefersReducedMotion()) {
      setManualOverride({
        boundToScrollStep: safeScrollStep,
        phase: 'contained',
        step: 1,
      });
      return;
    }
    setManualOverride({
      boundToScrollStep: safeScrollStep,
      phase: 'attacking',
      step: 0,
    });
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setManualOverride({
        boundToScrollStep: safeScrollStep,
        phase: 'contained',
        step: 1,
      });
    }, ATTACK_PHASE_DURATION_MS);
  };

  const handleResetToScroll = () => {
    clearPendingTimer();
    setManualOverride(null);
  };

  const handleSelectStepTab = (stepIdx: 0 | 1 | 2) => {
    clearPendingTimer();
    setManualOverride(null);
    onSelectStep?.(stepIdx);
  };

  const litGateCount = effectiveStep === 2 ? 7 : effectiveStep === 1 ? 3 : 1;
  const isAttacking = effectivePhase === 'attacking';
  const stateToneClass = isAttacking ? 'text-[#fb7185]' : 'text-[#34d399]';
  const indicatorBgClass = isAttacking ? 'bg-[#fb7185]' : 'bg-[#34d399]';
  const oracleBannerText =
    effectiveStep === 0
      ? copy.oracleRed
      : effectiveStep === 1
        ? copy.oracleGreenShield
        : copy.oracleGreenTrust;

  const telemetryLabels = pipelineStage
    ? (copy.stageTelemetryLabels[pipelineStage.id] ?? [])
    : [];

  return (
    <div data-ui className="landing-glass overflow-hidden rounded-3xl">
      {/* Top bar with context path + 3 step tabs */}
      <div className="landing-glass-bar flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-[#e4e4e7]">
          <Terminal
            className="h-4 w-4 shrink-0"
            style={{ color: isAttacking ? '#fb7185' : '#34d399' }}
          />
          <span className="truncate font-mono">{copy.headerBar}</span>
        </div>

        <div
          role="tablist"
          aria-label={copy.tablistStepsLabel}
          className="flex flex-wrap items-center gap-1.5"
        >
          {([0, 1, 2] as const).map((stepIdx) => {
            const tab = copy.stepTabs[stepIdx];
            const isActive = effectiveStep === stepIdx;
            return (
              <button
                key={tab?.code ?? stepIdx}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => handleSelectStepTab(stepIdx)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-[background-color,color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none ${
                  isActive
                    ? 'bg-[#1f1f24] text-[#fb923c]'
                    : 'bg-[#111114] text-[#a1a1aa] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[#17171b] [@media(hover:hover)_and_(pointer:fine)]:hover:text-[#f4f4f5]'
                }`}
              >
                <span className="font-mono text-[11px]">{tab?.code}</span>
                <span className="hidden sm:inline">{tab?.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-4 p-5 sm:p-6">
        {/* Scenario repo tabs + Simulate Attack replay */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div
            role="tablist"
            aria-label={copy.tablistReposLabel}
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
                  onClick={() => setSelectedId(item.id)}
                  className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-medium transition-[background-color,color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none ${
                    isSelected
                      ? 'bg-[#1f1f24] text-[#fb923c]'
                      : 'bg-[#111114] text-[#e4e4e7] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[#17171b]'
                  }`}
                >
                  {item.shortLabel}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            {isManualActive && (
              <button
                type="button"
                onClick={handleResetToScroll}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#17171b] px-3.5 py-2 text-xs font-medium text-[#e4e4e7] transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[#27272a]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{copy.resetButton}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleSimulateAttack}
              disabled={isManualActive && isAttacking}
              className="inline-flex cursor-pointer items-center justify-center rounded-full bg-[#f97316] px-4 py-2 text-xs font-semibold text-[#0a1020] transition-[background-color,transform,opacity] duration-150 ease-[var(--ease-out)] hover:bg-[#fb923c] active:scale-[0.97] motion-reduce:transition-none disabled:cursor-wait disabled:opacity-75"
            >
              {copy.simulateButton}
            </button>
          </div>
        </div>

        {/* Live Shield metrics & scenario summary */}
        <div className="grid gap-3 lg:grid-cols-12">
          <div className="flex flex-col justify-between gap-4 rounded-2xl bg-[#111114] p-4 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2" aria-live="polite">
                <span
                  aria-hidden="true"
                  className={`h-2.5 w-2.5 shrink-0 rounded-full ${indicatorBgClass}`}
                />
                <span className={`text-xs font-semibold ${stateToneClass}`}>
                  {isAttacking ? copy.phaseAttacking : copy.phaseContained}
                </span>
              </div>
              <span className="text-xs font-medium text-[#fb923c]">{scenario.cwe}</span>
            </div>

            <div>
              <div className="text-base font-bold text-[#f4f4f5]">
                {copy.scenarioTitles[scenario.id]}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[#a1a1aa]">
                {copy.scenarioSummaries[scenario.id]}
              </p>
              <div className="mt-2 truncate font-mono text-xs text-[#e4e4e7]">
                {scenario.entryRoute}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 rounded-xl bg-[#17171b] px-3.5 py-2.5">
              <div>
                <div className="text-[11px] text-[#a1a1aa]">{copy.attackPassLabel}</div>
                <div className={`text-2xl font-bold tabular-nums ${stateToneClass}`}>
                  {snapshot.attackPassPct}%
                </div>
              </div>
              <div className="text-right">
                <div className="text-[11px] text-[#a1a1aa]">{copy.legitDroppedLabel}</div>
                <div className="text-2xl font-bold tabular-nums text-[#34d399]">
                  {snapshot.legitBlocked}%
                </div>
              </div>
            </div>
          </div>

          {/* Right column changes cleanly per step 0 / 1 / 2 */}
          <div className="flex flex-col justify-between gap-3 rounded-2xl bg-[#111114] p-4 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#f4f4f5]">
                {isAttacking ? (
                  <ShieldAlert className="h-4 w-4 text-[#fb7185]" />
                ) : (
                  <ShieldCheck className="h-4 w-4 text-[#34d399]" />
                )}
                <span>{copy.oracleLabel}:</span>
                <span className={stateToneClass}>{oracleBannerText}</span>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#17171b] px-2.5 py-0.5 font-mono text-[11px] text-[#fb923c]">
                <GitBranch className="h-3 w-3" />
                {scenario.worktreeBranch}
              </span>
            </div>

            {effectiveStep === 0 && (
              <div className="space-y-2.5">
                <div className="rounded-xl bg-[#17171b] p-3">
                  <div className="text-[11px] text-[#a1a1aa]">{copy.blastPathLabel}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-xs text-[#f4f4f5]">
                    {scenario.blastNodes.map((node, idx) => (
                      <span key={node} className="inline-flex items-center gap-1.5">
                        <span className="rounded bg-[#111114] px-2 py-0.5">{node}</span>
                        {idx < scenario.blastNodes.length - 1 && (
                          <span className="text-[#fb7185]">-&gt;</span>
                        )}
                      </span>
                    ))}
                  </div>
                  <div className="mt-2 font-mono text-xs text-[#fb7185]">
                    {scenario.sinkSymbol}
                  </div>
                </div>

                <div className="rounded-xl bg-[#17171b] p-3">
                  <div className="text-[11px] text-[#34d399]">{copy.decoyPrunedLabel}</div>
                  <div className="mt-1 font-mono text-xs text-[#e4e4e7]">
                    {scenario.decoyGuard} ({scenario.decoyRoute})
                  </div>
                </div>
              </div>
            )}

            {effectiveStep === 1 && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#17171b] px-3.5 py-2.5">
                  <div>
                    <div className="text-[11px] text-[#a1a1aa]">{copy.containmentRuleLabel}</div>
                    <div className="mt-0.5 font-mono text-xs font-semibold text-[#34d399]">
                      {scenario.containmentRule}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] text-[#a1a1aa]">{copy.worktreeLabel}</div>
                    <div className="mt-0.5 font-mono text-xs font-semibold text-[#f4f4f5]">
                      {scenario.worktreeBranch}
                    </div>
                  </div>
                </div>

                <pre className="overflow-x-auto rounded-xl bg-[#09090b] p-3.5 font-mono text-xs leading-relaxed text-[#e4e4e7]">
                  <code>{scenario.ruleSnippet}</code>
                </pre>
              </div>
            )}

            {effectiveStep === 2 && (
              <div className="space-y-2.5">
                <div className="rounded-xl bg-[#17171b] p-3.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#fb923c]">
                    <Lock className="h-3.5 w-3.5" />
                    <span>{copy.approvalBadgeTitle}</span>
                  </div>
                  <div className="mt-1.5 font-mono text-xs text-[#f4f4f5]">
                    {copy.approvalBadgeHash}
                  </div>
                  <div className="mt-1 text-[11px] text-[#a1a1aa]">{copy.approvalBadgeMeta}</div>
                </div>

                <div className="flex flex-col gap-2 rounded-xl bg-[#17171b] p-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-bold text-[#34d399]">
                      <GitPullRequest className="h-4 w-4" />
                      <span>{copy.draftPrTitle}</span>
                    </div>
                    <div className="mt-1 text-xs text-[#e4e4e7]">{copy.draftPrSubtitle}</div>
                  </div>
                  <div className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#111114] px-2.5 py-1.5 text-[11px] font-medium text-[#fbbf24]">
                    <FileCheck2 className="h-3.5 w-3.5" />
                    <span>{copy.draftPrCompliance}</span>
                  </div>
                </div>
              </div>
            )}

            {/* Trust Gates G1-G7 */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#e4e4e7]">
                  {copy.trustGateHeading}
                </span>
                <span className="text-xs font-semibold tabular-nums text-[#34d399]">
                  {copy.trustGateCountPrefix}: {litGateCount} / {TRUST_GATES.length}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-7">
                {TRUST_GATES.map((gate, idx) => {
                  const passed = idx < litGateCount;
                  const meta = copy.gateMeta[gate.code];
                  return (
                    <div
                      key={gate.code}
                      title={`${gate.code}: ${meta?.name ?? gate.name} - ${meta?.detail ?? gate.detail}`}
                      className={`rounded-lg px-2 py-1.5 transition-[background-color,color] duration-150 ${
                        passed
                          ? 'bg-emerald-500/15 text-[#34d399]'
                          : 'bg-[#17171b] text-[#71717a]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 font-mono text-xs font-semibold">
                        <span>{gate.code}</span>
                        {passed && <CheckCircle2 className="h-3 w-3 shrink-0" />}
                      </div>
                      <div className="mt-0.5 truncate text-[10px]">
                        {meta?.name ?? gate.name}
                      </div>
                    </div>
                  );
                })}
              </div>

              {effectiveStep === 2 && (
                <p className="text-[11px] text-[#a1a1aa]">{copy.heldOutNote}</p>
              )}
            </div>
          </div>
        </div>

        {/* Pipeline stage logs + telemetry */}
        {pipelineStage && (
          <div className="space-y-3">
            <div className="rounded-xl bg-[#09090b] p-3.5">
              <div className="mb-2 flex items-center justify-between text-xs text-[#a1a1aa]">
                <span>{copy.traceTitle}</span>
                <span className="tabular-nums">
                  {pipelineStage.logs.length} {copy.eventsSuffix}
                </span>
              </div>
              <pre className="overflow-x-auto font-mono text-xs leading-relaxed text-[#e4e4e7]">
                <code>
                  {pipelineStage.logs
                    .map((line) => `${line.time}  [${line.tag}]  ${line.message}`)
                    .join('\n')}
                </code>
              </pre>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {pipelineStage.telemetry.map((metric, idx) => (
                <div key={metric.label} className="rounded-xl bg-[#111114] px-3.5 py-2.5">
                  <div className="text-xs text-[#a1a1aa]">
                    {telemetryLabels[idx] ?? metric.label}
                  </div>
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
        )}
      </div>
    </div>
  );
}
