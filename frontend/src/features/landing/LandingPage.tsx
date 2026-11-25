import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import logoUrl from '../../assets/Logo.png';
import { FleetAttackSimulator } from './FleetAttackSimulator';
import { HeroSection } from './HeroSection';
import { HolographicTeamGrid } from './HolographicTeamGrid';
import { InteractivePipelineDemo } from './InteractivePipelineDemo';
import { LandingOfficeStage } from './LandingOfficeStage';
import { PrismaticWaveBackground } from './PrismaticWaveBackground';

interface LandingPageProps {
  onSignIn: () => void;
  isAuthenticated?: boolean;
  onLaunchConsole?: () => void;
}

const NAV_LINKS: readonly { href: string; label: string }[] = [
  { href: '#office-stage', label: 'Floor' },
  { href: '#battle-arena', label: 'Pipeline' },
  { href: '#workforce', label: 'Workforce' },
];

export function LandingPage({
  onSignIn,
  isAuthenticated = false,
  onLaunchConsole,
}: LandingPageProps) {
  const [focusedWorkerSlug, setFocusedWorkerSlug] = useState<string | null>(null);

  useEffect(() => {
    const loadEls = Array.from(document.querySelectorAll<HTMLElement>('[data-load]'));
    const revealEls = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal]'));

    let frameA = 0;
    let frameB = 0;

    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      frameA = window.requestAnimationFrame(() => {
        frameB = window.requestAnimationFrame(() => {
          for (const el of loadEls) {
            el.classList.add('is-in');
          }
        });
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
        if (frameB) window.cancelAnimationFrame(frameB);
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
      if (frameB) window.cancelAnimationFrame(frameB);
      observer.disconnect();
    };
  }, []);

  const handlePrimaryCta = () => {
    if (isAuthenticated && onLaunchConsole) {
      onLaunchConsole();
      return;
    }
    onSignIn();
  };

  const handleFocusWorkerInOffice = (slug: string) => {
    setFocusedWorkerSlug(slug);
    const stageEl = document.getElementById('office-stage');
    if (stageEl) {
      const reducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      stageEl.scrollIntoView({
        behavior: reducedMotion ? 'auto' : 'smooth',
        block: 'center',
      });
    }
  };

  const ctaLabel = isAuthenticated ? 'Open Console' : 'Launch Console';

  return (
    <div className="relative min-h-[100svh] overflow-x-clip bg-[#09090b] text-[#f4f4f5] selection:bg-zinc-700 selection:text-white">
      <PrismaticWaveBackground />

      <header className="landing-glass-bar sticky top-0 z-40">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3.5 sm:px-6">
          <a href="#top" className="flex shrink-0 items-center gap-2.5">
            <img src={logoUrl} alt="AntFlow" className="h-7 w-7 object-contain" />
            <span className="text-base font-semibold tracking-tight text-[#f4f4f5]">
              AntFlow
            </span>
          </a>

          <nav aria-label="Landing sections" className="hidden items-center gap-1 md:flex">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="rounded-full px-4 py-1.5 text-sm font-medium text-zinc-300 transition-colors duration-150 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/[0.06] [@media(hover:hover)_and_(pointer:fine)]:hover:text-[#f4f4f5]"
              >
                {link.label}
              </a>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-2.5">
            {!isAuthenticated && (
              <button
                type="button"
                onClick={onSignIn}
                className="hidden rounded-full px-4 py-1.5 text-sm font-medium text-zinc-300 transition-[background-color,color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] sm:inline-flex [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/[0.06] [@media(hover:hover)_and_(pointer:fine)]:hover:text-[#f4f4f5]"
              >
                Sign In
              </button>
            )}
            <button
              type="button"
              onClick={handlePrimaryCta}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#f4f4f5] px-3.5 py-1.5 text-sm font-semibold text-[#09090b] transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] sm:px-4 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white"
            >
              <span>{ctaLabel}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="relative z-10">
        <HeroSection isAuthenticated={isAuthenticated} onPrimaryCta={handlePrimaryCta} />

        <div className="bg-[#0e0e11] pt-24 lg:pt-32">
          <LandingOfficeStage
            focusedWorkerSlug={focusedWorkerSlug}
            onSelectWorkerSlug={setFocusedWorkerSlug}
            onLaunchConsole={handlePrimaryCta}
          />
        </div>

        <section
          id="battle-arena"
          className="scroll-mt-20 bg-[#09090b] py-24 lg:py-32"
        >
          <div className="mx-auto max-w-6xl px-6">
            <InteractivePipelineDemo />
          </div>
        </section>

        <section
          id="workforce"
          className="scroll-mt-20 bg-[#0e0e11] py-24 lg:py-32"
        >
          <div className="mx-auto max-w-6xl px-6">
            <HolographicTeamGrid onFocusWorkerInOffice={handleFocusWorkerInOffice} />
          </div>
        </section>

        <section
          id="fleet-sim"
          className="scroll-mt-20 bg-[#09090b] py-24 lg:py-32"
        >
          <div className="mx-auto max-w-6xl px-6">
            <FleetAttackSimulator />
          </div>
        </section>

        <section className="bg-[#0e0e11] py-24 lg:py-32">
          <div className="mx-auto max-w-6xl px-6">
            <div
              data-reveal=""
              className="landing-glass rounded-3xl p-8 sm:p-12 lg:p-14"
            >
              <div className="flex flex-col items-start justify-between gap-8 lg:flex-row lg:items-center">
                <div className="max-w-2xl" data-reveal="">
                  <h2
                    className="text-3xl font-semibold tracking-tight text-[#f4f4f5] sm:text-4xl"
                    style={{ textWrap: 'balance' }}
                  >
                    Verify patches before they merge
                  </h2>
                  <p className="mt-4 text-base leading-relaxed text-zinc-300 sm:text-[17px]">
                    Register a product target with antflow.target.json, trace cross-service
                    paths through zero-token Security Graphify, and gate every verified fix
                    behind seven checks and human SHA256 approval.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3" data-reveal="">
                  {!isAuthenticated && (
                    <button
                      type="button"
                      onClick={onSignIn}
                      className="rounded-full bg-zinc-800/80 px-5 py-3 text-[15px] font-medium text-[#f4f4f5] transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-zinc-700"
                    >
                      Sign In
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handlePrimaryCta}
                    className="inline-flex items-center gap-2 rounded-full bg-[#f4f4f5] px-6 py-3 text-[15px] font-semibold text-[#09090b] transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white"
                  >
                    <span>{ctaLabel}</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="relative z-10 bg-[#09090b] py-16 lg:py-24">
        <div className="mx-auto max-w-6xl px-6">
          <div
            data-reveal=""
            className="select-none text-[clamp(3.25rem,11vw,8.5rem)] font-semibold leading-[0.92] tracking-[-0.04em] text-zinc-800"
          >
            AntFlow
          </div>

          <div
            data-reveal=""
            className="mt-10 flex flex-col items-start justify-between gap-4 text-sm text-zinc-400 sm:flex-row sm:items-center"
          >
            <p className="text-sm text-zinc-400">
              AntFlow Digital Workforce Studio. TT-77 and TT-50 verified remediation, one draft
              pull request per confirmed finding.
            </p>
            <button
              type="button"
              onClick={handlePrimaryCta}
              className="shrink-0 text-sm font-medium text-zinc-200 transition-[color,transform] duration-150 active:scale-[0.97] [@media(hover:hover)_and_(pointer:fine)]:hover:text-white"
            >
              {ctaLabel}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
