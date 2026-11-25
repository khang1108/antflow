import { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, Pause, Play, RotateCcw } from 'lucide-react';
import {
  OfficeViewport3D,
  type OfficeViewportHandle,
} from '@/features/office/components/OfficeViewport3D';
import type { OfficeWorker, WorkerStatus } from '@/features/office/model/types';
import { DESK_BY_SLUG } from '@/features/office/state/placements';
import { avatarSrcForRole } from '@/shared/assets/workerAvatars';

interface CoreWorkerSpec {
  slug: string;
  displayName: string;
  role: string;
  initials: string;
  tier: 'fast' | 'strong';
  department: string;
  characterId: string;
  defaultActivity: string;
}

interface MissionPreset {
  id: string;
  label: string;
  focusSlug: string;
  shortStatus: string;
  headline: string;
  overrides: Partial<Record<string, { status: WorkerStatus; activity: string }>>;
}

const CORE_WORKER_SPECS: readonly CoreWorkerSpec[] = [
  {
    slug: 'threat-intel-analyst',
    displayName: 'Signal Watcher',
    role: 'Threat Intel Analyst',
    initials: 'SW',
    tier: 'fast',
    department: 'Early Detection',
    characterId: 'office-char-06',
    defaultActivity: 'Watching incoming security reports and live traffic spikes',
  },
  {
    slug: 'triage-hunt-analyst',
    displayName: 'Noise Filter',
    role: 'Triage & Hunt Analyst',
    initials: 'NF',
    tier: 'fast',
    department: 'Noise Filtering',
    characterId: 'office-char-08',
    defaultActivity: 'Grouping duplicate alerts and discarding harmless false alarms',
  },
  {
    slug: 'recon-threat-modeler',
    displayName: 'Path Mapper',
    role: 'Recon & Threat Modeler',
    initials: 'PM',
    tier: 'fast',
    department: 'Code Mapping',
    characterId: 'office-char-02',
    defaultActivity: 'Mapping which parts of your app are actually exposed to risk',
  },
  {
    slug: 'arbiter',
    displayName: 'Policy Guard',
    role: 'Arbiter',
    initials: 'PG',
    tier: 'fast',
    department: 'Change Guard',
    characterId: 'office-char-09',
    defaultActivity: 'Confirming every proposed action stays inside team safety rules',
  },
  {
    slug: 'security-gatekeeper',
    displayName: 'Release Gate',
    role: 'Security Gatekeeper',
    initials: 'RG',
    tier: 'fast',
    department: 'Release Check',
    characterId: 'office-char-05',
    defaultActivity: 'Bundling clean, verified patches for one-click human approval',
  },
  {
    slug: 'red-team-verifier',
    displayName: 'Attack Prover',
    role: 'Red Team Operator',
    initials: 'AP',
    tier: 'strong',
    department: 'Bug Proof',
    characterId: 'office-char-03',
    defaultActivity: 'Reproducing suspected flaws safely to prove what is truly exploitable',
  },
  {
    slug: 'patch-engineer',
    displayName: 'Fix Builder',
    role: 'Blue Team Engineer',
    initials: 'FB',
    tier: 'strong',
    department: 'Fix & Test',
    characterId: 'office-char-04',
    defaultActivity: 'Writing clean code fixes and checking that existing tests stay green',
  },
  {
    slug: 'containment-officer',
    displayName: 'Live Shield',
    role: 'Containment Officer',
    initials: 'LS',
    tier: 'fast',
    department: 'Attack Blocking',
    characterId: 'office-char-07',
    defaultActivity: 'Blocking malicious requests immediately while fixes are reviewed',
  },
];

