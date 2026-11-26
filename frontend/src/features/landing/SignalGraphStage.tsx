import consoleFleetGraphImg from '../../assets/landing/console-fleet-graph.png';
import console3dCampusImg from '../../assets/landing/console-3d-campus.png';

export interface SignalGraphStageProps {
  activeStep: number;
  onSelectStep?: (step: number) => void;
  locale: 'en' | 'vi';
}

interface StepCopy {
  stepBadge: string;
  statNumber: string;
  statAccent: string;
  statTail?: string;
  heading: string;
  caption: string;
  frameTitle: string;
  frameStatus: string;
  imageAlt: string;
}

const STEP_COPY: Record<'en' | 'vi', readonly StepCopy[]> = {
  en: [
    {
      stepBadge: '01 · NOISE CUT',
      statNumber: '1,000',
      statAccent: '→ 1',
      heading: 'Prove It. Ignore Noise.',
      caption: 'Discard unguarded scanner noise automatically. Keep only the reachable, verified exploit.',
      frameTitle: 'finledger-pay · triage',
      frameStatus: '1 confirmed',
      imageAlt: 'Signal triage cutting 1,000 raw alerts down to 1 verified exploit',
    },
    {
      stepBadge: '02 · PATH MAP',
      statNumber: '0',
      statAccent: 'Tokens',
      heading: 'Map Every Service Path.',
      caption: 'Trace real attack paths across microservices and discard guarded routes automatically.',
      frameTitle: 'fleet-graph · ast + routes',
      frameStatus: '0 LLM tokens',
      imageAlt: 'AntFlow Fleet Knowledge Graph mapping cross-service attack paths',
    },
    {
      stepBadge: '03 · OFFLINE PROOF',
      statNumber: '100%',
      statAccent: 'Proven',
      heading: 'Zero Live Network.',
      caption: 'Verify real exploit payloads inside an isolated --network=none replica before writing any patch.',
      frameTitle: 'sandbox · --network=none',
      frameStatus: 'RED → GREEN',
      imageAlt: 'AntFlow isolated runtime sandbox and verification studio',
    },
  ],
  vi: [
    {
      stepBadge: '01 · LỌC NHIỄU',
      statNumber: '1,000',
      statAccent: '→ 1',
      heading: 'Chỉ Giữ Lỗi Thật.',
      caption: 'Loại bỏ nhiễu quét tự động. Chỉ giữ lại lỗ hổng có đường chạm thật và đã chứng minh.',
      frameTitle: 'finledger-pay · sàng lọc',
      frameStatus: '1 đã xác minh',
      imageAlt: 'Luồng sàng lọc 1,000 cảnh báo thô xuống còn 1 lỗ hổng thật',
    },
    {
      stepBadge: '02 · BẢN ĐỒ ĐƯỜNG ĐI',
      statNumber: '0',
      statAccent: 'Tokens',
      heading: 'Dựng Bản Đồ Mọi Luồng.',
      caption: 'Truy vết đường tấn công xuyên microservice và tự động loại bỏ nhánh đã được bảo vệ.',
      frameTitle: 'fleet-graph · ast + routes',
      frameStatus: '0 token LLM',
      imageAlt: 'Bản đồ tri thức Fleet Knowledge Graph truy vết đường tấn công đa dịch vụ',
    },
    {
      stepBadge: '03 · CHỨNG MINH OFFLINE',
      statNumber: '100%',
      statAccent: 'Proven',
      heading: 'Cô Lập Mạng Hoàn Toàn.',
      caption: 'Chạy payload khai thác thật trong bản sao --network=none trước khi đề xuất bản vá.',
      frameTitle: 'sandbox · --network=none',
      frameStatus: 'RED → GREEN',
      imageAlt: 'Môi trường sandbox cô lập và studio kiểm chứng của AntFlow',
    },
  ],
};

interface StreamLaneItem {
  id: string;
  label: Record<'en' | 'vi', string>;
  count: string;
  barWidthClass: string;
  toneClass: string;
  tag: Record<'en' | 'vi', string>;
  tagClass: string;
}

