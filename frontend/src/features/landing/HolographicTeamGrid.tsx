import { useRef, type PointerEvent } from 'react';
import { ArrowUpRight, Cpu, Crosshair, Lock, ShieldCheck } from 'lucide-react';
import { avatarSrcForRole } from '@/shared/assets/workerAvatars';
import { SHOWCASE_WORKERS, type ShowcaseWorker } from './landingShowcaseData';

interface HolographicTeamGridProps {
  onFocusWorkerInOffice?: (workerSlug: string) => void;
}

const PRISMATIC_RAINBOW_FOIL =
  'linear-gradient(125deg, rgba(251,146,60,0.22) 0%, rgba(236,72,153,0.24) 24%, rgba(34,211,238,0.26) 50%, rgba(52,211,153,0.24) 76%, rgba(168,85,247,0.22) 100%)';

function canTiltWithPointer(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  const hasFinePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return hasFinePointer && !prefersReducedMotion;
}

interface WorkerHolographicCardProps {
  worker: ShowcaseWorker;
  onFocusWorkerInOffice?: (workerSlug: string) => void;
}

function WorkerHolographicCard({ worker, onFocusWorkerInOffice }: WorkerHolographicCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const glareRef = useRef<HTMLDivElement>(null);
  const foilRef = useRef<HTMLDivElement>(null);

  const avatarSrc = avatarSrcForRole(worker.roleTitle);

  const handlePointerEnter = () => {
    const card = cardRef.current;
    if (!card || !canTiltWithPointer()) return;
    card.style.transition = 'transform 110ms cubic-bezier(0.23, 1, 0.32, 1)';
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const card = cardRef.current;
    const glare = glareRef.current;
    const foil = foilRef.current;
    if (!card || !canTiltWithPointer()) return;

    const rect = card.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const normX = (event.clientX - rect.left) / rect.width - 0.5;
    const normY = (event.clientY - rect.top) / rect.height - 0.5;

    const rotateX = (-normY * 13).toFixed(2);
    const rotateY = (normX * 13).toFixed(2);

    card.style.transform = `perspective(900px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) scale3d(1.025, 1.025, 1.025)`;

    const glareX = ((normX + 0.5) * 100).toFixed(1);
    const glareY = ((normY + 0.5) * 100).toFixed(1);

    if (glare) {
      glare.style.background = `radial-gradient(circle at ${glareX}% ${glareY}%, rgba(255,255,255,0.28) 0%, ${worker.hex}38 28%, transparent 66%)`;
      glare.style.opacity = '1';
    }

    if (foil) {
      foil.style.opacity = '0.85';
      foil.style.transform = `translate3d(${(normX * 10).toFixed(1)}px, ${(normY * 10).toFixed(1)}px, 0) scale(1.06)`;
    }
  };

  const handlePointerLeave = () => {
    const card = cardRef.current;
    const glare = glareRef.current;
    const foil = foilRef.current;

    if (card) {
      card.style.transition = 'transform 420ms cubic-bezier(0.23, 1, 0.32, 1)';
      card.style.transform = 'perspective(900px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)';
    }

    if (glare) {
      glare.style.opacity = '0';
    }

    if (foil) {
      foil.style.opacity = '0.26';
      foil.style.transform = 'translate3d(0px, 0px, 0) scale(1)';
    }
  };

  const initials = worker.roleTitle
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');

  return (
    <article className="h-full">
      <div
        ref={cardRef}
        onPointerEnter={handlePointerEnter}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        style={{
          transformStyle: 'preserve-3d',
          borderColor: `${worker.hex}36`,
          transition: 'transform 420ms cubic-bezier(0.23, 1, 0.32, 1)',
        }}
        className="group relative flex h-full flex-col justify-between overflow-hidden rounded-2xl border bg-[#0f1015]/90 p-5 backdrop-blur-md will-change-transform"
      >
        {/* Top neon beam */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
          style={{
            background: `linear-gradient(90deg, transparent 0%, ${worker.hex} 50%, ${worker.secondaryHex} 85%, transparent 100%)`,
          }}
        />

        {/* Prismatic rainbow holographic foil sheen */}
        <div
          ref={foilRef}
          aria-hidden="true"
          style={{
            background: `${PRISMATIC_RAINBOW_FOIL}, ${worker.foilGradient}`,
            opacity: 0.26,
            transition:
              'opacity 280ms cubic-bezier(0.23, 1, 0.32, 1), transform 280ms cubic-bezier(0.23, 1, 0.32, 1)',
          }}
          className="pointer-events-none absolute -inset-4 mix-blend-screen"
        />

        {/* Dynamic cursor glare */}
        <div
          ref={glareRef}
          aria-hidden="true"
          style={{
            opacity: 0,
            transition: 'opacity 220ms cubic-bezier(0.23, 1, 0.32, 1)',
          }}
          className="pointer-events-none absolute inset-0 mix-blend-screen"
        />

        <div className="relative z-10 flex flex-col">
          {/* Top metadata strip */}
          <div className="flex items-center justify-between gap-2">
            <span
              style={{
                borderColor: `${worker.hex}4d`,
                backgroundColor: `${worker.hex}1a`,
                color: worker.hex,
              }}
              className="inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold tracking-wider"
            >
              {worker.roleTag}
            </span>

            <div className="flex items-center gap-1.5">
              <span className="rounded border border-white/[0.1] bg-black/55 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                {worker.deskId}
              </span>
              <span
                className={
                  worker.tier === 'strong'
                    ? 'inline-flex items-center gap-1 rounded border border-[#fb923c]/40 bg-[#fb923c]/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#fb923c]'
                    : 'inline-flex items-center gap-1 rounded border border-cyan-400/30 bg-cyan-400/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-cyan-300'
                }
              >
                <Cpu className="h-2.5 w-2.5" />
                {worker.tier}
              </span>
            </div>
          </div>

          {/* Portrait Halo */}
          <div className="relative my-5 flex items-center justify-center">
            <div
              aria-hidden="true"
              style={{
                background: `radial-gradient(circle, ${worker.hex}40 0%, ${worker.secondaryHex}1c 48%, transparent 74%)`,
              }}
              className="pointer-events-none absolute h-28 w-28 rounded-full blur-md"
            />
            <div
              style={{
                borderColor: `${worker.hex}66`,
                background: `linear-gradient(145deg, ${worker.hex}18, rgba(9,9,11,0.85))`,
              }}
              className="relative flex h-24 w-24 items-center justify-center overflow-hidden rounded-2xl border"
            >
              {avatarSrc ? (
                <img
                  src={avatarSrc}
                  alt={worker.roleTitle}
                  loading="lazy"
                  className="h-20 w-20 object-contain drop-shadow-[0_6px_12px_rgba(0,0,0,0.65)]"
                />
              ) : (
                <span
                  style={{ color: worker.hex }}
                  className="font-mono text-xl font-bold tracking-tight"
                >
                  {initials}
                </span>
              )}
            </div>
          </div>

          {/* Role Title & Superpower */}
          <h3 className="text-base font-semibold tracking-tight text-white">{worker.roleTitle}</h3>
          <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">{worker.superpower}</p>
        </div>

        {/* IAM Scope & Action Footer */}
        <div className="relative z-10 mt-4 border-t border-white/[0.08] pt-3.5">
          <div className="flex items-center gap-1.5 font-mono text-[11px] text-zinc-400">
            <Lock className="h-3 w-3 shrink-0" style={{ color: worker.hex }} />
            <span className="truncate" title={worker.iamScope}>
              {worker.iamScope}
            </span>
          </div>

          <button
            type="button"
            onClick={() => onFocusWorkerInOffice?.(worker.slug)}
            style={{
              borderColor: `${worker.hex}44`,
            }}
            className="mt-3 inline-flex w-full items-center justify-between rounded-xl border bg-white/[0.04] px-3 py-2 text-xs font-medium text-zinc-100 transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-white/[0.08] active:scale-[0.97]"
          >
            <span className="inline-flex items-center gap-1.5">
              <Crosshair className="h-3.5 w-3.5" style={{ color: worker.hex }} />
              Focus in 3D Office
            </span>
            <ArrowUpRight className="h-3.5 w-3.5 text-zinc-400" />
          </button>
        </div>
      </div>
    </article>
  );
}

export function HolographicTeamGrid({ onFocusWorkerInOffice }: HolographicTeamGridProps) {
  return (
    <div className="relative">
      {/* Section Header */}
      <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-white/[0.1] bg-white/[0.04] px-3 py-1 font-mono text-xs text-cyan-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            8 CORE DIGITAL WORKERS · DEFAULT-DENY IAM
          </div>
          <h2 className="mt-3 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Meet Your Persistent Security Response Team
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-zinc-400">
            Every role owns a fixed workstation in the 3D Office, a versioned Job Description, and
            strict Bedrock <span className="font-mono text-zinc-200">fast</span> /{' '}
            <span className="font-mono text-[#fb923c]">strong</span> IAM capability boundaries.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2 rounded-xl border border-white/[0.08] bg-[#111116]/85 px-3.5 py-2 font-mono text-xs text-zinc-300">
          <span className="h-2 w-2 rounded-full bg-emerald-400" />
          Worker identity outlives models &amp; worktrees
        </div>
      </div>

      {/* 8 Holographic 3D Tilt Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {SHOWCASE_WORKERS.map((worker) => (
          <WorkerHolographicCard
            key={worker.slug}
            worker={worker}
            onFocusWorkerInOffice={onFocusWorkerInOffice}
          />
        ))}
      </div>
    </div>
  );
}
