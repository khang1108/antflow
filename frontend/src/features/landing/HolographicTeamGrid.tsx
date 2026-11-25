import { useState } from 'react';
import { avatarSrcForRole } from '@/shared/assets/workerAvatars';
import { SHOWCASE_WORKERS, type ShowcaseWorker } from './landingShowcaseData';

const DEFAULT_WORKER: ShowcaseWorker = {
  slug: 'threat-intel-analyst',
  roleTitle: 'Threat Intel Analyst',
  roleTag: 'Advisory Intake',
  pod: 'Detect Pod A',
  tier: 'fast',
  deskId: 'desk-a-01',
  iamScope: 'intel:advisory:read, no sandbox or SCM write',
  superpower:
    'Normalizes CVE and GHSA advisories into verified symbol digests before execution starts.',
  featured: false,
};

function resolveWorkerBySlug(slug: string): ShowcaseWorker {
  return (
    SHOWCASE_WORKERS.find((worker) => worker.slug === slug) ??
    SHOWCASE_WORKERS[0] ??
    DEFAULT_WORKER
  );
}

function workerInitials(roleTitle: string): string {
  return roleTitle
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
}

export function HolographicTeamGrid({
  onFocusWorkerInOffice,
}: {
  onFocusWorkerInOffice?: (workerSlug: string) => void;
}) {
  const [activeSlug, setActiveSlug] = useState<string>(
    SHOWCASE_WORKERS[2]?.slug ?? DEFAULT_WORKER.slug,
  );

  const activeWorker = resolveWorkerBySlug(activeSlug);
  const activeAvatarSrc = avatarSrcForRole(activeWorker.roleTitle);
  const featuredWorkers = SHOWCASE_WORKERS.filter((worker) => worker.featured).slice(0, 3);
  const tierLabel = activeWorker.tier === 'strong' ? 'Strong' : 'Fast';

  return (
    <div className="mx-auto max-w-7xl px-5 sm:px-8" data-reveal="">
      <h2
        className="text-3xl font-bold tracking-[-0.03em] text-[#f4f4f5] sm:text-4xl"
        style={{ textWrap: 'balance' }}
      >
        Meet the Eight Specialists
      </h2>

      <div className="mt-8 grid gap-6 lg:grid-cols-12 lg:items-stretch">
        <div className="landing-glass flex flex-col justify-between rounded-3xl p-6 sm:p-8 lg:col-span-7">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
            {activeAvatarSrc ? (
              <img
                src={activeAvatarSrc}
                alt={`${activeWorker.roleTitle} portrait`}
                width={208}
                height={208}
                className="h-52 w-52 shrink-0 rounded-2xl bg-[#111114] object-cover p-2"
              />
            ) : (
              <div className="flex h-52 w-52 shrink-0 items-center justify-center rounded-2xl bg-[#111114] text-3xl font-bold text-[#f4f4f5]">
                {workerInitials(activeWorker.roleTitle)}
              </div>
            )}

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center rounded-full bg-[#111114] px-3 py-1 text-sm font-medium text-[#fb923c]">
                  {activeWorker.roleTag}
                </span>
                <span className="text-sm font-medium text-[#a1a1aa]">
                  {activeWorker.pod} · {tierLabel}
                </span>
              </div>

              <h3 className="mt-3 text-2xl font-bold tracking-[-0.02em] text-[#f4f4f5] sm:text-3xl">
                {activeWorker.roleTitle}
              </h3>

              <p className="mt-2.5 text-[17px] leading-snug text-[#e4e4e7]">
                {activeWorker.superpower}
              </p>

              <div className="mt-5">
                <button
                  type="button"
                  onClick={() => onFocusWorkerInOffice?.(activeWorker.slug)}
                  className="inline-flex cursor-pointer items-center rounded-full bg-[#f97316] px-5 py-2.5 text-sm font-semibold text-[#0a1020] transition-[background-color,transform] duration-150 ease-[var(--ease-out)] hover:bg-[#fb923c] active:scale-[0.97]"
                >
                  Focus Desk in 3D ↑
                </button>
              </div>
            </div>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {featuredWorkers.map((thumb) => {
              const thumbSrc = avatarSrcForRole(thumb.roleTitle);
              const isSelected = thumb.slug === activeWorker.slug;
              return (
                <button
                  key={thumb.slug}
                  type="button"
                  aria-label={`Select ${thumb.roleTitle}`}
                  aria-pressed={isSelected}
                  onClick={() => setActiveSlug(thumb.slug)}
                  className={`flex cursor-pointer flex-col items-center gap-2 rounded-2xl p-3 transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.98] ${
                    isSelected
                      ? 'bg-[#1f1f24]'
                      : 'bg-[#111114] hover:bg-[#17171b]'
                  }`}
                >
                  {thumbSrc ? (
                    <img
                      src={thumbSrc}
                      alt={thumb.roleTitle}
                      width={148}
                      height={132}
                      loading="lazy"
                      decoding="async"
                      className="h-[132px] w-[148px] rounded-xl bg-[#111114] object-contain"
                    />
                  ) : (
                    <span className="flex h-[132px] w-[148px] items-center justify-center rounded-xl bg-[#111114] text-lg font-bold text-[#f4f4f5]">
                      {workerInitials(thumb.roleTitle)}
                    </span>
                  )}
                  <span
                    className={`text-center text-sm font-semibold leading-tight ${
                      isSelected ? 'text-[#fb923c]' : 'text-[#e4e4e7]'
                    }`}
                  >
                    {thumb.roleTitle}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div
          data-ui
          role="listbox"
          aria-label="Core security response specialists"
          className="landing-glass flex flex-col justify-between gap-1.5 rounded-3xl p-4 sm:p-5 lg:col-span-5"
        >
          {SHOWCASE_WORKERS.map((worker) => {
            const isActive = worker.slug === activeWorker.slug;
            const avatarSrc = avatarSrcForRole(worker.roleTitle);
            const workerTierLabel = worker.tier === 'strong' ? 'Strong' : 'Fast';

            return (
              <button
                key={worker.slug}
                type="button"
                role="option"
                aria-selected={isActive}
                onClick={() => setActiveSlug(worker.slug)}
                onMouseEnter={() => setActiveSlug(worker.slug)}
                onFocus={() => setActiveSlug(worker.slug)}
                className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-left transition-[background-color,color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.99] ${
                  isActive ? 'bg-[#1f1f24]' : 'bg-transparent hover:bg-[#17171b]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  {avatarSrc ? (
                    <img
                      src={avatarSrc}
                      alt={worker.roleTitle}
                      width={40}
                      height={40}
                      loading="lazy"
                      decoding="async"
                      className="h-10 w-10 shrink-0 rounded-xl bg-[#111114] object-cover p-0.5"
                    />
                  ) : (
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#111114] text-sm font-bold text-[#f4f4f5]">
                      {workerInitials(worker.roleTitle)}
                    </span>
                  )}

                  <div className="min-w-0">
                    <div
                      className={`truncate text-[15px] font-semibold ${
                        isActive ? 'text-[#f4f4f5]' : 'text-zinc-200'
                      }`}
                    >
                      {worker.roleTitle}
                    </div>
                    <div className="truncate text-[13px] text-[#a1a1aa]">
                      {worker.pod} · {workerTierLabel}
                    </div>
                  </div>
                </div>

                <span
                  aria-hidden="true"
                  className={`h-2 w-6 shrink-0 rounded-full transition-colors duration-150 ${
                    isActive ? 'bg-[#f97316]' : 'bg-zinc-800'
                  }`}
                />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