const STREAM_LANES: readonly StreamLaneItem[] = [
  {
    id: 'raw-scanner',
    label: { en: 'Raw Scanner Findings', vi: 'Cảnh Báo Quét Thô' },
    count: '1,000',
    barWidthClass: 'w-full',
    toneClass: 'bg-zinc-600/45',
    tag: { en: 'Noisy', vi: 'Nhiễu' },
    tagClass: 'border-white/10 bg-white/[0.04] text-zinc-400',
  },
  {
    id: 'guarded-filter',
    label: { en: 'Guarded & Unreachable Routes', vi: 'Nhánh Đã Chặn / Không Chạm Tới' },
    count: '−999',
    barWidthClass: 'w-[18%]',
    toneClass: 'bg-orange-400/50',
    tag: { en: 'Discarded', vi: 'Đã Loại' },
    tagClass: 'border-orange-500/25 bg-orange-500/10 text-orange-300',
  },
  {
    id: 'verified-proof',
    label: { en: 'Verified Exploit Proof #148', vi: 'Bằng Chứng Khai Thác #148' },
    count: '1',
    barWidthClass: 'w-[8%]',
    toneClass: 'bg-emerald-400',
    tag: { en: 'Confirmed PoC', vi: 'PoC Xác Thực' },
    tagClass: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  },
];

function resolveStackState(index: number, activeIndex: number): 'before' | 'active' | 'after' {
  if (index === activeIndex) return 'active';
  return index < activeIndex ? 'before' : 'after';
}