const MISSION_PRESETS: readonly MissionPreset[] = [
  {
    id: 'filter-noise',
    label: 'Filter False Alarms',
    focusSlug: 'triage-hunt-analyst',
    shortStatus: 'Only real risks reach your team',
    headline: 'False Alarms Filtered Out',
    overrides: {
      'threat-intel-analyst': {
        status: 'working',
        activity: 'Collecting new vulnerability reports and suspicious request patterns',
      },
      'triage-hunt-analyst': {
        status: 'collaborating',
        activity: 'Filtering out noisy scanner alerts so engineers focus on real bugs',
      },
      'recon-threat-modeler': {
        status: 'working',
        activity: 'Checking whether flagged code paths are actually reachable',
      },
    },
  },
  {
    id: 'block-attacks',
    label: 'Block Live Attacks',
    focusSlug: 'containment-officer',
    shortStatus: 'Exploit attempts stopped right away',
    headline: 'Live Attacks Shielded',
    overrides: {
      'containment-officer': {
        status: 'working',
        activity: 'Stopping harmful exploit traffic in real time with team approval',
      },
      arbiter: {
        status: 'collaborating',
        activity: 'Keeping emergency shield rules bounded and reversible',
      },
    },
  },
  {
    id: 'verify-fixes',
    label: 'Verify Code Fixes',
    focusSlug: 'patch-engineer',
    shortStatus: 'Every fix tested before review',
    headline: 'Fixes Proven Safe Before Merge',
    overrides: {
      'red-team-verifier': {
        status: 'collaborating',
        activity: 'Confirming the original attack no longer succeeds after the patch',
      },
      'patch-engineer': {
        status: 'collaborating',
        activity: 'Testing the isolated code fix against the full product test suite',
      },
    },
  },
  {
    id: 'ready-approval',
    label: 'Ready for Approval',
    focusSlug: 'security-gatekeeper',
    shortStatus: 'Clean fixes queued for sign-off',
    headline: 'Ready for Human Sign-Off',
    overrides: {
      'security-gatekeeper': {
        status: 'completed',
        activity: 'All safety checks passed and queued for your team to approve',
      },
      'patch-engineer': {
        status: 'completed',
        activity: 'Clean pull request ready for final developer review',
      },
    },
  },
];

const STATUS_META: Record<WorkerStatus, { label: string; color: string }> = {
  working: { label: 'Working', color: '#fb923c' },
  collaborating: { label: 'Collaborating', color: '#38bdf8' },
  completed: { label: 'Verified', color: '#34d399' },
  waiting: { label: 'Awaiting Gate', color: '#fbbf24' },
  idle: { label: 'Standby', color: '#a1a1aa' },
  meeting: { label: 'Syncing', color: '#93c5fd' },
  error: { label: 'Alert', color: '#fb7185' },
  offline: { label: 'Offline', color: '#71717a' },
  unknown: { label: 'Ready', color: '#a1a1aa' },
};

function findPresetIndexForSlug(slug: string): number {
  return MISSION_PRESETS.findIndex((preset) => preset.focusSlug === slug);
}

