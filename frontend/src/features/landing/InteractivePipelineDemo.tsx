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

export interface InteractivePipelineDemoProps {
  locale?: 'en' | 'vi';
  activeStageOverride?: number;
}

const TONE_STYLES: Record<PipelineTelemetryTone, string> = {
  default: 'text-[#f4f4f5]',
  orange: 'text-[#fb923c]',
  emerald: 'text-emerald-300',
  amber: 'text-amber-300',
  cyan: 'text-cyan-300',
  rose: 'text-rose-300',
};

interface StageLocaleOverride {
  title: string;
  ownerRole: string;
  summary: string;
  telemetryLabels: readonly string[];
}

interface PipelineDemoCopy {
  heading: string;
  lead: string;
  tablistLabel: string;
  prevAria: string;
  nextAria: string;
  pauseAria: string;
  playAria: string;
  pauseLabel: string;
  playLabel: string;
  inputLabel: string;
  outputLabel: string;
  traceLabel: string;
  eventsSuffix: string;
  trustGateLabel: string;
  stagesById: Record<string, StageLocaleOverride>;
  gateNames: Record<string, string>;
}

const DEMO_COPY: Record<'en' | 'vi', PipelineDemoCopy> = {
  en: {
    heading: 'Five stages from signal to Draft PR',
    lead: 'Every CVE advisory, diff audit, and Gateway traffic cluster travels through zero-token AST reachability, isolated Docker verification, and seven fail-closed trust gates before opening a single pull request.',
    tablistLabel: 'AntFlow audit pipeline stages',
    prevAria: 'Previous pipeline stage',
    nextAria: 'Next pipeline stage',
    pauseAria: 'Pause pipeline walkthrough',
    playAria: 'Play pipeline walkthrough',
    pauseLabel: 'Pause',
    playLabel: 'Play',
    inputLabel: 'Input artifact',
    outputLabel: 'Output artifact',
    traceLabel: 'Streamed execution trace',
    eventsSuffix: 'events',
    trustGateLabel: 'Trust Gate Status (G1-G7)',
    stagesById: {},
    gateNames: {},
  },
  vi: {
    heading: 'Năm chặng từ tín hiệu tới Draft PR',
    lead: 'Mọi cảnh báo CVE, kiểm toán diff và cụm lưu lượng Gateway đều đi qua phân tích AST 0-token, xác minh Docker cô lập và 7 cổng Trust Gate đóng kín khi chưa đạt chuẩn trước khi mở PR.',
    tablistLabel: 'Các chặng trong quy trình kiểm toán AntFlow',
    prevAria: 'Chặng trước',
    nextAria: 'Chặng tiếp theo',
    pauseAria: 'Tạm dừng trình diễn quy trình',
    playAria: 'Chạy trình diễn quy trình',
    pauseLabel: 'Tạm dừng',
    playLabel: 'Chạy',
    inputLabel: 'Đầu vào',
    outputLabel: 'Đầu ra',
    traceLabel: 'Nhật ký thực thi trực tiếp',
    eventsSuffix: 'sự kiện',
    trustGateLabel: 'Trạng Thái Trust Gate (G1-G7)',
    stagesById: {
      signals: {
        title: 'Tiếp Nhận & Đối Chiếu Tín Hiệu',
        ownerRole: 'Threat Intel & Triage',
        summary:
          'Đối chiếu cảnh báo OSV/CVE, kiểm toán theo diff hoặc định kỳ, cùng cụm lưu lượng trực tiếp trên Shield Gateway :4330.',
        telemetryLabels: ['Nguồn Tín Hiệu', 'Phạm Vi Kiểm Toán', 'Bí Mật'],
      },
      graphify: {
        title: 'Native Security Graphify',
        ownerRole: 'Recon & Threat Modeler',
        summary:
          'AST TypeScript/Python và FleetKnowledgeGraph dựng bản đồ ENTRY_*, GUARDED_BY và SINK_* với chi phí 0 token LLM.',
        telemetryLabels: ['Đường Khả Dụng', 'Bộ Phân Tích', 'Chi Phí LLM'],
      },
      'red-exploit': {
        title: 'Chứng Minh Khai Thác Docker Cô Lập',
        ownerRole: 'Red Team Operator',
        summary:
          'Chạy PoC toàn ứng dụng trong container --network=none để chứng minh khả năng khai thác trước khi chạm vào mã nguồn.',
        telemetryLabels: ['Cô Lập', 'Trạng Thái Oracle', 'Giới Hạn Container'],
      },
      'shield-blue': {
        title: 'Shield :4330 & Vá Lỗi Trong Worktree',
        ownerRole: 'Containment & Blue Engineer',
        summary:
          'Kích hoạt Shield :4330 được con người phê duyệt (0% lọt tấn công) trong khi Blue vá lỗi trên git worktree cô lập từng lỗ hổng.',
        telemetryLabels: ['Shield :4330', 'Dual Oracle', 'Bảo Vệ Test'],
      },
      'trust-pr': {
        title: 'Trust Gate 7 Cổng & Draft PR',
        ownerRole: 'Gatekeeper & Arbiter',
        summary:
          'Kiểm tra G1-G7 với bộ biến thể held-out ẩn; phê duyệt SHA256 dùng một lần của con người mở đúng 1 Draft PR cho mỗi lỗi.',
        telemetryLabels: ['Trust Gate', 'Cô Lập PR', 'Tuân Thủ'],
      },
    },
    gateNames: {
      G1: 'Chứng minh lỗi trên HEAD',
      G2: 'Xác minh bản vá (GREEN)',
      G3: 'Toàn bộ test giữ nguyên',
      G4: 'Chặn biến thể held-out ẩn',
      G5: 'Chỉ sửa tệp được phép',
      G6: 'Không sửa tệp test có sẵn',
      G7: 'Toàn vẹn diffSha256',
    },
  },
};

