import type { RefObject } from 'react';
import logoUrl from '@/assets/Logo.png';
import { cn } from '@/shared/lib/cn';
import { ScrambleText } from '../../auth/ScrambleText';
import { LANDING_COPY } from './landingI18n';
import type { LandingActId, LandingLocale } from './scrollMath';

export interface LandingHeaderBarProps {
  locale: LandingLocale;
  onChangeLocale: (locale: LandingLocale) => void;
  activeAct: LandingActId;
  onSignIn: () => void;
  onPrimaryCta: () => void;
  isAuthenticated?: boolean;
  progressBarRef: RefObject<HTMLDivElement | null>;
}

const LOCALES: readonly LandingLocale[] = ['en', 'vi'];

export function LandingHeaderBar({
  locale,
  onChangeLocale,
  activeAct,
  onSignIn,
  onPrimaryCta,
  isAuthenticated = false,
  progressBarRef,
}: LandingHeaderBarProps) {
  const copy = LANDING_COPY[locale].nav;
  const ctaLabel = isAuthenticated ? copy.openStudio : copy.enterStudio;

  return (
    <header className="landing-glass-bar sticky top-0 z-40">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-8">
        <a href="#top" className="flex shrink-0 items-center gap-2.5">
          <img src={logoUrl} alt="AntFlow" className="h-8 w-8 object-contain" />
          <span className="text-[17px] font-bold tracking-tight text-[#f4f4f5]">
            <ScrambleText text="AntFlow" />
          </span>
        </a>

        <nav
          aria-label={copy.navAriaLabel}
          className="hidden items-center gap-6 text-[14px] lg:flex"
        >
          {copy.acts.map((act) => {
            const isActive = activeAct === act.id;
            return (
              <a
                key={act.id}
                href={act.href}
                aria-current={isActive ? 'location' : undefined}
                className={cn(
                  'relative py-1 font-medium transition-[color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100',
                  isActive
                    ? 'text-[#f4f4f5]'
                    : 'text-[#a1a1aa] [@media(hover:hover)_and_(pointer:fine)]:hover:text-white',
                )}
              >
                <span>{act.shortLabel}</span>
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute -bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-[#fb923c]"
                  />
                )}
              </a>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <div
            role="group"
            aria-label={copy.localeLabel}
            className="inline-flex items-center rounded-full border border-white/[0.09] bg-[#111114] p-0.5"
          >
            {LOCALES.map((code) => {
              const selected = locale === code;
              return (
                <button
                  key={code}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onChangeLocale(code)}
                  className={cn(
                    'cursor-pointer rounded-full px-2.5 py-1 text-[12px] font-semibold tracking-wide transition-[background-color,color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100',
                    selected
                      ? 'bg-[#f4f4f5] text-[#09090b]'
                      : 'text-[#a1a1aa] [@media(hover:hover)_and_(pointer:fine)]:hover:text-[#f4f4f5]',
                  )}
                >
                  {copy.localeNames[code]}
                </button>
              );
            })}
          </div>

          {!isAuthenticated && (
            <button
              type="button"
              onClick={onSignIn}
              className="hidden cursor-pointer rounded-full px-3.5 py-2 text-[14px] font-medium text-[#e4e4e7] transition-[background-color,color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 sm:inline-flex [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/[0.06] [@media(hover:hover)_and_(pointer:fine)]:hover:text-white"
            >
              {copy.signIn}
            </button>
          )}

          <button
            type="button"
            onClick={onPrimaryCta}
            className="inline-flex cursor-pointer items-center rounded-full bg-[#f97316] px-4 py-2 text-[14px] font-semibold text-[#0a1020] transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[#fb923c]"
          >
            {ctaLabel} →
          </button>
        </div>
      </div>

      <div aria-hidden="true" className="pointer-events-none h-[2px] w-full overflow-hidden bg-white/[0.06]">
        <div
          ref={progressBarRef}
          className="h-full w-full origin-left bg-[#f97316] will-change-transform"
          style={{ transform: 'scaleX(0)' }}
        />
      </div>
    </header>
  );
}
