import { useEffect, useRef, useState } from 'react';
import { Check, GitPullRequest, RotateCcw } from 'lucide-react';
import { TRUST_GATES } from './landingData';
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

interface ShieldTrustCopy {
  tablistReposLabel: string;
  simulateButton: string;
  resetButton: string;
  attackLeakLabel: string;
  realUsersLabel: string;
  trackLabel: string;
  passedWord: string;
  verifiedWord: string;
  pendingGatesBar: string;
  draftPrReadyBar: string;
  statusByScenario: Record<FleetSimScenario['id'], readonly [string, string, string]>;
  gateNames: Record<string, string>;
}

const STAGE_COPY: Record<'en' | 'vi', ShieldTrustCopy> = {
  en: {
    tablistReposLabel: 'Protected product applications',
    simulateButton: 'Simulate Attack',
    resetButton: 'Sync Scroll',
    attackLeakLabel: 'Attack Leak',
    realUsersLabel: 'Real Users Disrupted',
    trackLabel: 'Safety Verification Track',
    passedWord: 'Passed',
    verifiedWord: 'Verified',
    pendingGatesBar: 'Waiting for all 7 safety gates before Draft PR sign-off',
    draftPrReadyBar: 'Draft PR #148 Ready for Human Sign-Off · 1 Bug = 1 PR',
    statusByScenario: {
      'saga-race': [
        'finledger-pay · Concurrent transfer exploit proven. Ready to shield live traffic.',
        'finledger-pay · Traffic shield armed while an isolated fix is verified.',
        'finledger-pay · Attack stopped completely and cleared all seven verification gates.',
      ],
      'miniapp-cmrf': [
        'superapp-mini-gateway · Callback redirect hijack proven. Ready to shield live traffic.',
        'superapp-mini-gateway · Traffic shield armed while an isolated fix is verified.',
        'superapp-mini-gateway · Redirect hijack blocked and cleared all seven verification gates.',
      ],
      'webhook-ssrf': [
        'docflow-vault-py · Archive fetch escape proven. Ready to shield live traffic.',
        'docflow-vault-py · Traffic shield armed while an isolated fix is verified.',
        'docflow-vault-py · Unsafe archive fetch blocked and cleared all seven verification gates.',
      ],
    },
    gateNames: {
      G1: 'Original Exploit',
      G2: 'Public & Red Variants',
      G3: 'Held-Out Variants',
      G4: 'Target Tests',
      G5: 'App Health & Invariants',
      G6: 'Diff Scope',
      G7: 'Diff Integrity',
    },
  },
  vi: {
    tablistReposLabel: 'Các ứng dụng sản phẩm đang được bảo vệ',
    simulateButton: 'Mô Phỏng Tấn Công',
    resetButton: 'Theo Cuộn',
    attackLeakLabel: 'Tấn Công Lọt Qua',
    realUsersLabel: 'Khách Thật Bị Ảnh Hưởng',
    trackLabel: 'Chuỗi Xác Minh Bảy Cổng An Toàn',
    passedWord: 'Đạt',
    verifiedWord: 'Đã Xác Minh',
    pendingGatesBar: 'Đang kiểm chứng đủ 7 cổng an toàn trước khi mở Draft PR',
    draftPrReadyBar: 'Draft PR #148 Sẵn Sàng Chờ Ký Duyệt · 1 Lỗi = 1 PR',
    statusByScenario: {
      'saga-race': [
        'finledger-pay · Đã tái hiện lỗi xung đột chuyển tiền, sẵn sàng bật lá chắn bảo vệ.',
        'finledger-pay · Lá chắn đang chặn lưu lượng tấn công trong lúc kiểm thử bản vá.',
        'finledger-pay · Tấn công bị chặn hoàn toàn và bản vá vượt qua bảy cổng kiểm chứng.',
      ],
      'miniapp-cmrf': [
        'superapp-mini-gateway · Đã tái hiện lỗi chuyển hướng đăng nhập, sẵn sàng bật lá chắn.',
        'superapp-mini-gateway · Lá chắn đang chặn chuyển hướng lạ trong lúc kiểm thử bản vá.',
        'superapp-mini-gateway · Lỗi chuyển hướng bị chặn hoàn toàn và đạt đủ bảy cổng kiểm chứng.',
      ],
      'webhook-ssrf': [
        'docflow-vault-py · Đã tái hiện lỗi tải tệp nén nguy hiểm, sẵn sàng bật lá chắn.',
        'docflow-vault-py · Lá chắn đang chặn truy vấn nguy hiểm trong lúc kiểm thử bản vá.',
        'docflow-vault-py · Lỗi tệp nén bị chặn hoàn toàn và bản vá đạt đủ bảy cổng kiểm chứng.',
      ],
    },
    gateNames: {
      G1: 'Khai Thác Gốc',
      G2: 'Biến Thể Công Khai & Red',
      G3: 'Biến Thể Ẩn (Held-Out)',
      G4: 'Bộ Kiểm Thử Mục Tiêu',
      G5: 'Sức Khỏe & Bất Biến',
      G6: 'Phạm Vi Bản Vá',
      G7: 'Toàn Vẹn Bản Vá',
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

function useAnimatedInt(target: number, durationMs = 480): number {
  const [animatedState, setAnimatedState] = useState<number>(target);
  const currentValueRef = useRef<number>(target);
  const canAnimate =
    typeof window !== 'undefined' &&
    typeof window.requestAnimationFrame === 'function' &&
    !prefersReducedMotion();

  useEffect(() => {
    if (!canAnimate) {
      currentValueRef.current = target;
      return;
    }

    const startValue = currentValueRef.current;
    if (startValue === target) return;

    let rafId = 0;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const rawT = Math.min(1, Math.max(0, elapsed / durationMs));
      const eased = rawT >= 1 ? 1 : 1 - Math.pow(2, -10 * rawT);
      const nextValue = Math.round(startValue + (target - startValue) * eased);
      currentValueRef.current = nextValue;
      setAnimatedState((prev) => (prev === nextValue ? prev : nextValue));

      if (rawT < 1) {
        rafId = window.requestAnimationFrame(step);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [canAnimate, durationMs, target]);

  return canAnimate ? animatedState : target;
}

export function ShieldTrustStage({ activeStep, locale = 'en' }: ShieldTrustStageProps) {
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
  const animatedAttackPct = useAnimatedInt(snapshot.attackPassPct, 480);
  const animatedLegitBlocked = useAnimatedInt(snapshot.legitBlocked, 420);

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

  const litGateCount = effectiveStep === 2 ? 7 : effectiveStep === 1 ? 3 : 1;
  const isAttacking = effectivePhase === 'attacking';
  const attackToneClass = isAttacking ? 'text-[#fb7185]' : 'text-[#34d399]';
  const progressLabel =
    litGateCount === TRUST_GATES.length
      ? `${litGateCount}/${TRUST_GATES.length} ${copy.verifiedWord}`
      : `${litGateCount}/${TRUST_GATES.length} ${copy.passedWord}`;

  return (
    <div data-ui className="landing-glass mx-auto max-w-4xl rounded-3xl p-6 sm:p-10">
      {/* Top bar: 3-app switcher + Simulate Attack */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label={copy.tablistReposLabel}
          className="flex flex-wrap items-center gap-1.5"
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
                className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-medium transition-[background-color,color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 ${
                  isSelected
                    ? 'bg-[#1f1f24] text-[#fb923c]'
                    : 'bg-[#111114] text-[#a1a1aa] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[#17171b] [@media(hover:hover)_and_(pointer:fine)]:hover:text-[#f4f4f5]'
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
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#17171b] px-3.5 py-2 text-xs font-medium text-[#e4e4e7] transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[#27272a]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{copy.resetButton}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleSimulateAttack}
            disabled={isManualActive && isAttacking}
            className="inline-flex cursor-pointer items-center justify-center rounded-full bg-[#f97316] px-4 py-2 text-xs font-semibold text-[#0a1020] transition-[background-color,transform,opacity] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 disabled:cursor-wait disabled:opacity-75 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[#fb923c]"
          >
            {copy.simulateButton}
          </button>
        </div>
      </div>

      {/* Centerpiece: Two monumental side-by-side numbers */}
      <div className="mt-8 grid grid-cols-2 gap-6 py-4 text-center sm:gap-10 sm:py-6">
        <div aria-live="polite">
          <div
            className={`text-5xl font-bold leading-none tracking-[-0.04em] tabular-nums transition-colors duration-300 ease-[var(--ease-expo)] motion-reduce:transition-none sm:text-7xl ${attackToneClass}`}
          >
            {animatedAttackPct}%
          </div>
          <div className="mt-3 text-xs font-medium text-[#a1a1aa] sm:text-sm">
            {copy.attackLeakLabel}
          </div>
        </div>

        <div>
          <div className="text-5xl font-bold leading-none tracking-[-0.04em] tabular-nums text-[#34d399] sm:text-7xl">
            {animatedLegitBlocked}%
          </div>
          <div className="mt-3 text-xs font-medium text-[#a1a1aa] sm:text-sm">
            {copy.realUsersLabel}
          </div>
        </div>
      </div>

      {/* Crisp human status line (stacked crossfade) */}
      <div className="keynote-stack mx-auto mt-2 max-w-2xl">
        {copy.statusByScenario[scenario.id].map((line, lineIdx) => {
          const lineState =
            lineIdx === effectiveStep ? 'active' : lineIdx < effectiveStep ? 'before' : 'after';
          return (
            <p
              key={`${scenario.id}-${lineIdx}`}
              data-state={lineState}
              aria-hidden={lineIdx !== effectiveStep}
              className="keynote-stack-item text-center text-sm leading-relaxed text-[#e4e4e7] sm:text-base"
            >
              {line}
            </p>
          );
        })}
      </div>

      {/* Bottom track: Sleek horizontal 7-Lock Verification Track (G1..G7) */}
      <div className="mt-8 border-t border-white/[0.08] pt-6">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-medium text-[#a1a1aa]">{copy.trackLabel}</span>
          <span className="font-semibold tabular-nums text-[#34d399]">{progressLabel}</span>
        </div>

        <div className="relative mt-4 flex items-center justify-between gap-1.5 sm:gap-2">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-4 right-4 top-1/2 h-px -translate-y-1/2 bg-white/10"
          />

          {TRUST_GATES.map((gate, idx) => {
            const passed = idx < litGateCount;
            const gateName = copy.gateNames[gate.code] ?? gate.name;
            return (
              <div
                key={gate.code}
                title={`${gate.code}: ${gateName}`}
                aria-label={`${gate.code} ${gateName}`}
                style={{ transitionDelay: `${idx * 35}ms` }}
                className={`relative z-10 flex h-9 flex-1 items-center justify-center gap-1 rounded-full border text-xs font-semibold tabular-nums transition-[background-color,border-color,color,transform] duration-300 ease-[var(--ease-expo)] motion-reduce:transition-none sm:h-10 ${
                  passed
                    ? 'scale-100 border-emerald-400/40 bg-[#0d241c] text-[#34d399]'
                    : 'scale-[0.98] border-white/[0.08] bg-[#111114] text-[#71717a]'
                }`}
              >
                <span>{gate.code}</span>
                {passed && <Check className="hidden h-3.5 w-3.5 shrink-0 sm:inline" aria-hidden="true" />}
              </div>
            );
          })}
        </div>

        {/* Constant-height footer slot so card height never jumps across steps */}
        <div className="keynote-stack mt-5">
          <div
            data-state={effectiveStep === 2 ? 'before' : 'active'}
            aria-hidden={effectiveStep === 2}
            className="keynote-stack-item flex items-center justify-center gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 text-center text-xs font-medium text-[#a1a1aa] sm:text-sm"
          >
            <span>{copy.pendingGatesBar}</span>
          </div>

          <div
            data-state={effectiveStep === 2 ? 'active' : 'after'}
            aria-hidden={effectiveStep !== 2}
            className="keynote-stack-item flex items-center justify-center gap-2.5 rounded-2xl border border-emerald-400/25 bg-emerald-500/12 px-4 py-3 text-center text-xs font-semibold text-[#34d399] sm:text-sm"
          >
            <GitPullRequest className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{copy.draftPrReadyBar}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