export function SignalGraphStage({ activeStep, locale }: SignalGraphStageProps) {
  const steps = STEP_COPY[locale];
  const safeStep = Math.max(0, Math.min(steps.length - 1, activeStep));

  return (
    <div className="w-full">
      <div className="keynote-stack">
        {steps.map((step, index) => {
          const state = resolveStackState(index, safeStep);
          const isActive = state === 'active';

          return (
            <div
              key={`${locale}-${step.stepBadge}`}
              data-state={state}
              aria-hidden={!isActive}
              className="keynote-stack-item grid w-full items-center gap-6 lg:grid-cols-[280px_minmax(0,1fr)] lg:gap-8 xl:grid-cols-[320px_minmax(0,1fr)] xl:gap-12"
            >
              {/* Left Column: Compact Editorial Stat + Headline */}
              <div className="text-center lg:text-left">
                <div className="inline-flex items-center gap-2 rounded-full border border-white/[0.1] bg-white/[0.03] px-3 py-1 font-mono text-[11px] font-medium tracking-[0.14em] text-[#a1a1aa]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#fb923c]" />
                  <span>{step.stepBadge}</span>
                </div>

                <div className="mt-5 font-mono text-[clamp(2.25rem,4.2vw,3.85rem)] font-bold leading-none tracking-[-0.04em] text-[#f4f4f5] tabular-nums">
                  {step.statNumber}{' '}
                  <span className="text-[#fb923c]">{step.statAccent}</span>
                </div>

                <h2 className="mt-3.5 text-[clamp(1.6rem,2.4vw,2.35rem)] font-bold tracking-[-0.03em] leading-[1.08] text-[#f4f4f5]">
                  {step.heading}
                </h2>

                <p className="mx-auto mt-3.5 max-w-md text-[14px] leading-relaxed text-[#a1a1aa] sm:text-[15px] lg:mx-0">
                  {step.caption}
                </p>
              </div>

              {/* Right Column: Maximized 16:10 Cinema Visual Showcase */}
              <div className="min-w-0">
                <div className="landing-glass mx-auto w-[min(100%,calc(71svh*1.6))] overflow-hidden rounded-[22px] p-2 shadow-[0_32px_90px_rgba(0,0,0,0.68)] sm:p-2.5">
                  <div className="mb-2 flex items-center justify-between px-2">
                    <div className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-white/20" />
                      <span className="h-2 w-2 rounded-full bg-white/15" />
                      <span className="h-2 w-2 rounded-full bg-white/10" />
                      <span className="ml-2 font-mono text-[11px] text-[#71717a]">
                        {step.frameTitle}
                      </span>
                    </div>
                    <span className="rounded-full border border-white/[0.1] bg-white/[0.04] px-2.5 py-0.5 font-mono text-[11px] text-[#d4d4d8]">
                      {step.frameStatus}
                    </span>
                  </div>

                  <div className="relative aspect-[16/10] w-full overflow-hidden rounded-[14px] border border-white/[0.08] bg-[#0c0c0f]">
                    {index === 0 ? (
                      <div
                        role="img"
                        aria-label={step.imageAlt}
                        className="flex h-full w-full flex-col justify-between p-5 sm:p-8 lg:p-10"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
                          <div className="font-mono text-xs uppercase tracking-[0.14em] text-[#a1a1aa]">
                            {locale === 'en' ? 'Deterministic Triage Pipeline' : 'Chuỗi Sàng Lọc Tất Định'}
                          </div>
                          <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-3 py-1 font-mono text-xs text-emerald-300">
                            99.9% Noise Eliminated
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-2.5 py-3 sm:gap-4 sm:py-4">
                          <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2.5 sm:px-4 sm:py-3">
                            <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717a] sm:text-[11px]">
                              {locale === 'en' ? 'Raw Intake' : 'Đầu Vào Thô'}
                            </div>
                            <div className="mt-1 font-mono text-lg font-bold text-[#f4f4f5] tabular-nums sm:text-2xl">
                              1,000
                            </div>
                          </div>
                          <div className="rounded-xl border border-orange-500/20 bg-orange-500/[0.06] px-3 py-2.5 sm:px-4 sm:py-3">
                            <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-orange-300/80 sm:text-[11px]">
                              {locale === 'en' ? 'Guarded Cuts' : 'Đã Loại Bỏ'}
                            </div>
                            <div className="mt-1 font-mono text-lg font-bold text-[#fb923c] tabular-nums sm:text-2xl">
                              −999
                            </div>
                          </div>
                          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.08] px-3 py-2.5 sm:px-4 sm:py-3">
                            <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-emerald-300/80 sm:text-[11px]">
                              {locale === 'en' ? 'Proven Exploit' : 'Lỗi Xác Minh'}
                            </div>
                            <div className="mt-1 font-mono text-lg font-bold text-[#34d399] tabular-nums sm:text-2xl">
                              1
                            </div>
                          </div>
                        </div>

                        <div className="my-auto flex flex-col gap-3.5 sm:gap-4">
                          {STREAM_LANES.map((lane) => (
                            <div
                              key={lane.id}
                              className="rounded-xl border border-white/[0.07] bg-white/[0.025] px-4 py-3.5 sm:px-5 sm:py-4"
                            >
                              <div className="flex items-center justify-between gap-2 text-sm sm:text-base">
                                <span className="truncate font-medium text-[#e4e4e7]">
                                  {lane.label[locale]}
                                </span>
                                <div className="flex shrink-0 items-center gap-2.5">
                                  <span
                                    className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] ${lane.tagClass}`}
                                  >
                                    {lane.tag[locale]}
                                  </span>
                                  <span className="font-mono text-base font-bold text-[#f4f4f5] tabular-nums sm:text-lg">
                                    {lane.count}
                                  </span>
                                </div>
                              </div>
                              <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-white/[0.06] sm:h-3">
                                <div
                                  className={`h-full rounded-full ${lane.barWidthClass} ${lane.toneClass} transition-[width] duration-500 ease-[var(--ease-expo)]`}
                                />
                              </div>
                            </div>
                          ))}
                        </div>

                        <div className="flex items-center justify-between border-t border-white/[0.07] pt-4 font-mono text-xs text-[#71717a]">
                          <span>POST /api/v1/ledger/transfer</span>
                          <span className="text-emerald-300">
                            {locale === 'en' ? '1 Proven Worktree Patch' : '1 Bản Vá Worktree Đã Kiểm Chứng'}
                          </span>
                        </div>
                      </div>
                    ) : index === 1 ? (
                      <img
                        src={consoleFleetGraphImg}
                        alt={step.imageAlt}
                        className="h-full w-full object-cover object-top"
                      />
                    ) : (
                      <>
                        <img
                          src={console3dCampusImg}
                          alt={step.imageAlt}
                          className="h-full w-full object-cover object-center"
                        />
                        <div className="pointer-events-none absolute bottom-3 right-3 rounded-full border border-emerald-500/35 bg-[#09090b]/85 px-3 py-1 font-mono text-[11px] text-emerald-300 backdrop-blur-md">
                          --network=none · Sandbox Pass
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
