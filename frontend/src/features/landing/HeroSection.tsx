import { useEffect, useRef } from 'react';
import { ArrowDown } from 'lucide-react';
import { TypingText, type TypingSegment } from '../auth/TypingText';
import { HologramAntMascot3D } from './HologramAntMascot3D';

export interface HeroSectionProps {
  isAuthenticated?: boolean;
  onPrimaryCta: () => void;
  locale?: 'en' | 'vi';
}

interface HeroLocaleContent {
  lineOne: string;
  lineTwo: string;
  typingSrText: string;
  typingSegments: TypingSegment[];
  keywords: readonly [string, string, string];
  ctaEnter: string;
  ctaOpen: string;
  secondaryCue: string;
  pillRealBugs: string;
  pillClickAnt: string;
}

const HERO_COPY: Record<'en' | 'vi', HeroLocaleContent> = {
  en: {
    lineOne: 'Stop Breaches.',
    lineTwo: 'Ship Verified Fixes.',
    typingSrText: 'Imagine The Future Workforce',
    typingSegments: [
      { text: 'Imagine The ' },
      { text: 'Future', className: 'text-[#fb923c]' },
      { text: ' Workforce' },
    ],
    keywords: ['0-Token AST Graph', 'Offline Docker PoC', 'Shield :4330 + G1-G7'],
    ctaEnter: 'Enter Studio',
    ctaOpen: 'Open Studio',
    secondaryCue: 'Trace a Live Incident',
    pillRealBugs: 'Real Bugs Only',
    pillClickAnt: 'Click Ant to Interact',
  },
  vi: {
    lineOne: 'Chặn Đứng Lỗ Hổng.',
    lineTwo: 'Giao Bản Vá Đã Kiểm Chứng.',
    typingSrText: 'Kiến Tạo Đội Ngũ Số Tương Lai',
    typingSegments: [
      { text: 'Kiến Tạo ' },
      { text: 'Đội Ngũ Số', className: 'text-[#fb923c]' },
      { text: ' Tương Lai' },
    ],
    keywords: ['AST 0 Token', 'Docker PoC Cô Lập', 'Shield :4330 + G1-G7'],
    ctaEnter: 'Vào Studio',
    ctaOpen: 'Mở Studio',
    secondaryCue: 'Theo Dấu Sự Cố Thực Tế',
    pillRealBugs: 'Chỉ Báo Lỗ Hổng Thật',
    pillClickAnt: 'Nhấp Vào Ant Để Tương Tác',
  },
};