export function LandingOfficeStage({
  focusedWorkerSlug = null,
  onSelectWorkerSlug,
  onLaunchConsole,
}: {
  focusedWorkerSlug?: string | null;
  onSelectWorkerSlug?: (slug: string | null) => void;
  onLaunchConsole?: () => void;
}) {
  const stageContainerRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<OfficeViewportHandle | null>(null);

  const [reducedMotion] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  const [isNearViewport, setIsNearViewport] = useState(
    () => typeof window !== 'undefined' && !('IntersectionObserver' in window),
  );
  const [activePresetIdx, setActivePresetIdx] = useState(0);
  const [localSelectedSlug, setLocalSelectedSlug] = useState<string | null>(
    MISSION_PRESETS[0]?.focusSlug ?? 'threat-intel-analyst',
  );
  const [hoveredSlug, setHoveredSlug] = useState<string | null>(null);
  const [isAutoTour, setIsAutoTour] = useState(() => !reducedMotion);

  // Sync external focus requests cleanly without calling setState inside useEffect.
  const [lastPropSlug, setLastPropSlug] = useState<string | null>(focusedWorkerSlug);
  if (focusedWorkerSlug !== lastPropSlug) {
    setLastPropSlug(focusedWorkerSlug);
    if (focusedWorkerSlug) {
      setLocalSelectedSlug(focusedWorkerSlug);
      setIsAutoTour(false);
      const matchedPreset = findPresetIndexForSlug(focusedWorkerSlug);
      if (matchedPreset >= 0) {
        setActivePresetIdx(matchedPreset);
      }
    }
  }

  // WebGL context guard: mount OfficeViewport3D only near or inside viewport.
  useEffect(() => {
    const el = stageContainerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setIsNearViewport(entry.isIntersecting);
        }
      },
      { rootMargin: '300px' },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Auto-tour across the 4 studio mode presets.
  useEffect(() => {
    if (!isAutoTour || !isNearViewport) return;
    const timer = window.setInterval(() => {
      setActivePresetIdx((prev) => {
        const nextIdx = (prev + 1) % MISSION_PRESETS.length;
        const nextPreset = MISSION_PRESETS[nextIdx];
        if (nextPreset) {
          setLocalSelectedSlug(nextPreset.focusSlug);
        }
        return nextIdx;
      });
    }, 5500);
    return () => window.clearInterval(timer);
  }, [isAutoTour, isNearViewport]);

  const activePreset = MISSION_PRESETS[activePresetIdx] ?? MISSION_PRESETS[0];
  const effectiveSelectedSlug = localSelectedSlug;

  // Fly 3D camera when active specialist selection or viewport visibility updates.
  useEffect(() => {
    if (!isNearViewport) return;
    if (effectiveSelectedSlug) {
      viewportRef.current?.focusWorker(effectiveSelectedSlug);
    } else {
      viewportRef.current?.resetOverview();
    }
  }, [effectiveSelectedSlug, isNearViewport]);

  const workers: OfficeWorker[] = useMemo(() => {
    const timestamp = '2026-11-25T15:00:00.000Z';
    return CORE_WORKER_SPECS.map((spec, index) => {
      const deskAnchorId = DESK_BY_SLUG[spec.slug] ?? `desk-a-${index + 1}`;
      const seatAnchorId = deskAnchorId.replace('desk-', 'seat-');
      const override = activePreset?.overrides[spec.slug];
      const status: WorkerStatus = override?.status ?? 'idle';
      const activityLabel = override?.activity ?? spec.defaultActivity;
      const avatarUrl = avatarSrcForRole(spec.role);

      return {
        workerId: spec.slug,
        displayName: spec.displayName,
        role: spec.role,
        modelLabel: `Bedrock | ${spec.tier === 'strong' ? 'Strong' : 'Fast'}`,
        department: spec.department,
        characterId: spec.characterId,
        deskAnchorId,
        seatAnchorId,
        status,
        avatarUrl,
        initials: spec.initials,
        accountableHumanName: 'SecOps Lead',
        activeTaskId: `mission-${activePreset?.id ?? 'filter-noise'}`,
        activeTaskTitle: activePreset?.headline ?? 'Autonomous Response',
        activeSessionId: 'session-9a2f',
        activityLabel,
        lastUpdatedAt: timestamp,
        recentEvents: [
          {
            id: `ev-${spec.slug}-${activePreset?.id ?? 'filter-noise'}`,
            timestamp,
            workerId: spec.slug,
            workerName: spec.displayName,
            status,
            summary: activityLabel,
            source: 'studio',
          },
        ],
      };
    });
  }, [activePreset]);

  const telemetrySlug =
    effectiveSelectedSlug ?? activePreset?.focusSlug ?? 'threat-intel-analyst';
  const activeWorker =
    workers.find((w) => w.workerId === telemetrySlug) ?? workers[0];

  if (!activePreset || !activeWorker) return null;

  const statusMeta = STATUS_META[activeWorker.status];
  const liveDotColor =
    activeWorker.status === 'completed' ? '#34d399' : '#fb923c';

  const handleSelectPreset = (index: number) => {
    const preset = MISSION_PRESETS[index];
    if (!preset) return;
    setIsAutoTour(false);
    setActivePresetIdx(index);
    setLocalSelectedSlug(preset.focusSlug);
    viewportRef.current?.focusWorker(preset.focusSlug);
    onSelectWorkerSlug?.(preset.focusSlug);
  };

  const handleSelectWorkerChip = (slug: string) => {
    setIsAutoTour(false);
    setLocalSelectedSlug(slug);
    const matchedPreset = findPresetIndexForSlug(slug);
    if (matchedPreset >= 0) {
      setActivePresetIdx(matchedPreset);
    }
    viewportRef.current?.focusWorker(slug);
    onSelectWorkerSlug?.(slug);
  };

  const handleViewportSelectWorker = (workerId: string | null) => {
    setIsAutoTour(false);
    setLocalSelectedSlug(workerId);
    if (workerId) {
      const matchedPreset = findPresetIndexForSlug(workerId);
      if (matchedPreset >= 0) {
        setActivePresetIdx(matchedPreset);
      }
    }
    onSelectWorkerSlug?.(workerId);
  };

  const handleResetOverview = () => {
    setIsAutoTour(false);
    setLocalSelectedSlug(null);
    onSelectWorkerSlug?.(null);
    viewportRef.current?.resetOverview();
  };

  return (
    <div>
      {/* Top Bar (outside [data-ui]) */}
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2
            data-reveal
            className="text-4xl font-bold tracking-[-0.03em] text-[#f4f4f5]"
            style={{ textWrap: 'balance' }}
          >
            Watch Your AI Team Work
          </h2>

          <div
            className="flex flex-wrap items-center gap-2"
            role="tablist"
            aria-label="3D studio mission scenes"
          >
            {MISSION_PRESETS.map((preset, idx) => {
              const isActive = idx === activePresetIdx;
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => handleSelectPreset(idx)}
                  className={`rounded-full px-4 py-2 text-[15px] transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.97] ${
                    isActive
                      ? 'bg-[#f97316] text-[#0a1020] font-semibold'
                      : 'bg-[#17171b] text-[#e4e4e7] font-medium hover:bg-[#27272a]'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Full-Width Playable 3D Isometric Stage */}
      <div className="mx-auto max-w-7xl px-5 sm:px-8 mt-7">
        <div
          ref={stageContainerRef}
          data-reveal
          className="landing-glass rounded-3xl p-2 sm:p-3"
        >
          <div
            data-ui
            className="relative h-[500px] sm:h-[560px] lg:h-[620px] w-full overflow-hidden rounded-2xl bg-[#09090b]"
          >
            {isNearViewport ? (
              <OfficeViewport3D
                ref={viewportRef}
                workers={workers}
                selectedWorkerId={effectiveSelectedSlug}
                hoveredWorkerId={hoveredSlug}
                reducedMotion={reducedMotion}
                onSelectWorker={handleViewportSelectWorker}
                onHoverWorker={setHoveredSlug}
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[#09090b] p-6 text-center">
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#17171b] text-zinc-200">
                  <Eye className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="text-sm font-semibold text-[#f4f4f5]">
                  3D Studio Standby
                </div>
                <p className="max-w-sm text-[13px] text-zinc-400">
                  The isometric floor renders automatically when scrolled into view.
                </p>
              </div>
            )}

            {/* Top-Left Floating HUD Bar */}
            <div className="landing-glass pointer-events-auto absolute top-3 left-3 z-20 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-2 rounded-2xl px-3 py-2 sm:max-w-[calc(100%-20.5rem)]">
              <div className="flex min-w-0 items-center gap-2 pr-1">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: liveDotColor }}
                  aria-hidden="true"
                />
                <span className="truncate text-[13px] font-semibold text-[#f4f4f5]">
                  {activePreset.label}
                </span>
                <span className="hidden truncate text-[13px] text-zinc-300 md:inline">
                  {activePreset.shortStatus}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleResetOverview}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#17171b] px-2.5 py-1.5 text-[13px] font-medium text-[#e4e4e7] transition-[background-color,color,transform] duration-150 ease-out hover:bg-[#27272a] active:scale-[0.97]"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Overview</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsAutoTour((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.97] ${
                    isAutoTour
                      ? 'bg-[#27272a] text-[#f4f4f5] hover:bg-[#3f3f46]'
                      : 'bg-[#17171b] text-[#e4e4e7] hover:bg-[#27272a]'
                  }`}
                  aria-label={isAutoTour ? 'Pause 3D studio tour' : 'Start 3D studio tour'}
                >
                  {isAutoTour ? (
                    <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{isAutoTour ? 'Pause' : 'Tour'}</span>
                </button>
              </div>
            </div>

            {/* Top-Right Floating Specialist Card */}
            <aside className="landing-glass pointer-events-auto absolute top-3 right-3 z-20 hidden w-72 rounded-2xl p-4 sm:block">
              <div className="flex items-center gap-3">
                <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-[#09090b]">
                  {activeWorker.avatarUrl ? (
                    <img
                      src={activeWorker.avatarUrl}
                      alt={activeWorker.displayName}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-sm font-bold text-[#f4f4f5]">
                      {activeWorker.initials}
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-[#f4f4f5]">
                    {activeWorker.displayName}
                  </div>
                  <div className="truncate text-[13px] font-medium text-[#fb923c]">
                    {activeWorker.role}
                  </div>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between gap-2 text-[13px]">
                <span className="text-zinc-400">
                  {activeWorker.department}
                </span>
                <span
                  className="font-medium"
                  style={{ color: statusMeta.color }}
                >
                  {statusMeta.label}
                </span>
              </div>

              <p className="mt-2 line-clamp-2 text-[13px] leading-snug text-zinc-300">
                {activeWorker.activityLabel}
              </p>

              <button
                type="button"
                onClick={() => onLaunchConsole?.()}
                className="mt-3.5 inline-flex w-full items-center justify-center rounded-xl bg-[#f4f4f5] px-3.5 py-2 text-[13px] font-semibold text-[#09090b] transition-[background-color,transform] duration-150 ease-out hover:bg-white active:scale-[0.98]"
              >
                Open in Studio →
              </button>
            </aside>

            {/* Bottom-Center Floating 8-Agent Chibi Dock */}
            <nav
              aria-label="Select 3D security specialist"
              className="landing-glass pointer-events-auto absolute bottom-3 left-1/2 z-20 flex max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-1 overflow-x-auto rounded-2xl px-2 py-1.5 sm:gap-2 sm:px-2.5 sm:py-2"
            >
              {CORE_WORKER_SPECS.map((spec) => {
                const isSelected = effectiveSelectedSlug === spec.slug;
                const avatar = avatarSrcForRole(spec.role);

                return (
                  <button
                    key={spec.slug}
                    type="button"
                    onClick={() => handleSelectWorkerChip(spec.slug)}
                    title={`${spec.displayName} (${spec.role})`}
                    aria-label={`Focus ${spec.displayName}`}
                    aria-pressed={isSelected}
                    className="group relative flex shrink-0 flex-col items-center rounded-xl p-0.5 transition-transform duration-150 ease-out hover:-translate-y-1 hover:scale-105 active:scale-95"
                  >
                    {avatar ? (
                      <img
                        src={avatar}
                        alt={spec.displayName}
                        className={`h-8 w-8 rounded-xl object-cover sm:h-11 sm:w-11 ${
                          isSelected
                            ? 'bg-[#27272a]'
                            : 'bg-[#09090b] opacity-80 group-hover:opacity-100'
                        }`}
                      />
                    ) : (
                      <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#17171b] text-[13px] font-bold text-[#f4f4f5] sm:h-11 sm:w-11">
                        {spec.initials}
                      </span>
                    )}
                    <span
                      aria-hidden="true"
                      className={`mt-1 h-1 rounded-full transition-[width,background-color] duration-150 ease-out ${
                        isSelected
                          ? 'w-5 bg-[#f97316]'
                          : 'w-1.5 bg-zinc-600 group-hover:w-3 group-hover:bg-zinc-400'
                      }`}
                    />
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      </div>
    </div>
  );
}
