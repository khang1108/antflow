import { useEffect, useState } from 'react';
import { HeroSection } from './HeroSection';
import { HolographicTeamGrid } from './HolographicTeamGrid';
import { LandingOfficeStage } from './LandingOfficeStage';
import { PrismaticWaveBackground } from './PrismaticWaveBackground';
import { ShieldTrustStage } from './ShieldTrustStage';
import { SignalGraphStage } from './SignalGraphStage';
import { LandingHeaderBar } from './scrollytelling/LandingHeaderBar';
import {
  LANDING_COPY,
  persistLandingLocale,
  readInitialLandingLocale,
} from './scrollytelling/landingI18n';
import type { LandingActId, LandingLocale } from './scrollytelling/scrollMath';
import { StickyStoryChapter } from './scrollytelling/StickyStoryChapter';
import {
  usePageScrollProgressAndAct,
  useStickyBeats,
} from './scrollytelling/useScrollScrollytelling';

export interface LandingPageProps {
  onSignIn: () => void;
  isAuthenticated?: boolean;
  onLaunchConsole?: () => void;
}

const LANDING_ACT_IDS: readonly LandingActId[] = [
  'top',
  'act-signals',
  'office-stage',
  'act-shield-trust',
  'act-workforce',
];

export function LandingPage({
  onSignIn,
  isAuthenticated = false,
  onLaunchConsole,
}: LandingPageProps) {
  const [locale, setLocale] = useState<LandingLocale>(readInitialLandingLocale);
  const [focusedWorkerSlug, setFocusedWorkerSlug] = useState<string | null>(null);
  const [focusRequestNonce, setFocusRequestNonce] = useState<number>(0);

  const { progressBarRef, activeAct, prefersReducedMotion } =
    usePageScrollProgressAndAct(LANDING_ACT_IDS);
  const act1Beats = useStickyBeats(3);
  const act3Beats = useStickyBeats(3);

  useEffect(() => {
    const loadEls = Array.from(document.querySelectorAll<HTMLElement>('[data-load]'));
    const revealEls = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal]'));

    let frameA = 0;

    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      frameA = window.requestAnimationFrame(() => {
        for (const el of loadEls) {
          el.classList.add('is-in');
        }
      });
    } else {
      for (const el of loadEls) {
        el.classList.add('is-in');
      }
    }

    if (typeof IntersectionObserver === 'undefined') {
      for (const el of revealEls) {
        el.classList.add('is-in');
      }
      return () => {
        if (frameA) window.cancelAnimationFrame(frameA);
      };
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-in');
            observer.unobserve(entry.target);
          }
        }
      },
      { rootMargin: '0px 0px -4% 0px', threshold: 0.01 },
    );

    for (const el of revealEls) {
      observer.observe(el);
    }

    return () => {
      if (frameA) window.cancelAnimationFrame(frameA);
      observer.disconnect();
    };
  }, []);

  const handleChangeLocale = (nextLocale: LandingLocale) => {
    setLocale(nextLocale);
    persistLandingLocale(nextLocale);
  };

  const handlePrimaryCta = () => {
    if (isAuthenticated && onLaunchConsole) {
      onLaunchConsole();
      return;
    }
    onSignIn();
  };

  const handleFocusWorkerInOffice = (slug: string) => {
    setFocusedWorkerSlug(slug);
    setFocusRequestNonce((prev) => prev + 1);
    if (typeof document !== 'undefined') {
      document.getElementById('office-stage')?.scrollIntoView({
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
        block: 'start',
      });
    }
  };

  const copy = LANDING_COPY[locale];
  const finaleCtaLabel = isAuthenticated ? copy.finale.cta.ctaOpen : copy.finale.cta.ctaEnter;
  const footerCtaLabel = isAuthenticated
    ? copy.finale.footer.ctaOpen
    : copy.finale.footer.ctaEnter;

  return (
    <div className="relative min-h-[100svh] overflow-x-clip bg-[#09090b] text-[#f4f4f5] selection:bg-zinc-700 selection:text-white">
      <PrismaticWaveBackground />

      <div
        aria-hidden="true"
        className="pointer-events-none fixed left-[-80px] top-[12%] h-[520px] w-[520px] rounded-full bg-white/[0.05] blur-[150px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed bottom-[-100px] right-[-100px] h-[460px] w-[460px] rounded-full bg-[#f97316]/[0.11] blur-[150px]"
      />

      <LandingHeaderBar
        locale={locale}
        onChangeLocale={handleChangeLocale}
        activeAct={activeAct}
        onSignIn={onSignIn}
        onPrimaryCta={handlePrimaryCta}
        isAuthenticated={isAuthenticated}
        progressBarRef={progressBarRef}
      />

      <main className="relative z-10">
        <div id="top" className="scroll-mt-20">
          <HeroSection
            isAuthenticated={isAuthenticated}
            onPrimaryCta={handlePrimaryCta}
            locale={locale}
          />
        </div>

        <StickyStoryChapter
          id="act-signals"
          copy={copy.act1Signals}
          activeStep={act1Beats.activeStep}
          onSelectStep={act1Beats.scrollToStep}
          containerRef={act1Beats.containerRef}
          setBeatRef={act1Beats.setBeatRef}
          stage={
            <SignalGraphStage
              activeStep={act1Beats.activeStep}
              onSelectStep={act1Beats.scrollToStep}
              locale={locale}
            />
          }
        />

        <section id="office-stage" className="relative w-full">
          <LandingOfficeStage
            locale={locale}
            focusedWorkerSlug={focusedWorkerSlug}
            focusRequestNonce={focusRequestNonce}
            onSelectWorkerSlug={setFocusedWorkerSlug}
            onLaunchConsole={handlePrimaryCta}
          />
        </section>

        <StickyStoryChapter
          id="act-shield-trust"
          copy={copy.act3Shield}
          activeStep={act3Beats.activeStep}
          onSelectStep={act3Beats.scrollToStep}
          containerRef={act3Beats.containerRef}
          setBeatRef={act3Beats.setBeatRef}
          stage={
            <ShieldTrustStage
              activeStep={act3Beats.activeStep}
              onSelectStep={act3Beats.scrollToStep}
              locale={locale}
            />
          }
        />

        <section id="act-workforce" className="relative scroll-mt-20 py-20 lg:py-28">
          <HolographicTeamGrid
            locale={locale}
            onFocusWorkerInOffice={handleFocusWorkerInOffice}
          />
        </section>

        <section className="relative py-20 lg:py-24">
          <div className="mx-auto max-w-7xl px-5 pb-4 sm:px-8">
            <div
              data-reveal=""
              className="landing-glass flex flex-col gap-6 rounded-3xl p-8 sm:flex-row sm:items-center sm:justify-between sm:p-12"
            >
              <div>
                <h2
                  className="text-4xl font-bold tracking-[-0.03em] text-[#f4f4f5]"
                  style={{ textWrap: 'balance' }}
                >
                  {copy.finale.cta.heading}
                </h2>
                <ul className="mt-4 flex flex-wrap gap-2">
                  {copy.finale.cta.keywords.map((keyword) => (
                    <li
                      key={keyword}
                      className="rounded-full border border-white/[0.08] bg-[#111114] px-3.5 py-1.5 font-mono text-xs font-medium text-[#e4e4e7]"
                    >
                      {keyword}
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                onClick={handlePrimaryCta}
                className="inline-flex shrink-0 cursor-pointer items-center rounded-full bg-[#f97316] px-7 py-3.5 text-[15px] font-semibold text-[#0a1020] transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[#fb923c]"
              >
                {finaleCtaLabel} →
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="relative z-10 pb-12 pt-8">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <div
            data-reveal=""
            className="select-none text-[clamp(3.25rem,11vw,8.5rem)] font-bold leading-[0.92] tracking-[-0.04em] text-zinc-400"
          >
            AntFlow
          </div>

          <div
            data-reveal=""
            className="mt-8 flex flex-col items-start justify-between gap-4 text-[17px] text-[#e4e4e7] sm:flex-row sm:items-center"
          >
            <p className="text-[17px] text-[#e4e4e7]">{copy.finale.footer.tagline}</p>
            <button
              type="button"
              onClick={handlePrimaryCta}
              className="shrink-0 cursor-pointer text-[17px] font-semibold text-[#fb923c] transition-[color,transform] duration-150 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 [@media(hover:hover)_and_(pointer:fine)]:hover:text-white"
            >
              {footerCtaLabel} →
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
