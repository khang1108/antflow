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
  containerClassName?: string;
}

export function StickyStoryChapter({
  id,
  copy,
  activeStep,
  onSelectStep,
  containerRef,
  setBeatRef,
  stage,
  containerClassName,
}: StickyStoryChapterProps) {
  return (
    <section id={id} aria-label={copy.heading} className="relative scroll-mt-20">
      <div
        ref={containerRef}
        className={cn('mx-auto max-w-7xl px-5 py-16 sm:px-8 lg:min-h-[250svh] lg:py-0', containerClassName)}
      >
        <div className="flex flex-col justify-center lg:sticky lg:top-20 lg:h-[calc(100svh-5rem)]">
          {copy.showHeaderInStage && (
            <div data-reveal="" className="mb-8 text-center">
              <p className="font-mono text-[12px] font-semibold uppercase tracking-[0.16em] text-[#fb923c]">
                {copy.eyebrow}
              </p>
              <h2
                className="mt-2.5 text-3xl font-bold tracking-[-0.03em] text-[#f4f4f5] sm:text-4xl lg:text-[2.75rem]"
                style={{ textWrap: 'balance' }}
              >
                {copy.heading}
              </h2>
              <p className="mx-auto mt-3 max-w-2xl text-[15px] leading-relaxed text-[#a1a1aa] sm:text-[17px]">
                {copy.lead}
              </p>
            </div>
          )}

          <div className="w-full">{stage}</div>

          <div className="mt-5 flex justify-center lg:mt-6">
            <div
              role="tablist"
              aria-label={copy.heading}
              className="landing-glass relative inline-grid grid-flow-col auto-cols-fr items-center rounded-full p-1"
            >
              <div
                aria-hidden="true"
                className="keynote-pill-glider pointer-events-none absolute inset-y-1 left-1 rounded-full bg-[#f4f4f5] shadow-[0_2px_10px_rgba(0,0,0,0.3)]"
                style={{
                  width: `calc((100% - 0.5rem) / ${Math.max(1, copy.stepLabels.length)})`,
                  transform: `translate3d(${Math.max(0, Math.min(copy.stepLabels.length - 1, activeStep)) * 100}%, 0, 0)`,
                }}
              />
              {copy.stepLabels.map((stepLabel, index) => {
                const isActive = activeStep === index;
                const beat = copy.beats[index];
                const indexLabel = beat?.indexLabel ?? `0${index + 1}`;
                const key = beat?.id ?? `${id}-step-${index}`;

                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => onSelectStep(index)}
                    className={cn(
                      'relative z-10 inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-[color,transform] duration-200 ease-[var(--ease-out)] active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100',
                      isActive
                        ? 'text-[#09090b]'
                        : 'text-[#a1a1aa] [@media(hover:hover)_and_(pointer:fine)]:hover:text-[#f4f4f5]',
                    )}
                  >
                    <span
                      className={cn(
                        'font-mono text-[11px] tabular-nums transition-colors duration-200',
                        isActive ? 'text-[#c2410c]' : 'text-[#fb923c]',
                      )}
                    >
                      {indexLabel}
                    </span>
                    <span>{stepLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div
          aria-hidden="true"
          className="pointer-events-none hidden lg:block lg:-mt-[calc(100svh-5rem)]"
        >
          {copy.beats.map((beat, index) => (
            <div
              key={beat.id}
              ref={setBeatRef(index)}
              aria-hidden="true"
              className="pointer-events-none hidden h-[55svh] lg:block"
            />
          ))}
        </div>
      </div>
    </section>
  );
}