export function HeroSection({
  isAuthenticated = false,
  onPrimaryCta,
  locale = 'en',
}: HeroSectionProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const textParallaxRef = useRef<HTMLDivElement>(null);
  const mascotParallaxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const motionQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    const resetParallax = () => {
      if (textParallaxRef.current) {
        textParallaxRef.current.style.transform = '';
        textParallaxRef.current.style.opacity = '';
      }
      if (mascotParallaxRef.current) {
        mascotParallaxRef.current.style.transform = '';
        mascotParallaxRef.current.style.opacity = '';
      }
    };

    let rafId = 0;

    const applyParallax = () => {
      rafId = 0;
      if (motionQuery?.matches) {
        resetParallax();
        return;
      }

      const section = sectionRef.current;
      if (!section) return;

      const rect = section.getBoundingClientRect();
      const range = Math.max(1, rect.height * 0.85);
      const raw = -rect.top / range;
      const progress = Math.min(1, Math.max(0, raw));

      if (textParallaxRef.current) {
        if (progress <= 0.001) {
          textParallaxRef.current.style.transform = '';
          textParallaxRef.current.style.opacity = '';
        } else {
          const offsetY = (-progress * 26).toFixed(2);
          const opacity = (1 - progress * 0.4).toFixed(3);
          textParallaxRef.current.style.transform = `translate3d(0, ${offsetY}px, 0)`;
          textParallaxRef.current.style.opacity = opacity;
        }
      }

      if (mascotParallaxRef.current) {
        if (progress <= 0.001) {
          mascotParallaxRef.current.style.transform = '';
          mascotParallaxRef.current.style.opacity = '';
        } else {
          const offsetY = (progress * 20).toFixed(2);
          const opacity = (1 - progress * 0.34).toFixed(3);
          mascotParallaxRef.current.style.transform = `translate3d(0, ${offsetY}px, 0)`;
          mascotParallaxRef.current.style.opacity = opacity;
        }
      }
    };

    const scheduleParallax = () => {
      if (rafId !== 0) return;
      if (typeof window.requestAnimationFrame === 'function') {
        rafId = window.requestAnimationFrame(applyParallax);
      } else {
        applyParallax();
      }
    };

    applyParallax();
    window.addEventListener('scroll', scheduleParallax, { passive: true });
    window.addEventListener('resize', scheduleParallax, { passive: true });

    const handleMotionChange = () => {
      if (motionQuery?.matches) {
        resetParallax();
      } else {
        scheduleParallax();
      }
    };
    motionQuery?.addEventListener('change', handleMotionChange);

    return () => {
      if (rafId !== 0 && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener('scroll', scheduleParallax);
      window.removeEventListener('resize', scheduleParallax);
      motionQuery?.removeEventListener('change', handleMotionChange);
    };
  }, []);

  const copy = HERO_COPY[locale];
  const primaryLabel = isAuthenticated ? copy.ctaOpen : copy.ctaEnter;

  return (
    <section
      ref={sectionRef}
      className="mx-auto flex min-h-[88svh] max-w-7xl items-center px-5 py-12 sm:px-8 sm:py-16"
    >
      <div className="grid w-full items-center gap-10 lg:grid-cols-12 lg:gap-8">
        <div ref={textParallaxRef} className="lg:col-span-7">
          <h1 className="text-[clamp(1.95rem,4.6vw,4.35rem)] font-bold leading-[1.03] tracking-[-0.04em] text-[#f4f4f5] sm:text-[3rem] lg:text-[clamp(2.6rem,4.55vw,4.3rem)]">
            <span className="landing-line-mask block">
              <span data-load="" className="block" style={{ transitionDelay: '60ms' }}>
                {copy.lineOne}
              </span>
            </span>
            <span className="landing-line-mask block">
              <span data-load="" className="block" style={{ transitionDelay: '150ms' }}>
                <span className="text-[#fb923c]">{copy.lineTwo}</span>
              </span>
            </span>
          </h1>

          <p
            data-load=""
            className="mt-5 text-[17px] font-medium text-[#f4f4f5]"
            style={{ transitionDelay: '220ms' }}
          >
            <span className="sr-only">{copy.typingSrText}</span>
            <TypingText key={locale} segments={copy.typingSegments} />
          </p>

          <ul
            data-load=""
            className="mt-5 flex flex-wrap items-center gap-2"
            style={{ transitionDelay: '260ms' }}
          >
            {copy.keywords.map((keyword) => (
              <li
                key={keyword}
                className="rounded-full border border-white/[0.08] bg-[#111114] px-3.5 py-1.5 font-mono text-xs font-medium text-[#e4e4e7]"
              >
                {keyword}
              </li>
            ))}
          </ul>

          <div
            data-load=""
            className="mt-8 flex flex-wrap items-center gap-3.5"
            style={{ transitionDelay: '310ms' }}
          >
            <button
              type="button"
              onClick={onPrimaryCta}
              className="inline-flex cursor-pointer items-center rounded-full bg-[#f97316] px-7 py-3.5 text-[15px] font-semibold text-[#0a1020] transition-[transform,background-color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[#fb923c]"
            >
              {primaryLabel} →
            </button>

            <a
              href="#act-signals"
              className="inline-flex items-center gap-2 rounded-full bg-[#17171b] px-6 py-3.5 text-[15px] font-medium text-[#f4f4f5] transition-[transform,background-color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[#27272a]"
            >
              <span>{copy.secondaryCue}</span>
              <ArrowDown className="h-4 w-4 text-[#fb923c]" aria-hidden="true" />
            </a>
          </div>
        </div>

        <div ref={mascotParallaxRef} className="lg:col-span-5">
          <div
            data-load=""
            className="relative h-[380px] w-full sm:h-[460px] lg:h-[560px]"
            style={{ transitionDelay: '180ms' }}
          >
            <HologramAntMascot3D />

            <div
              data-ui=""
              className="landing-glass landing-float-slow pointer-events-none absolute left-0 top-4 flex items-center gap-2.5 rounded-full px-4 py-2 text-[15px] font-medium text-[#f4f4f5] sm:left-2 sm:top-6"
            >
              <span className="h-2 w-2 rounded-full bg-[#34d399]" aria-hidden="true" />
              <span>{copy.pillRealBugs}</span>
            </div>

            <div
              data-ui=""
              className="landing-glass landing-float-slow pointer-events-none absolute bottom-6 right-0 flex items-center gap-2.5 rounded-full px-4 py-2 text-[15px] font-medium text-[#f4f4f5] sm:bottom-8 sm:right-2"
              style={{ animationDelay: '1.6s' }}
            >
              <span className="h-2 w-2 rounded-full bg-[#fb923c]" aria-hidden="true" />
              <span>{copy.pillClickAnt}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
