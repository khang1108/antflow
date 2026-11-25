import { ArrowRight, Box, ShieldAlert } from 'lucide-react';
import { TypingText } from '../auth/TypingText';
import { HologramAntMascot3D } from './HologramAntMascot3D';

interface HeroSectionProps {
  isAuthenticated?: boolean;
  onPrimaryCta: () => void;
}

const HUD_STAT_CHIPS: readonly { label: string; dotClass: string }[] = [
  { label: '3 Signal Sources', dotClass: 'bg-[#fb923c]' },
  { label: '8 Core AI Workers', dotClass: 'bg-[#22d3ee]' },
  { label: 'Shield :4330 (0% Leak)', dotClass: 'bg-[#ec4899]' },
  { label: '7-Gate Fail-Closed', dotClass: 'bg-[#34d399]' },
];

export function HeroSection({
  isAuthenticated = false,
  onPrimaryCta,
}: HeroSectionProps) {
  return (
    <section className="mx-auto max-w-6xl px-6 pb-16 pt-10 sm:pt-16">
      <div className="grid items-center gap-10 lg:grid-cols-12">
        <div className="lg:col-span-7">
          {/* Eyebrow Pill — 0ms fade */}
          <div className="landing-fade-up mb-5 inline-flex items-center gap-2.5 rounded-full border border-white/[0.1] bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-zinc-200 backdrop-blur-md">
            <span className="flex items-center gap-1" aria-hidden="true">
              <span className="h-1.5 w-1.5 rounded-full bg-[#fb923c] shadow-[0_0_8px_#fb923c] motion-safe:animate-pulse" />
              <span className="h-1.5 w-1.5 rounded-full bg-[#ec4899] shadow-[0_0_8px_#ec4899]" />
              <span className="h-1.5 w-1.5 rounded-full bg-[#22d3ee] shadow-[0_0_8px_#22d3ee]" />
            </span>
            <TypingText
              segments={[
                { text: 'Imagine The ' },
                {
                  text: 'Future',
                  className:
                    'bg-gradient-to-r from-[#fb923c] via-[#ec4899] to-[#22d3ee] bg-clip-text font-semibold text-transparent',
                },
                { text: ' Cyber Workforce' },
              ]}
            />
            <span className="sr-only">Imagine The Future Cyber Workforce</span>
          </div>

          {/* Lead H1 — 0ms translateY(12px) -> 0 */}
          <h1
            style={{ animationDelay: '0ms' }}
            className="landing-fade-up text-balance text-4xl font-bold tracking-tight text-white sm:text-5xl lg:text-6xl"
          >
            Prove Exploits.{' '}
            <span
              className="landing-prismatic-text bg-clip-text text-transparent"
              style={{
                backgroundImage:
                  'linear-gradient(110deg, #fb923c 0%, #ec4899 35%, #22d3ee 68%, #34d399 100%)',
              }}
            >
              Verify Patches.
            </span>
            <br />1 Draft PR per Finding.
          </h1>

          {/* Support subtitle — 85ms */}
          <p
            style={{ animationDelay: '85ms' }}
            className="landing-fade-up mt-5 max-w-xl text-sm leading-relaxed text-zinc-300/90 sm:text-base"
          >
            Autonomous fintech security workforce powered by a 3D Digital Workforce. Execute
            isolated <code className="font-mono text-xs text-cyan-300">--network=none</code> Docker
            PoCs, contain threats at <code className="font-mono text-xs text-pink-300">Shield Gateway :4330</code>,
            and gate every remediation with fail-closed 7-Gate Trust Reports.
          </p>

          {/* CTA Row — 155ms */}
          <div
            style={{ animationDelay: '155ms' }}
            className="landing-fade-up mt-8 flex flex-wrap items-center gap-3"
          >
            {/* Primary CTA with spinning conic-gradient border beam */}
            <button
              type="button"
              onClick={onPrimaryCta}
              className="group relative inline-flex cursor-pointer items-center justify-center overflow-hidden rounded-full p-[1.5px] transition-transform duration-[160ms] ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 [@media(hover:hover)_and_(pointer:fine)]:hover:-translate-y-0.5"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-[-120%] motion-safe:animate-[spin_4s_linear_infinite]"
                style={{
                  background:
                    'conic-gradient(from 0deg, #fb923c, #ec4899, #22d3ee, #34d399, #fb923c)',
                }}
              />
              <span className="relative z-10 inline-flex items-center gap-2 rounded-full bg-[#09090d]/95 px-5 py-2.5 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16)] transition-colors duration-[160ms] ease-[var(--ease-out)] group-hover:bg-[#12121a]">
                {isAuthenticated ? 'Open Console' : 'Launch Console'}
                <ArrowRight className="h-4 w-4 text-[#fb923c] transition-transform duration-[160ms] ease-[var(--ease-out)] [@media(hover:hover)_and_(pointer:fine)]:group-hover:translate-x-0.5" />
              </span>
            </button>

            {/* Secondary Anchor CTA — 3D Office Stage */}
            <a
              href="#office-stage"
              className="inline-flex items-center gap-2 rounded-full border border-cyan-400/25 bg-cyan-500/[0.06] px-4 py-2.5 text-sm font-medium text-cyan-200 transition-[transform,background-color,border-color] duration-[160ms] ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 hover:border-cyan-300/50 hover:bg-cyan-500/[0.12] [@media(hover:hover)_and_(pointer:fine)]:hover:-translate-y-0.5"
            >
              <Box className="h-4 w-4 text-[#22d3ee]" />
              Explore 3D Office Stage
            </a>

            {/* Tertiary Anchor CTA — Red <-> Blue Live Arena */}
            <a
              href="#battle-arena"
              className="inline-flex items-center gap-2 rounded-full border border-rose-400/25 bg-gradient-to-r from-rose-500/[0.08] to-emerald-500/[0.08] px-4 py-2.5 text-sm font-medium text-zinc-100 transition-[transform,background-color,border-color] duration-[160ms] ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 hover:border-emerald-300/45 hover:from-rose-500/[0.14] hover:to-emerald-500/[0.14] [@media(hover:hover)_and_(pointer:fine)]:hover:-translate-y-0.5"
            >
              <ShieldAlert className="h-4 w-4 text-[#34d399]" />
              Red ↔ Blue Live Arena
            </a>
          </div>

          {/* 4 Compact HUD Stat Chips — 215ms */}
          <div
            style={{ animationDelay: '215ms' }}
            className="landing-fade-up mt-7 flex flex-wrap items-center gap-2"
          >
            {HUD_STAT_CHIPS.map((chip) => (
              <div
                key={chip.label}
                className="inline-flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#111114]/80 px-3 py-1.5 font-mono text-xs text-zinc-300 backdrop-blur-sm"
              >
                <span className={`h-1.5 w-1.5 rounded-full ${chip.dotClass}`} aria-hidden="true" />
                <span>{chip.label}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Right Column: Hologram 3D Ant Mascot in glowing HUD frame */}
        <div
          style={{ animationDelay: '110ms' }}
          className="landing-fade-up relative flex items-center justify-center lg:col-span-5"
        >
          <div className="relative h-[320px] w-full max-w-[440px] overflow-hidden rounded-2xl border border-white/[0.1] bg-[#09090d]/70 shadow-[0_0_60px_rgba(34,211,238,0.12)] backdrop-blur-md sm:h-[360px] lg:h-[440px]">
            {/* Prismatic radial aura behind 3D canvas */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'radial-gradient(circle at 50% 44%, rgba(34,211,238,0.22) 0%, rgba(236,72,153,0.14) 38%, rgba(249,115,22,0.08) 62%, transparent 78%)',
              }}
            />
            {/* Subtle holographic scanline grid */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-20"
              style={{
                backgroundImage:
                  'linear-gradient(rgba(255,255,255,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.05) 1px, transparent 1px)',
                backgroundSize: '28px 28px',
              }}
            />
            <div
              className="relative z-10 h-full w-full"
              style={{
                maskImage:
                  'radial-gradient(circle at 50% 46%, black 50%, rgba(0,0,0,0.88) 64%, rgba(0,0,0,0.3) 78%, transparent 92%)',
                WebkitMaskImage:
                  'radial-gradient(circle at 50% 46%, black 50%, rgba(0,0,0,0.88) 64%, rgba(0,0,0,0.3) 78%, transparent 92%)',
              }}
            >
              <HologramAntMascot3D />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
