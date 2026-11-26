import type { ReactNode, RefObject } from 'react';
import { cn } from '@/shared/lib/cn';
import type { LandingChapterCopy } from './landingI18n';
import type { LandingActId } from './scrollMath';

export interface StickyStoryChapterProps {
  id: LandingActId;
  copy: LandingChapterCopy;
  activeStep: number;
  onSelectStep: (step: number) => void;
  containerRef: RefObject<HTMLDivElement | null>;
  setBeatRef: (index: number) => (el: HTMLElement | null) => void;
  stage: ReactNode;
}

export function StickyStoryChapter({
  id,
  copy,
  activeStep,
  onSelectStep,
  containerRef,
  setBeatRef,
  stage,
}: StickyStoryChapterProps) {
  return (
    <section id={id} className="relative scroll-mt-20 py-20 lg:py-28">
      <div ref={containerRef} className="mx-auto max-w-7xl px-5 sm:px-8">
        <div data-reveal="" className="max-w-3xl">
          <p className="font-mono text-[12px] font-semibold uppercase tracking-[0.16em] text-[#fb923c]">
            {copy.eyebrow}
          </p>
          <h2
            className="mt-3 text-3xl font-bold tracking-[-0.03em] text-[#f4f4f5] sm:text-4xl lg:text-[2.65rem]"
            style={{ textWrap: 'balance' }}
          >
            {copy.heading}
          </h2>
          <ul className="mt-4 flex flex-wrap gap-2">
            {copy.keywords.map((keyword) => (
              <li
                key={keyword}
                className="rounded-full border border-white/[0.08] bg-[#111114] px-3 py-1 font-mono text-xs font-medium text-[#e4e4e7]"
              >
                {keyword}
              </li>
            ))}
          </ul>
        </div>

        <div
          role="tablist"
          aria-label={copy.heading}
          className="mt-6 flex flex-wrap gap-2 lg:hidden"
        >
          {copy.beats.map((beat, index) => {
            const isActive = activeStep === index;
            return (
              <button
                key={beat.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelectStep(index)}
                className={cn(
                  'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-[background-color,border-color,color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100',
                  isActive
                    ? 'border-[#fb923c]/60 bg-[#17171b] text-[#f4f4f5]'
                    : 'border-white/[0.08] bg-[#111114] text-[#a1a1aa]',
                )}
              >
                <span className="font-mono text-[11px] text-[#fb923c]">{beat.indexLabel}</span>
                <span>{beat.code}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-6 grid grid-cols-1 gap-8 lg:mt-12 lg:grid-cols-12 lg:items-start lg:gap-10">
          <div className="order-1 lg:order-2 lg:col-span-7 lg:sticky lg:top-24 lg:h-[calc(100svh-7.5rem)]">
            {stage}
          </div>

          <div className="order-2 space-y-5 lg:order-1 lg:col-span-5 lg:space-y-8">
            {copy.beats.map((beat, index) => {
              const isActive = activeStep === index;
              return (
                <div
                  key={beat.id}
                  ref={setBeatRef(index)}
                  className="lg:flex lg:min-h-[46svh] lg:items-center"
                >
                  <button
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => onSelectStep(index)}
                    className={cn(
                      'landing-glass group w-full cursor-pointer rounded-3xl border p-5 text-left transition-[opacity,transform,border-color] duration-300 ease-[var(--ease-out)] motion-reduce:transition-none sm:p-6',
                      isActive
                        ? 'scale-100 border-[#fb923c]/50 opacity-100'
                        : 'border-white/[0.06] opacity-90 lg:scale-[0.985] lg:opacity-40 [@media(hover:hover)_and_(pointer:fine)]:hover:lg:opacity-75',
                    )}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="inline-flex items-center gap-2 font-mono text-[12px] font-semibold uppercase tracking-[0.12em] text-[#fb923c]">
                        <span>
                          {copy.stepPrefix} {beat.indexLabel}
                        </span>
                        <span className="text-zinc-600">/</span>
                        <span className="text-zinc-300">{beat.code}</span>
                      </span>

                      <span className="rounded-full border border-white/[0.08] bg-[#17171b] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#e4e4e7]">
                        {beat.metricValue}
                      </span>
                    </div>

                    <h3
                      className="mt-3 text-2xl font-bold leading-snug tracking-[-0.02em] text-[#f4f4f5]"
                      style={{ textWrap: 'balance' }}
                    >
                      {beat.title}
                    </h3>

                    <div className="mt-4 flex flex-wrap gap-2">
                      {beat.keywords.map((keyword) => (
                        <span
                          key={keyword}
                          className="rounded-lg border border-white/[0.08] bg-[#111114] px-2.5 py-1 font-mono text-xs text-[#e4e4e7]"
                        >
                          {keyword}
                        </span>
                      ))}
                    </div>

                    <div className="mt-4 flex justify-end font-mono text-[12px]">
                      <span className="rounded-md bg-[#111114] px-2.5 py-1 text-[#fb923c]">
                        {beat.artifactLabel}
                      </span>
                    </div>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
