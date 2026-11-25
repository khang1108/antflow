import { TypingText, type TypingSegment } from '../auth/TypingText';
import { HologramAntMascot3D } from './HologramAntMascot3D';

interface HeroSectionProps {
  isAuthenticated?: boolean;
  onPrimaryCta: () => void;
}

const KINETIC_SEGMENTS: TypingSegment[] = [
  { text: 'Imagine The ' },
  { text: 'Future', className: 'text-[#fb923c]' },
  { text: ' Workforce · Live in 3D.' },
];

export function HeroSection({
  isAuthenticated = false,
  onPrimaryCta,
}: HeroSectionProps) {
  return (
    <section className="mx-auto flex min-h-[88svh] max-w-7xl items-center px-5 py-12 sm:px-8 sm:py-16">
      <div className="grid w-full items-center gap-10 lg:grid-cols-12 lg:gap-8">
        <div className="lg:col-span-6">
          <h1 className="text-[clamp(2.9rem,5.8vw,5.2rem)] font-bold leading-[1.02] tracking-[-0.04em] text-[#f4f4f5] [text-wrap:balance]">
            <span className="landing-line-mask block">
              <span data-load="" className="block" style={{ transitionDelay: '60ms' }}>
                Future Security
              </span>
            </span>
            <span className="landing-line-mask block">
              <span data-load="" className="block" style={{ transitionDelay: '150ms' }}>
                <span className="text-[#fb923c]">Workforce.</span>
              </span>
            </span>
          </h1>

          <p
            data-load=""
            className="mt-5 text-lg font-medium text-[#e4e4e7] sm:text-xl"
            style={{ transitionDelay: '220ms' }}
          >
            <span className="sr-only">Imagine The Future Workforce · Live in 3D.</span>
            <TypingText segments={KINETIC_SEGMENTS} />
          </p>

          <div
            data-load=""
            className="mt-8 flex flex-wrap items-center gap-3.5"
            style={{ transitionDelay: '290ms' }}
          >
            <button
              type="button"
              onClick={onPrimaryCta}
              className="inline-flex cursor-pointer items-center rounded-full bg-[#f97316] px-7 py-3.5 text-[15px] font-semibold text-[#0a1020] transition-[transform,background-color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[#fb923c]"
            >
              {isAuthenticated ? 'Open Studio' : 'Enter Studio'} →
            </button>

            <a
              href="#office-stage"
              className="inline-flex items-center rounded-full bg-[#17171b] px-6 py-3.5 text-[15px] font-medium text-[#f4f4f5] transition-[transform,background-color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[#27272a]"
            >
              Explore 3D Floor
            </a>
          </div>
        </div>

        <div
          data-load=""
          className="relative h-[380px] w-full sm:h-[460px] lg:col-span-6 lg:h-[560px]"
          style={{ transitionDelay: '180ms' }}
        >
          <HologramAntMascot3D />

          <div
            data-ui=""
            className="landing-glass landing-float-slow pointer-events-none absolute left-2 top-8 flex items-center gap-2.5 rounded-full px-4 py-2 text-[13px] font-medium text-[#f4f4f5] sm:left-4 sm:top-12"
          >
            <span className="h-2 w-2 rounded-full bg-[#34d399]" aria-hidden="true" />
            <span>8 Live Agents</span>
          </div>

          <div
            data-ui=""
            className="landing-glass landing-float-slow pointer-events-none absolute bottom-8 right-2 flex items-center gap-2.5 rounded-full px-4 py-2 text-[13px] font-medium text-[#f4f4f5] sm:bottom-12 sm:right-4"
            style={{ animationDelay: '1.6s' }}
          >
            <span className="h-2 w-2 rounded-full bg-[#fb923c]" aria-hidden="true" />
            <span>Click Ant to Interact</span>
          </div>
        </div>
      </div>
    </section>
  );
}
