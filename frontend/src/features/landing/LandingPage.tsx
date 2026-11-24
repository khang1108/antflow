import { ArrowRight, Terminal } from 'lucide-react';
import logoUrl from '../../assets/Logo.png';
import { AntMascot3D } from '../auth/AntMascot3D';
import { TechMeshBackground } from '../auth/TechMeshBackground';
import { TypingText } from '../auth/TypingText';
import { InteractivePipelineDemo } from './InteractivePipelineDemo';
import { TRUST_GATES } from './landingData';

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

      {/* Minimal Sticky Navbar */}
      <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-black/75 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3.5">
          <a href="#top" className="flex items-center gap-2.5">
            <img src={logoUrl} alt="AntFlow" className="h-8 w-8 object-contain" />
            <span className="text-base font-bold tracking-tight text-white">AntFlow</span>
          </a>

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
        {/* Hero + 3D Ant Mascot */}
        <section className="mx-auto max-w-6xl px-6 pb-14 pt-12 sm:pt-16">
          <div className="grid items-center gap-10 lg:grid-cols-12">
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
            </div>

            {/* 3D Ant Mascot with LoginPage radial spotlight & mask */}
            <div
              style={{ animationDelay: '120ms' }}
              className="landing-fade-up relative hidden items-center justify-center lg:col-span-5 lg:flex"
            >
              <div className="relative flex h-[340px] w-[340px] shrink-0 items-center justify-center xl:h-[420px] xl:w-[420px]">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-full"
                  style={{
                    background:
                      'radial-gradient(circle, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.08) 36%, rgba(249,115,22,0.06) 58%, transparent 74%)',
                  }}
                />
                <div
                  className="relative z-10 h-full w-full"
                  style={{
                    maskImage:
                      'radial-gradient(circle at 50% 42%, black 44%, rgba(0,0,0,0.85) 56%, rgba(0,0,0,0.22) 68%, transparent 78%)',
                    WebkitMaskImage:
                      'radial-gradient(circle at 50% 42%, black 44%, rgba(0,0,0,0.85) 56%, rgba(0,0,0,0.22) 68%, transparent 78%)',
                  }}
                >
                  <AntMascot3D />
                </div>
              </div>
            </div>
          </div>

          {/* Interactive Pipeline Workbench */}
          <div id="pipeline" className="mt-12 scroll-mt-20">
            <InteractivePipelineDemo />
          </div>
        </section>

        {/* Single 3-Column Highlights Strip */}
        <section className="mx-auto max-w-6xl px-6 pb-20">
          <div className="grid gap-4 lg:grid-cols-3">
            {/* 01: Digital Workforce */}
            <div className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#111114]/90 p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#fb923c]/40">
              <div>
                <span className="font-mono text-xs uppercase tracking-wider text-[#fb923c]">
                  01 · Digital Workforce
                </span>
                <h2 className="mt-1.5 text-lg font-semibold text-white">8 Core Workers</h2>
                <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                  Watchdog, Triage, Reachability, Red, Blue, Gatekeeper, Approval, Publisher.
                </p>
              </div>
              <div className="mt-4 border-t border-white/[0.06] pt-3 font-mono text-xs text-zinc-300">
                Default-deny IAM
              </div>
            </div>

            {/* 02: Fail-Closed Oracle */}
            <div className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#111114]/90 p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#fb923c]/40">
              <div>
                <span className="font-mono text-xs uppercase tracking-wider text-[#fb923c]">
                  02 · Fail-Closed Oracle
                </span>
                <h2 className="mt-1.5 text-lg font-semibold text-white">7-Gate Trust Gate</h2>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {TRUST_GATES.map((gate) => (
                    <span
                      key={gate.code}
                      title={gate.name}
                      className="rounded border border-white/[0.08] bg-black/60 px-2 py-0.5 font-mono text-xs text-zinc-200"
                    >
                      {gate.code}
                    </span>
                  ))}
                </div>
              </div>
              <div className="mt-4 border-t border-white/[0.06] pt-3 font-mono text-xs text-zinc-300">
                Held-out variants hidden
              </div>
            </div>

            {/* 03: Zero-Trust Runtime */}
            <div className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#111114]/90 p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#fb923c]/40">
              <div>
                <span className="font-mono text-xs uppercase tracking-wider text-[#fb923c]">
                  03 · Zero-Trust Runtime
                </span>
                <h2 className="mt-1.5 text-lg font-semibold text-white">
                  1 Finding = 1 Draft PR
                </h2>
                <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                  Security Graphify AST · --network=none Docker · SHA256 approval.
                </p>
              </div>
              <div className="mt-4 border-t border-white/[0.06] pt-3 font-mono text-xs text-zinc-300">
                TT-77 / TT-50 ready
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Minimal Footer */}
      <footer className="relative z-10 border-t border-white/[0.06] bg-black py-7">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 text-xs text-zinc-500">
          <div className="flex items-center gap-2">
            <img src={logoUrl} alt="AntFlow" className="h-5 w-5 object-contain" />
            <span>AntFlow — Digital Workforce Studio</span>
          </div>
          <button
            type="button"
            onClick={handlePrimaryCta}
            className="font-medium text-zinc-300 transition-colors hover:text-white"
          >
            {isAuthenticated ? 'Open Console' : 'Launch Console'} →
          </button>
        </div>
      </footer>
    </div>
  );
}
