import console3dCampusImg from '../../assets/landing/console-3d-campus.png';
import consoleFleetGraphImg from '../../assets/landing/console-fleet-graph.png';

export interface SignalGraphStageProps {
  activeStep: number;
  onSelectStep?: (step: number) => void;
  locale?: 'en' | 'vi';
}

interface StageStepCopy {
  heading: string;
  caption: string;
  imageAlt?: string;
}

interface SignalStageLocaleCopy {
  step0: StageStepCopy;
  step1: StageStepCopy;
  step2: StageStepCopy;
}

const STAGE_COPY: Record<'en' | 'vi', SignalStageLocaleCopy> = {
  en: {
    step0: {
      heading: 'Cut False-Positive Noise.',
      caption: 'Every advisory, code audit, and traffic spike is tested before waking an engineer.',
    },
    step1: {
      heading: 'Map Every Service Path.',
      caption: 'Trace real attack paths across microservices and discard guarded routes automatically.',
      imageAlt: 'AntFlow service dependency graph tracing real attack paths across microservices',
    },
    step2: {
      heading: 'Only Real Exploits Advance.',
      caption: 'Reproduced inside an offline container before a single line of code is edited.',
      imageAlt: 'AntFlow isolated verification floor running proof checks before editing code',
    },
  },
  vi: {
    step0: {
      heading: 'Loại Bỏ Biển Cảnh Báo Giả.',
      caption: 'Mọi cảnh báo, kiểm toán mã và đột biến lưu lượng đều được sàng lọc trước khi gọi kỹ sư.',
    },
    step1: {
      heading: 'Vẽ Bản Đồ Liên Dịch Vụ.',
      caption: 'Lần theo đường đi thực tế qua các dịch vụ và tự động loại bỏ nhánh đã được bảo vệ.',
      imageAlt: 'Đồ thị liên kết dịch vụ AntFlow lần theo đường đi thực tế qua các microservice',
    },
    step2: {
      heading: 'Chỉ Giữ Lại Lỗ Hổng Thật.',
      caption: 'Tái hiện thành công trong môi trường cô lập trước khi chạm vào bất kỳ dòng mã nào.',
      imageAlt: 'Sàn xác minh cô lập AntFlow kiểm chứng lỗ hổng trước khi chỉnh sửa mã nguồn',
    },
  },
};

export function SignalGraphStage({ activeStep, locale = 'en' }: SignalGraphStageProps) {
  const safeStep: 0 | 1 | 2 = activeStep >= 2 ? 2 : activeStep <= 0 ? 0 : 1;
  const copy = STAGE_COPY[locale];

  return (
    <div key={safeStep} className="keynote-stage-swap mx-auto max-w-4xl text-center">
      {safeStep === 0 && (
        <div>
          <div className="text-[clamp(3.25rem,8vw,6rem)] font-bold leading-none tracking-[-0.04em] tabular-nums text-[#f4f4f5]">
            1,000 → <span className="text-[#fb923c]">1</span>
          </div>
          <h2
            className="mt-5 text-3xl font-bold tracking-[-0.03em] text-[#f4f4f5] sm:text-5xl"
            style={{ textWrap: 'balance' }}
          >
            {copy.step0.heading}
          </h2>
          <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-[#a1a1aa] sm:text-lg">
            {copy.step0.caption}
          </p>
        </div>
      )}

      {safeStep === 1 && (
        <div>
          <div className="text-[clamp(3.25rem,8vw,6rem)] font-bold leading-none tracking-[-0.04em] tabular-nums text-[#f4f4f5]">
            <span className="text-[#fb923c]">0</span> Tokens
          </div>
          <h2
            className="mt-5 text-3xl font-bold tracking-[-0.03em] text-[#f4f4f5] sm:text-5xl"
            style={{ textWrap: 'balance' }}
          >
            {copy.step1.heading}
          </h2>
          <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-[#a1a1aa] sm:text-lg">
            {copy.step1.caption}
          </p>
          <img
            src={consoleFleetGraphImg}
            alt={copy.step1.imageAlt ?? copy.step1.heading}
            width={1440}
            height={1325}
            loading="lazy"
            decoding="async"
            className="mx-auto mt-7 max-h-[260px] w-auto rounded-2xl border border-white/10 object-cover shadow-2xl"
          />
        </div>
      )}

      {safeStep === 2 && (
        <div>
          <div className="text-[clamp(3.25rem,8vw,6rem)] font-bold leading-none tracking-[-0.04em] tabular-nums text-[#f4f4f5]">
            <span className="text-[#34d399]">100%</span> Proven
          </div>
          <h2
            className="mt-5 text-3xl font-bold tracking-[-0.03em] text-[#f4f4f5] sm:text-5xl"
            style={{ textWrap: 'balance' }}
          >
            {copy.step2.heading}
          </h2>
          <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-[#a1a1aa] sm:text-lg">
            {copy.step2.caption}
          </p>
          <img
            src={console3dCampusImg}
            alt={copy.step2.imageAlt ?? copy.step2.heading}
            width={1440}
            height={900}
            loading="lazy"
            decoding="async"
            className="mx-auto mt-7 max-h-[260px] w-auto rounded-2xl border border-white/10 object-cover shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}