export function InteractivePipelineDemo({
  locale = 'en',
  activeStageOverride,
}: InteractivePipelineDemoProps = {}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [reducedMotion] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [isPlaying, setIsPlaying] = useState(() => !reducedMotion);

  const isControlled = activeStageOverride !== undefined;
  const resolvedIndex = isControlled
    ? Math.max(0, Math.min(PIPELINE_STAGES.length - 1, activeStageOverride))
    : activeIndex;

  useEffect(() => {
    if (!isPlaying || isControlled) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % PIPELINE_STAGES.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [isPlaying, isControlled]);

  const stage = PIPELINE_STAGES[resolvedIndex] ?? PIPELINE_STAGES[0];
  if (!stage) return null;

  const copy = DEMO_COPY[locale];
  const stageLocale = copy.stagesById[stage.id];
  const displayTitle = stageLocale?.title ?? stage.title;
  const displayOwner = stageLocale?.ownerRole ?? stage.ownerRole;
  const displaySummary = stageLocale?.summary ?? stage.summary;

  const handleSelectStage = (index: number) => {
    if (isControlled) return;
    setActiveIndex(index);
    setIsPlaying(false);
  };

  const handleStep = (delta: number) => {
    if (isControlled) return;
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
          {copy.heading}
        </h2>
        <p className="mt-4 text-base leading-relaxed text-zinc-300">{copy.lead}</p>

        <div
          className="mt-8 flex flex-col gap-2"
          role="tablist"
          aria-label={copy.tablistLabel}
        >
          {PIPELINE_STAGES.map((item, idx) => {
            const isActive = idx === resolvedIndex;
            const itemLocale = copy.stagesById[item.id];
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => handleSelectStage(idx)}
                className={`flex w-full items-center justify-between gap-4 rounded-xl px-4 py-3.5 text-left transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 ${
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
                      {itemLocale?.title ?? item.title}
                    </div>
                    <div className="mt-0.5 truncate text-[13px] text-zinc-400">
                      {itemLocale?.ownerRole ?? item.ownerRole}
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
              disabled={isControlled}
              aria-label={copy.prevAria}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.06] text-zinc-200 transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] motion-reduce:transition-none disabled:opacity-45 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/[0.12]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsPlaying((prev) => !prev)}
              disabled={isControlled}
              aria-label={isPlaying ? copy.pauseAria : copy.playAria}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] motion-reduce:transition-none disabled:opacity-45 ${
                isPlaying && !isControlled
                  ? 'bg-[#f4f4f5] text-zinc-950'
                  : 'bg-white/[0.06] text-zinc-200 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/[0.12]'
              }`}
            >
              {isPlaying && !isControlled ? (
                <Pause className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              {isPlaying && !isControlled ? copy.pauseLabel : copy.playLabel}
            </button>
            <button
              type="button"
              onClick={() => handleStep(1)}
              disabled={isControlled}
              aria-label={copy.nextAria}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.06] text-zinc-200 transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] motion-reduce:transition-none disabled:opacity-45 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/[0.12]"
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
                <span>{displayTitle}</span>
              </div>
              <div className="mt-1 text-xs text-zinc-400">
                {displayOwner} | {stage.sandbox} | Bedrock{' '}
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

          <p className="text-sm leading-relaxed text-zinc-300">{displaySummary}</p>

          {/* Input -> Output Artifact Summary */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-white/[0.04] p-3.5">
              <div className="text-xs text-zinc-400">{copy.inputLabel}</div>
              <div className="mt-1 text-sm font-medium text-[#f4f4f5]">
                {stage.inputArtifact}
              </div>
            </div>

            <div className="rounded-xl bg-white/[0.04] p-3.5">
              <div className="flex items-center gap-1.5 text-xs text-zinc-400">
                <span>{copy.outputLabel}</span>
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
              <span>{copy.traceLabel}</span>
              <span className="tabular-nums">
                {stage.logs.length} {copy.eventsSuffix}
              </span>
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
              <span className="text-xs text-zinc-400">{copy.trustGateLabel}</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {TRUST_GATES.map((gate, gateIdx) => {
                  const gatePassed =
                    stage.shieldState === 'verified' ||
                    (stage.shieldState === 'deflecting' && gateIdx < 3) ||
                    (stage.shieldState === 'attacking' && gateIdx === 0);
                  const gateTitle = copy.gateNames[gate.code]
                    ? `${gate.code}: ${copy.gateNames[gate.code]}`
                    : `${gate.code}: ${gate.name} - ${gate.detail}`;
                  return (
                    <span
                      key={gate.code}
                      title={gateTitle}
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
              {stage.telemetry.map((metric, metricIdx) => (
                <div
                  key={metric.label}
                  className="rounded-xl bg-white/[0.04] px-3.5 py-2.5"
                >
                  <div className="text-xs text-zinc-400">
                    {stageLocale?.telemetryLabels[metricIdx] ?? metric.label}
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
        </div>
      </div>
    </div>
  );
}
