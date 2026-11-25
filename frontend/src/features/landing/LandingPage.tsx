import { useState } from 'react';
import { ArrowRight, ShieldCheck, Sparkles, Swords } from 'lucide-react';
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
  { href: '#office-stage', label: '3D Office' },
  { href: '#battle-arena', label: 'Live Battle' },
  { href: '#workforce', label: '8 AI Workers' },
  { href: '#fleet-sim', label: 'Attack Sim' },
];

export function LandingPage({
  onSignIn,
  isAuthenticated = false,
  onLaunchConsole,
}: LandingPageProps) {
  const [focusedWorkerSlug, setFocusedWorkerSlug] = useState<string | null>(null);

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
    <div className="relative min-h-screen overflow-x-hidden bg-[#050508] text-white selection:bg-[#ec4899]/30 selection:text-white">
      <PrismaticWaveBackground />

      {/* Multi-color ambient aurora blurs */}
      <div
        aria-hidden="true"
        className="landing-float-glow pointer-events-none fixed -left-24 top-[8%] z-0 h-[460px] w-[460px] rounded-full bg-[#f97316]/[0.14] blur-[150px]"
      />
      <div
        aria-hidden="true"
        className="landing-float-glow pointer-events-none fixed right-[-100px] top-[18%] z-0 h-[440px] w-[440px] rounded-full bg-[#ec4899]/[0.13] blur-[150px]"
        style={{ animationDelay: '-2.5s' }}
      />
      <div
        aria-hidden="true"
        className="landing-float-glow pointer-events-none fixed bottom-[-120px] left-[16%] z-0 h-[440px] w-[440px] rounded-full bg-[#22d3ee]/[0.12] blur-[150px]"
        style={{ animationDelay: '-5s' }}
      />
      <div
        aria-hidden="true"
        className="landing-float-glow pointer-events-none fixed bottom-[-100px] right-[10%] z-0 h-[420px] w-[420px] rounded-full bg-[#34d399]/[0.11] blur-[150px]"
        style={{ animationDelay: '-7s' }}
      />

      {/* Sticky Cyber-Glass Navbar */}
      <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#06070c]/75 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3.5">
          <a href="#top" className="flex shrink-0 items-center gap-2.5">
            <img src={logoUrl} alt="AntFlow" className="h-8 w-8 object-contain" />
            <span className="text-base font-bold tracking-tight text-white">AntFlow</span>
          </a>

          <nav aria-label="Landing sections" className="hidden items-center gap-1 md:flex">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="rounded-full px-3.5 py-1.5 text-xs font-medium text-zinc-300 transition-colors duration-150 hover:bg-white/[0.06] hover:text-white"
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
                className="rounded-full px-3.5 py-1.5 text-xs font-medium text-zinc-300 transition-[background-color,color,transform] duration-150 active:scale-[0.97] hover:bg-white/[0.07] hover:text-white"
              >
                Sign In
              </button>
            )}
            <button
              type="button"
              onClick={handlePrimaryCta}
              className="landing-conic-beam inline-flex items-center justify-center rounded-full p-[1.5px] shadow-[0_0_24px_rgba(34,211,238,0.25)] transition-transform duration-150 ease-[var(--ease-out)] active:scale-[0.97] [@media(hover:hover)_and_(pointer:fine)]:hover:-translate-y-0.5"
            >
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#09090f]/95 px-4 py-1.5 text-xs font-semibold text-white">
                {ctaLabel}
                <ArrowRight className="h-3.5 w-3.5 text-[#22d3ee]" />
              </span>
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="relative z-10">
        {/* Hero + Prismatic Hologram 3D Ant Mascot */}
        <HeroSection isAuthenticated={isAuthenticated} onPrimaryCta={handlePrimaryCta} />

        {/* Live 3D Virtual Office Tour */}
        <LandingOfficeStage
          focusedWorkerSlug={focusedWorkerSlug}
          onSelectWorkerSlug={setFocusedWorkerSlug}
          onLaunchConsole={handlePrimaryCta}
        />

        {/* Red <-> Blue <-> Shield Live Battle Arena */}
        <section id="battle-arena" className="mx-auto max-w-6xl scroll-mt-20 px-6 pb-20">
          <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-white/[0.1] bg-white/[0.04] px-3 py-1 font-mono text-xs text-rose-300">
                <Swords className="h-3.5 w-3.5 text-[#fb923c]" />
                LIVE EXPLOIT · WORKTREE PATCH · SHIELD CONTAINMENT
              </div>
              <h2 className="mt-3 text-2xl font-bold tracking-tight text-white sm:text-3xl">
                Red ↔ Blue ↔ Shield Live Battle Arena
              </h2>
              <p className="mt-2 max-w-2xl text-sm text-zinc-400">
                Watch every signal traverse <span className="font-mono text-zinc-200">AST Graphify</span>,
                isolate inside <span className="font-mono text-cyan-300">--network=none</span> Docker,
                lock traffic on <span className="font-mono text-teal-300">Shield :4330</span>, and pass
                all 7 fail-closed gates before opening a single Draft PR.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2 rounded-xl border border-white/[0.08] bg-[#111116]/85 px-3.5 py-2 font-mono text-xs text-zinc-300">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              SHA256 action-bound approval
            </div>
          </div>

          <InteractivePipelineDemo />
        </section>

        {/* 8 Holographic 3D-Tilt Core Digital Workers */}
        <section id="workforce" className="mx-auto max-w-6xl scroll-mt-20 px-6 pb-20">
          <HolographicTeamGrid onFocusWorkerInOffice={handleFocusWorkerInOffice} />
        </section>

        {/* Multi-Repo Fleet Attack Simulator & Architecture Pillars */}
        <section id="fleet-sim" className="mx-auto max-w-6xl scroll-mt-20 px-6 pb-20">
          <FleetAttackSimulator />
        </section>

        {/* Closing Prismatic CTA Banner */}
        <section className="mx-auto max-w-6xl px-6 pb-20">
          <div className="relative overflow-hidden rounded-3xl border border-white/[0.1] bg-[#0b0d14]/90 p-8 shadow-2xl shadow-black/80 backdrop-blur-xl sm:p-12">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -left-20 -top-24 h-72 w-72 rounded-full bg-[#fb923c]/[0.16] blur-[110px]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-24 right-0 h-72 w-72 rounded-full bg-[#22d3ee]/[0.16] blur-[110px]"
            />

            <div className="relative z-10 flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-center">
              <div className="max-w-2xl">
                <div className="inline-flex items-center gap-2 rounded-full border border-white/[0.1] bg-white/[0.04] px-3 py-1 font-mono text-xs text-zinc-200">
                  <Sparkles className="h-3.5 w-3.5 text-[#fb923c]" />
                  TT-77 / TT-50 READY · ZERO-TRUST REMEDIATION
                </div>
                <h2 className="mt-4 text-balance text-2xl font-bold tracking-tight text-white sm:text-4xl">
                  Deploy Your{' '}
                  <span className="landing-prismatic-text">Autonomous Security Workforce</span>{' '}
                  Today.
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-zinc-300 sm:text-base">
                  Onboard a registered target with <code className="font-mono text-xs text-cyan-300">antflow.target.json</code>,
                  run 0-token Security Graphify across your fleet, and turn proven exploits into
                  human-approved Draft PRs.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {!isAuthenticated && (
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="rounded-full border border-white/[0.12] bg-white/[0.04] px-5 py-2.5 text-sm font-medium text-zinc-200 transition-[background-color,border-color,transform] duration-150 active:scale-[0.97] hover:border-white/[0.25] hover:bg-white/[0.08]"
                  >
                    Sign In
                  </button>
                )}
                <button
                  type="button"
                  onClick={handlePrimaryCta}
                  className="landing-conic-beam inline-flex items-center justify-center rounded-full p-[1.5px] shadow-[0_0_32px_rgba(236,72,153,0.28)] transition-transform duration-150 ease-[var(--ease-out)] active:scale-[0.97] [@media(hover:hover)_and_(pointer:fine)]:hover:-translate-y-0.5"
                >
                  <span className="inline-flex items-center gap-2 rounded-full bg-[#09090f]/95 px-6 py-2.5 text-sm font-semibold text-white">
                    {ctaLabel}
                    <ArrowRight className="h-4 w-4 text-[#fb923c]" />
                  </span>
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-white/[0.08] bg-[#050508]/95 py-8 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-6 text-xs text-zinc-500 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2.5">
            <img src={logoUrl} alt="AntFlow" className="h-5 w-5 object-contain" />
            <span className="text-zinc-300">AntFlow — Digital Workforce Studio</span>
            <span className="hidden text-zinc-600 sm:inline">·</span>
            <span className="hidden font-mono text-[11px] text-zinc-500 sm:inline">
              Shield :4330 · Trust G1–G7 · 1 Finding = 1 Draft PR
            </span>
          </div>
          <button
            type="button"
            onClick={handlePrimaryCta}
            className="font-medium text-zinc-300 transition-colors hover:text-white active:scale-[0.97]"
          >
            {ctaLabel} →
          </button>
        </div>
      </footer>
    </div>
  );
}
