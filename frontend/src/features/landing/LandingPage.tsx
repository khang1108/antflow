import {
  ArrowRight,
  CheckCircle2,
  GitPullRequest,
  Lock,
  Terminal,
  Users,
} from 'lucide-react';
import logoUrl from '../../assets/Logo.png';
import { AntMascot3D } from '../auth/AntMascot3D';
import { TechMeshBackground } from '../auth/TechMeshBackground';
import { TypingText } from '../auth/TypingText';
import { InteractivePipelineDemo } from './InteractivePipelineDemo';
import {
  CORE_CAPABILITIES,
  RESPONSE_TEAM,
  TRUST_GATES,
} from './landingData';

interface LandingPageProps {
  onSignIn: () => void;
  isAuthenticated?: boolean;
  onLaunchConsole?: () => void;
}

export function LandingPage({
  onSignIn,
  isAuthenticated = false,
  onLaunchConsole,
}: LandingPageProps) {
  const handlePrimaryCta = () => {
    if (isAuthenticated && onLaunchConsole) {
      onLaunchConsole();
      return;
    }
    onSignIn();
  };

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-black text-white selection:bg-[#f97316]/25 selection:text-white">
      <TechMeshBackground />

      {/* Ambient glows matching LoginPage */}
      <div
        aria-hidden="true"
        className="landing-float-glow pointer-events-none fixed left-[-80px] top-[10%] h-[480px] w-[480px] rounded-full bg-white/[0.05] blur-[150px]"
      />
      <div
        aria-hidden="true"
        className="landing-float-glow pointer-events-none fixed bottom-[-120px] right-[-80px] h-[480px] w-[480px] rounded-full bg-[#f97316]/[0.14] blur-[150px]"
      />

      {/* Sticky Glass Navbar */}
      <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-black/75 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3.5">
          <a href="#top" className="flex items-center gap-2.5">
            <img src={logoUrl} alt="AntFlow" className="h-8 w-8 object-contain" />
            <span className="text-base font-bold tracking-tight text-white">AntFlow</span>
          </a>

          <nav className="hidden items-center gap-7 text-xs font-medium text-zinc-400 md:flex">
            <a href="#pipeline" className="transition-colors hover:text-white">
              Pipeline
            </a>
            <a href="#capabilities" className="transition-colors hover:text-white">
              Architecture
            </a>
            <a href="#trust-gate" className="transition-colors hover:text-white">
              Trust Gate
            </a>
            <a href="#team" className="transition-colors hover:text-white">
              Team
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            {!isAuthenticated && (
              <button
                type="button"
                onClick={onSignIn}
                className="rounded-md px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.06] hover:text-white"
              >
                Sign In
              </button>
            )}
            <button
              type="button"
              onClick={handlePrimaryCta}
              className="inline-flex items-center gap-1.5 rounded-md bg-white px-3.5 py-1.5 text-xs font-semibold text-black transition-all hover:-translate-y-0.5 hover:bg-zinc-100"
            >
              {isAuthenticated ? 'Open Console' : 'Launch Console'}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="relative z-10">
        {/* Hero Section */}
        <section className="mx-auto max-w-6xl px-6 pb-16 pt-12 sm:pt-16">
          <div className="grid items-center gap-10 lg:grid-cols-12">
            {/* Left: Concise Value Prop */}
            <div className="landing-fade-up lg:col-span-7">
              <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.04] px-3 py-1 text-xs font-medium text-zinc-300">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#fb923c]" />
                <TypingText
                  segments={[
                    { text: 'Imagine The ' },
                    { text: 'Future', className: 'text-[#fb923c]' },
                    { text: ' Workforce' },
                  ]}
                />
              </div>

              <h1 className="text-balance text-4xl font-bold tracking-tight text-white sm:text-5xl lg:text-6xl">
                Prove Exploits.{' '}
                <span className="text-[#fb923c]">Verify Patches.</span>
                <br />1 Draft PR per Finding.
              </h1>

              <p className="mt-4 max-w-xl text-sm leading-relaxed text-zinc-400 sm:text-base">
                Autonomous security workforce for fintech. Isolated Docker PoCs, per-finding
                worktrees, and 7-gate Trust Reports.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handlePrimaryCta}
                  className="inline-flex items-center gap-2 rounded-lg bg-white px-5 py-2.5 text-sm font-semibold text-black transition-all hover:-translate-y-0.5 hover:bg-zinc-100"
                >
                  {isAuthenticated ? 'Open Console' : 'Launch Console'}
                  <ArrowRight className="h-4 w-4" />
                </button>
                <a
                  href="#pipeline"
                  className="inline-flex items-center gap-2 rounded-lg border border-white/[0.1] bg-white/[0.03] px-5 py-2.5 text-sm font-medium text-zinc-200 transition-all hover:-translate-y-0.5 hover:border-[#fb923c]/40 hover:bg-white/[0.06]"
                >
                  <Terminal className="h-4 w-4 text-[#fb923c]" />
                  Live Pipeline
                </a>
              </div>

              {/* Compact metric pills */}
              <div className="mt-8 flex flex-wrap items-center gap-3 text-xs text-zinc-400">
                <span className="rounded-md border border-white/[0.08] bg-[#111114]/90 px-3 py-1.5 font-mono">
                  <strong className="text-white">8</strong> Core Workers
                </span>
                <span className="rounded-md border border-white/[0.08] bg-[#111114]/90 px-3 py-1.5 font-mono">
                  <strong className="text-[#fb923c]">7</strong> Trust Gates
                </span>
                <span className="rounded-md border border-white/[0.08] bg-[#111114]/90 px-3 py-1.5 font-mono">
                  <strong className="text-emerald-400">--network=none</strong> Sandbox
                </span>
              </div>
            </div>

            {/* Right: 3D Ant Mascot Stage */}
            <div
              style={{ animationDelay: '120ms' }}
              className="landing-fade-up relative hidden h-[340px] items-center justify-center rounded-2xl border border-white/[0.08] bg-[#0b0b0e]/80 backdrop-blur-sm lg:col-span-5 lg:flex"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-2xl bg-[radial-gradient(circle_at_center,rgba(249,115,22,0.12),transparent_65%)]"
              />
              <AntMascot3D />
            </div>
          </div>

          {/* Interactive Pipeline Workbench */}
          <div id="pipeline" className="mt-14 scroll-mt-20">
            <InteractivePipelineDemo />
          </div>
        </section>

        {/* Architecture Grid */}
        <section id="capabilities" className="mx-auto max-w-6xl scroll-mt-20 px-6 py-16">
          <div className="mb-8">
            <p className="font-mono text-sm uppercase tracking-wider text-[#fb923c]">
              Architecture
            </p>
            <h2 className="mt-1.5 text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Zero-trust execution
            </h2>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {CORE_CAPABILITIES.map((item) => (
              <div
                key={item.title}
                className="group flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#111114]/90 p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#fb923c]/40"
              >
                <div>
                  <span className="font-mono text-xs uppercase tracking-wider text-zinc-500">
                    {item.eyebrow}
                  </span>
                  <h3 className="mt-1.5 text-lg font-semibold text-white">{item.title}</h3>
                </div>
                <div className="mt-4 border-t border-white/[0.06] pt-3 font-mono text-xs text-[#fb923c]">
                  {item.meta}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 7-Gate Trust Gate Strip */}
        <section
          id="trust-gate"
          className="scroll-mt-20 border-y border-white/[0.06] bg-[#0b0b0e]/90 py-14"
        >
          <div className="mx-auto max-w-6xl px-6">
            <div className="mb-7 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
              <div>
                <p className="font-mono text-sm uppercase tracking-wider text-[#fb923c]">
                  Fail-Closed
                </p>
                <h2 className="mt-1 text-3xl font-bold tracking-tight text-white sm:text-4xl">
                  7-Gate Trust Gate
                </h2>
              </div>
              <div className="inline-flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#111114] px-3 py-1.5 font-mono text-sm text-zinc-300">
                <Lock className="h-4 w-4 text-[#fb923c]" />
                Held-out set hidden
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {TRUST_GATES.map((gate) => (
                <div
                  key={gate.code}
                  className="rounded-lg border border-white/[0.08] bg-[#111114] p-4 transition-colors hover:border-white/20"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-sm font-semibold text-[#fb923c]">
                      {gate.code}
                    </span>
                    <CheckCircle2 className="h-4 w-4 text-emerald-400/80" />
                  </div>
                  <h3 className="mt-1.5 text-base font-semibold text-white">{gate.name}</h3>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 8-Worker Response Team */}
        <section id="team" className="mx-auto max-w-6xl scroll-mt-20 px-6 py-14">
          <div className="mb-7 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
            <div>
              <p className="font-mono text-sm uppercase tracking-wider text-[#fb923c]">
                Workforce
              </p>
              <h2 className="mt-1 text-3xl font-bold tracking-tight text-white sm:text-4xl">
                8 Core Workers
              </h2>
            </div>
            <div className="inline-flex items-center gap-2 font-mono text-sm text-zinc-400">
              <Users className="h-4 w-4 text-zinc-500" />
              Default-deny IAM
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {RESPONSE_TEAM.map((worker) => (
              <div
                key={worker.name}
                className="rounded-xl border border-white/[0.08] bg-[#111114]/90 p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-white/20"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-base font-semibold text-white">{worker.name}</span>
                  <span
                    className={`rounded px-2 py-0.5 font-mono text-xs ${
                      worker.tier === 'strong'
                        ? 'border border-[#f97316]/30 bg-[#f97316]/10 text-[#fb923c]'
                        : 'border border-white/[0.08] bg-zinc-900 text-zinc-400'
                    }`}
                  >
                    {worker.tier}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="border-t border-white/[0.06] bg-[#0b0b0e]/90 py-14">
          <div className="mx-auto flex max-w-3xl flex-col items-center px-6 text-center">
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-[#111114] px-3 py-1 font-mono text-[11px] text-zinc-300">
              <GitPullRequest className="h-3.5 w-3.5 text-[#fb923c]" />
              1 Finding = 1 Worktree = 1 Draft PR
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Ship verified security fixes faster.
            </h2>
            <div className="mt-6">
              <button
                type="button"
                onClick={handlePrimaryCta}
                className="inline-flex items-center gap-2 rounded-lg bg-white px-5 py-2.5 text-sm font-semibold text-black transition-all hover:-translate-y-0.5 hover:bg-zinc-100"
              >
                {isAuthenticated ? 'Open Console' : 'Launch Console'}
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-white/[0.06] bg-black py-7">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-6 text-xs text-zinc-500 sm:flex-row">
          <div className="flex items-center gap-2">
            <img src={logoUrl} alt="AntFlow" className="h-5 w-5 object-contain" />
            <span>AntFlow — Digital Workforce Studio</span>
          </div>
          <div className="flex items-center gap-5">
            <a href="#pipeline" className="hover:text-zinc-300">
              Pipeline
            </a>
            <a href="#capabilities" className="hover:text-zinc-300">
              Architecture
            </a>
            <a href="#trust-gate" className="hover:text-zinc-300">
              Trust Gate
            </a>
            <button type="button" onClick={handlePrimaryCta} className="hover:text-zinc-300">
              Console
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
