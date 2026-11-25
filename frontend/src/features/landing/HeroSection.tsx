import { ArrowRight } from 'lucide-react';
import { HologramAntMascot3D } from './HologramAntMascot3D';

interface HeroSectionProps {
  isAuthenticated?: boolean;
  onPrimaryCta: () => void;
}

export function HeroSection({
  isAuthenticated = false,
  onPrimaryCta,
}: HeroSectionProps) {
  return (
    <section className="mx-auto flex min-h-[84svh] max-w-6xl items-center px-6 py-16 sm:py-20">
      <div className="grid w-full items-center gap-12 lg:grid-cols-12 lg:gap-10">
        <div className="lg:col-span-7">
          <h1 className="text-[clamp(2.5rem,5.2vw,4.5rem)] font-semibold leading-[1.04] tracking-[-0.03em] text-[#f4f4f5] [text-wrap:balance]">
            <span className="landing-line-mask block">
              <span data-load="" className="block" style={{ transitionDelay: '60ms' }}>
                Prove exploits,
              </span>
            </span>
            <span className="landing-line-mask block">
              <span data-load="" className="block" style={{ transitionDelay: '150ms' }}>
                verify every fix
              </span>
            </span>
          </h1>

          <p
            data-load=""
            className="mt-6 max-w-xl text-[17px] leading-[1.6] text-[#d4d4d8] sm:text-lg [text-wrap:pretty]"
            style={{ transitionDelay: '220ms' }}
          >
            Eight digital security workers isolate exploits inside offline Docker
            sandboxes, contain live traffic on Shield Gateway 4330, and gate every
            patch behind seven checks before opening one draft pull request per finding.
          </p>

          <div
            data-load=""
            className="mt-9 flex flex-wrap items-center gap-3.5"
            style={{ transitionDelay: '290ms' }}
          >
            <button
              type="button"
              onClick={onPrimaryCta}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#f4f4f5] px-6 py-3 text-[15px] font-medium text-[#09090b] transition-[transform,background-color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white"
            >
              {isAuthenticated ? 'Open console' : 'Launch console'}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>

            <a
              href="#office-stage"
              className="inline-flex items-center rounded-full bg-zinc-800/90 px-5 py-3 text-[15px] font-medium text-[#f4f4f5] transition-[transform,background-color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-zinc-700"
            >
              Explore 3D office
            </a>
          </div>
        </div>

        <div
          data-load=""
          className="relative flex items-center justify-center lg:col-span-5 lg:justify-end"
          style={{ transitionDelay: '180ms' }}
        >
          <div className="landing-glass relative h-[340px] w-full max-w-[440px] overflow-hidden rounded-2xl sm:h-[400px] lg:h-[480px]">
            <HologramAntMascot3D />
          </div>
        </div>
      </div>
    </section>
  );
}
