import { useEffect, useState } from 'react';
import console3dCampusImg from '../../assets/landing/console-3d-campus.png';
import consoleFleetGraphImg from '../../assets/landing/console-fleet-graph.png';
import logoUrl from '../../assets/Logo.png';
import { avatarSrcForRole } from '@/shared/assets/workerAvatars';
import { ScrambleText } from '../auth/ScrambleText';
import { HeroSection } from './HeroSection';
import { LandingOfficeStage } from './LandingOfficeStage';
import { PrismaticWaveBackground } from './PrismaticWaveBackground';

interface LandingPageProps {
  onSignIn: () => void;
  isAuthenticated?: boolean;
  onLaunchConsole?: () => void;
}

const NAV_LINKS: readonly { href: string; label: string }[] = [
  { href: '#office-stage', label: 'Live Studio' },
  { href: '#problem-solved', label: 'What We Solve' },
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

  const handlePrimaryCta = () => {
    if (isAuthenticated && onLaunchConsole) {
      onLaunchConsole();
      return;
    }
    onSignIn();
  };

  const redTeamAvatar = avatarSrcForRole('Red Team Operator');
  const blueTeamAvatar = avatarSrcForRole('Blue Team Engineer');
  const ctaLabel = isAuthenticated ? 'Open Studio' : 'Enter Studio';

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

      <header className="landing-glass-bar sticky top-0 z-40">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-3.5 sm:px-8">
          <a href="#top" className="flex shrink-0 items-center gap-2.5">
            <img src={logoUrl} alt="AntFlow" className="h-8 w-8 object-contain" />
            <span className="text-lg font-bold tracking-tight text-[#f4f4f5]">
              <ScrambleText text="AntFlow" />
            </span>
          </a>

          <nav
            aria-label="Landing sections"
            className="hidden items-center gap-7 text-sm font-medium text-[#e4e4e7] md:flex"
          >
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="transition-colors duration-150 [@media(hover:hover)_and_(pointer:fine)]:hover:text-white"
              >
                {link.label}
              </a>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-3">
            {!isAuthenticated && (
              <button
                type="button"
                onClick={onSignIn}
                className="hidden cursor-pointer rounded-full px-4 py-2 text-sm font-medium text-[#e4e4e7] transition-[background-color,color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] sm:inline-flex [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/[0.06] [@media(hover:hover)_and_(pointer:fine)]:hover:text-white"
              >
                Sign In
              </button>
            )}
            <button
              type="button"
              onClick={handlePrimaryCta}
              className="inline-flex cursor-pointer items-center rounded-full bg-[#f97316] px-4 py-2 text-sm font-semibold text-[#0a1020] transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[#fb923c]"
            >
              {ctaLabel} →
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="relative z-10">
        <HeroSection isAuthenticated={isAuthenticated} onPrimaryCta={handlePrimaryCta} />

        <section id="office-stage" className="relative scroll-mt-20 py-20 lg:py-24">
          <LandingOfficeStage
            focusedWorkerSlug={focusedWorkerSlug}
            onSelectWorkerSlug={setFocusedWorkerSlug}
            onLaunchConsole={handlePrimaryCta}
          />
        </section>

        <section id="problem-solved" className="relative scroll-mt-20 py-20 lg:py-24">
          <div className="mx-auto max-w-7xl px-5 sm:px-8">
            <h2
              data-reveal=""
              className="text-3xl font-bold tracking-[-0.03em] text-[#f4f4f5] sm:text-4xl"
              style={{ textWrap: 'balance' }}
            >
              Three Problems, Solved
            </h2>

            <div className="mt-10 grid items-center gap-6 lg:grid-cols-12">
              <div
                data-reveal=""
                className="landing-glass rounded-3xl p-6 sm:p-7 lg:col-span-5"
              >
                <h3
                  className="text-[22px] font-bold leading-snug tracking-[-0.02em] text-[#f4f4f5] sm:text-2xl"
                  style={{ textWrap: 'balance' }}
                >
                  Cut False-Positive Noise
                </h3>
                <p className="mt-3 text-[17px] leading-relaxed text-[#e4e4e7]">
                  Stop chasing thousands of scanner alerts. AI specialists reproduce real bugs in
                  isolated sandboxes before waking your team.
                </p>
              </div>

              <figure
                data-reveal=""
                className="landing-glass rounded-3xl p-3 lg:col-span-7"
              >
                <img
                  src={console3dCampusImg}
                  alt="AntFlow 3D response floor tracking active security workers"
                  width={1200}
                  height={750}
                  loading="lazy"
                  decoding="async"
                  className="h-auto w-full rounded-2xl bg-[#111114] object-cover"
                />
                <figcaption className="px-3 pb-2 pt-3 text-base font-medium text-[#f4f4f5]">
                  Live AI specialists verify real risks before alerting engineers.
                </figcaption>
              </figure>
            </div>

            <div className="mt-6 grid items-center gap-6 lg:grid-cols-12">
              <figure
                data-reveal=""
                className="landing-glass rounded-3xl p-3 lg:col-span-6"
              >
                <img
                  src={consoleFleetGraphImg}
                  alt="Connected application map highlighting exposed paths across services"
                  width={1200}
                  height={750}
                  loading="lazy"
                  decoding="async"
                  className="h-auto w-full rounded-2xl bg-[#111114] object-cover"
                />
                <figcaption className="px-3 pb-2 pt-3 text-base font-medium text-[#f4f4f5]">
                  Pinpoint exposed paths across your apps and queue safe patches.
                </figcaption>
              </figure>

              <div
                data-reveal=""
                className="landing-glass rounded-3xl p-6 sm:p-7 lg:col-span-6"
              >
                <h3
                  className="text-[21px] font-bold leading-snug tracking-[-0.02em] text-[#f4f4f5] sm:text-2xl"
                  style={{ textWrap: 'balance' }}
                >
                  Block Threats Instantly &amp; Ship Human-Approved Fixes
                </h3>
                <p className="mt-3 text-[17px] leading-relaxed text-[#e4e4e7]">
                  Live attacks are shielded right away while clean code fixes are tested and queued
                  for one-click human approval.
                </p>

                <div className="mt-6 flex flex-wrap items-center gap-4">
                  {redTeamAvatar && (
                    <div className="rounded-2xl bg-[#111114] p-2">
                      <img
                        src={redTeamAvatar}
                        alt="Red Team Operator verifying real bugs"
                        width={156}
                        height={140}
                        loading="lazy"
                        decoding="async"
                        className="h-[140px] w-[156px] rounded-xl object-contain"
                      />
                    </div>
                  )}
                  {blueTeamAvatar && (
                    <div className="rounded-2xl bg-[#111114] p-2">
                      <img
                        src={blueTeamAvatar}
                        alt="Blue Team Engineer preparing tested fixes"
                        width={156}
                        height={140}
                        loading="lazy"
                        decoding="async"
                        className="h-[140px] w-[156px] rounded-xl object-contain"
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="relative py-20 lg:py-24">
          <div className="mx-auto max-w-7xl px-5 pb-4 sm:px-8">
            <div
              data-reveal=""
              className="landing-glass flex flex-col gap-6 rounded-3xl p-8 sm:flex-row sm:items-center sm:justify-between sm:p-12"
            >
              <div>
                <h2
                  className="text-3xl font-bold tracking-[-0.03em] text-[#f4f4f5] sm:text-4xl"
                  style={{ textWrap: 'balance' }}
                >
                  Ready When You Are
                </h2>
                <p className="mt-3 max-w-xl text-[17px] leading-relaxed text-[#e4e4e7]">
                  Open the live studio to see real bugs proven, live attacks blocked, and clean
                  fixes ready for your approval.
                </p>
              </div>

              <button
                type="button"
                onClick={handlePrimaryCta}
                className="inline-flex shrink-0 cursor-pointer items-center rounded-full bg-[#f97316] px-7 py-3.5 text-[15px] font-semibold text-[#0a1020] transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[#fb923c]"
              >
                {ctaLabel} →
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="relative z-10 pb-12 pt-8">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <div
            data-reveal=""
            className="select-none text-[clamp(3.25rem,11vw,8.5rem)] font-bold leading-[0.92] tracking-[-0.04em] text-zinc-800"
          >
            AntFlow
          </div>

          <div
            data-reveal=""
            className="mt-8 flex flex-col items-start justify-between gap-4 text-base text-[#e4e4e7] sm:flex-row sm:items-center"
          >
            <p className="text-base text-[#e4e4e7]">
              AntFlow Digital Workforce Studio. Real bugs proven, live attacks blocked, fixes
              verified for human approval.
            </p>
            <button
              type="button"
              onClick={handlePrimaryCta}
              className="shrink-0 cursor-pointer text-base font-semibold text-[#fb923c] transition-[color,transform] duration-150 active:scale-[0.97] [@media(hover:hover)_and_(pointer:fine)]:hover:text-white"
            >
              {ctaLabel} →
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
