import { useState } from 'react';
import { ArrowUpRight, Crosshair, Lock, ShieldCheck } from 'lucide-react';
import { avatarSrcForRole } from '@/shared/assets/workerAvatars';
import { SHOWCASE_WORKERS, type ShowcaseWorker } from './landingShowcaseData';

interface HolographicTeamGridProps {
  onFocusWorkerInOffice?: (workerSlug: string) => void;
}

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

export function HolographicTeamGrid({ onFocusWorkerInOffice }: HolographicTeamGridProps) {
  const [activeSlug, setActiveSlug] = useState<string>(
    SHOWCASE_WORKERS[2]?.slug ?? DEFAULT_WORKER.slug,
  );

  const activeWorker = resolveWorkerBySlug(activeSlug);
  const activeAvatarSrc = avatarSrcForRole(activeWorker.roleTitle);
  const featuredWorkers = SHOWCASE_WORKERS.filter((worker) => worker.featured).slice(0, 3);
  const tierLabel = activeWorker.tier === 'strong' ? 'Strong' : 'Fast';

  return (
    <div>
      <div className="mb-10 max-w-3xl" data-reveal="">
        <h2 className="text-3xl font-semibold tracking-tight text-zinc-100 sm:text-4xl">
          Eight persistent roles bound to default-deny IAM.
        </h2>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-zinc-400">
          Every worker owns a fixed desk in the 3D office, a versioned job description, and strict
          Bedrock Fast or Strong capability boundaries that outlive models and worktrees.
        </p>
      </div>

      <div className="grid gap-8 lg:grid-cols-12 lg:items-start" data-reveal="">
        <div
          className="space-y-2 lg:col-span-5"
          role="listbox"
          aria-label="Core security response roles"
        >
          {SHOWCASE_WORKERS.map((worker) => {
            const isActive = worker.slug === activeWorker.slug;
            const workerTierLabel = worker.tier === 'strong' ? 'Strong' : 'Fast';
            return (
              <div
                key={worker.slug}
                onMouseEnter={() => setActiveSlug(worker.slug)}
                className={`flex items-center justify-between gap-3 rounded-xl px-4 py-3 transition-colors duration-200 ease-out ${
                  isActive ? 'bg-zinc-900/60 text-zinc-100' : 'text-zinc-400 hover:bg-zinc-900/35'
                }`}
              >
                <button
                  type="button"
                  role="option"
                  aria-selected={isActive}
                  onClick={() => setActiveSlug(worker.slug)}
                  onFocus={() => setActiveSlug(worker.slug)}
                  className="min-w-0 flex-1 text-left focus-visible:outline-none"
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <span
                      className={`truncate text-base font-medium ${
                        isActive ? 'text-zinc-100' : 'text-zinc-200'
                      }`}
                    >
                      {worker.roleTitle}
                    </span>
                    <span className="shrink-0 text-[14px] text-zinc-400">{workerTierLabel}</span>
                  </div>
                  <div className="mt-0.5 truncate text-[14px] text-zinc-400">
                    {worker.roleTag} · {worker.deskId}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveSlug(worker.slug);
                    onFocusWorkerInOffice?.(worker.slug);
                  }}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-3 py-1.5 text-[14px] font-medium transition-[transform,background-color,color] duration-200 ease-out active:scale-[0.97] ${
                    isActive
                      ? 'bg-zinc-100 text-zinc-950 hover:bg-white'
                      : 'bg-zinc-900/70 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100'
                  }`}
                >
                  <span>Locate at 3D desk</span>
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>

        <div className="landing-glass rounded-2xl p-6 sm:p-8 lg:col-span-7">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
            <div className="flex h-[208px] w-[208px] shrink-0 items-center justify-center rounded-xl bg-zinc-900/80 p-3">
              {activeAvatarSrc ? (
                <img
                  src={activeAvatarSrc}
                  alt={`${activeWorker.roleTitle} portrait`}
                  width={208}
                  height={208}
                  className="h-[208px] w-[208px] object-contain"
                />
              ) : (
                <span className="text-3xl font-semibold text-zinc-200">
                  {workerInitials(activeWorker.roleTitle)}
                </span>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="rounded-md bg-zinc-800 px-2.5 py-1 text-[14px] font-medium text-zinc-200">
                  {tierLabel} tier
                </span>
                <span className="rounded-md bg-zinc-900/80 px-2.5 py-1 text-[14px] text-zinc-300">
                  {activeWorker.pod}
                </span>
                <span className="text-[14px] text-zinc-400">{activeWorker.deskId}</span>
              </div>

              <h3 className="mt-3 text-2xl font-semibold tracking-tight text-zinc-100">
                {activeWorker.roleTitle}
              </h3>

              <p className="mt-2.5 text-base leading-relaxed text-zinc-200">
                {activeWorker.superpower}
              </p>

              <div className="mt-4 flex items-start gap-2 text-[14px] text-zinc-300">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />
                <span>{activeWorker.iamScope}</span>
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onFocusWorkerInOffice?.(activeWorker.slug)}
                  className="inline-flex items-center gap-2 rounded-lg bg-zinc-100 px-4 py-2.5 text-[15px] font-medium text-zinc-950 transition-[transform,background-color] duration-200 ease-out hover:bg-white active:scale-[0.97]"
                >
                  <Crosshair className="h-4 w-4" aria-hidden="true" />
                  <span>Locate at 3D desk</span>
                </button>
                <span className="inline-flex items-center gap-1.5 text-[14px] text-zinc-400">
                  <ShieldCheck className="h-4 w-4 text-zinc-300" aria-hidden="true" />
                  <span>{activeWorker.roleTag}</span>
                </span>
              </div>
            </div>
          </div>

          <div className="mt-8">
            <p className="mb-3 text-[14px] font-medium text-zinc-400">
              Featured Pod Verification Specialists
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {featuredWorkers.map((thumb) => {
                const thumbSrc = avatarSrcForRole(thumb.roleTitle);
                const isSelected = thumb.slug === activeWorker.slug;
                return (
                  <button
                    key={thumb.slug}
                    type="button"
                    aria-label={`Select ${thumb.roleTitle}`}
                    aria-pressed={isSelected}
                    title={thumb.roleTitle}
                    onClick={() => setActiveSlug(thumb.slug)}
                    className={`flex items-center justify-center rounded-xl p-2 transition-[transform,background-color] duration-200 ease-out active:scale-[0.97] ${
                      isSelected
                        ? 'bg-zinc-800/90'
                        : 'bg-zinc-900/65 hover:bg-zinc-800/60'
                    }`}
                  >
                    {thumbSrc ? (
                      <img
                        src={thumbSrc}
                        alt={thumb.roleTitle}
                        width={160}
                        height={128}
                        loading="lazy"
                        decoding="async"
                        className="h-[128px] w-full min-w-[144px] object-contain"
                      />
                    ) : (
                      <span className="flex h-[128px] w-full min-w-[144px] items-center justify-center text-lg font-semibold text-zinc-200">
                        {workerInitials(thumb.roleTitle)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
