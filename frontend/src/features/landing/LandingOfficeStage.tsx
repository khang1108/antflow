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
    displayName: 'Threat Intel',
    role: 'Threat Intel Analyst',
    initials: 'TI',
    tier: 'fast',
    department: 'Pod A | Signals',
    characterId: 'office-char-06',
    defaultActivity: 'Monitoring CVE/GHSA & :4330 traffic clusters',
  },
  {
    slug: 'triage-hunt-analyst',
    displayName: 'Triage & Hunt',
    role: 'Triage & Hunt Analyst',
    initials: 'TH',
    tier: 'fast',
    department: 'Pod A | Triage',
    characterId: 'office-char-08',
    defaultActivity: 'Deduplicating multi-repo signal alerts',
  },
  {
    slug: 'recon-threat-modeler',
    displayName: 'Recon Modeler',
    role: 'Recon & Threat Modeler',
    initials: 'RM',
    tier: 'fast',
    department: 'Pod A | Graphify',
    characterId: 'office-char-02',
    defaultActivity: '142 AST nodes, 2 decoys pruned, 0 LLM tokens',
  },
  {
    slug: 'arbiter',
    displayName: 'Arbiter',
    role: 'Arbiter',
    initials: 'AR',
    tier: 'fast',
    department: 'Pod A | Policy',
    characterId: 'office-char-09',
    defaultActivity: 'Validating single-use SHA256 approval fingerprint',
  },
  {
    slug: 'security-gatekeeper',
    displayName: 'Gatekeeper',
    role: 'Security Gatekeeper',
    initials: 'SG',
    tier: 'fast',
    department: 'Pod A | Trust G1-G7',
    characterId: 'office-char-05',
    defaultActivity: 'G1-G7 PASS | SHA256 approval ready for Draft PR',
  },
  {
    slug: 'red-team-verifier',
    displayName: 'Red Team',
    role: 'Red Team Operator',
    initials: 'RT',
    tier: 'strong',
    department: 'Pod B | Exploit',
    characterId: 'office-char-03',
    defaultActivity: 'Replaying concurrent race PoC in --network=none',
  },
  {
    slug: 'patch-engineer',
    displayName: 'Blue Patcher',
    role: 'Blue Team Engineer',
    initials: 'BP',
    tier: 'strong',
    department: 'Pod B | Worktree',
    characterId: 'office-char-04',
    defaultActivity: 'Applying atomic saga lock | Oracle GREEN',
  },
  {
    slug: 'containment-officer',
    displayName: 'Shield Officer',
    role: 'Containment Officer',
    initials: 'SO',
    tier: 'fast',
    department: 'Pod B | Shield :4330',
    characterId: 'office-char-07',
    defaultActivity: 'block_signature active | 100% -> 0% attack pass',
  },
];

const MISSION_PRESETS: readonly MissionPreset[] = [
  {
    id: 'signal-sweep',
    label: 'Signal Sweep',
    focusSlug: 'threat-intel-analyst',
    shortStatus: '142 AST nodes, 0 LLM tokens',
    headline: 'CVE/OSV + AST Graphify Correlated',
    overrides: {
      'threat-intel-analyst': {
        status: 'working',
        activity: 'Correlating OSV/CVE & :4330 live traffic cluster',
      },
      'triage-hunt-analyst': {
        status: 'collaborating',
        activity: 'Binding antflow.target.json & .env.sandbox',
      },
      'recon-threat-modeler': {
        status: 'working',
        activity: '142 AST nodes, 2 decoys pruned, 0 LLM tokens',
      },
    },
  },
  {
    id: 'red-vs-blue',
    label: 'Red vs Blue',
    focusSlug: 'red-team-verifier',
    shortStatus: 'Docker PoC RED -> Worktree GREEN',
    headline: 'Isolated Docker PoC vs 1-Finding Worktree',
    overrides: {
      'red-team-verifier': {
        status: 'collaborating',
        activity: 'Docker --network=none PoC RED -> verifying fix',
      },
      'patch-engineer': {
        status: 'collaborating',
        activity: 'Isolated worktree fix GREEN | 42/42 tests PASS',
      },
    },
  },
  {
    id: 'shield-4330',
    label: 'Shield :4330',
    focusSlug: 'containment-officer',
    shortStatus: 'block_signature active (0% pass)',
    headline: 'Human-Approved block_signature Active',
    overrides: {
      'containment-officer': {
        status: 'working',
        activity: 'Human-approved block_signature active | 100% -> 0% pass',
      },
      arbiter: {
        status: 'collaborating',
        activity: 'Attested gateway_containment approval (24h TTL)',
      },
    },
  },
  {
    id: 'verified-pr',
    label: 'Verified PR',
    focusSlug: 'security-gatekeeper',
    shortStatus: 'G1-G7 Pass, Draft PR #148',
    headline: 'G1-G7 PASS | 1 Finding = 1 Draft PR',
    overrides: {
      'security-gatekeeper': {
        status: 'completed',
        activity: 'G1-G7 PASS | SHA256 human approval ready for Draft PR',
      },
      'patch-engineer': {
        status: 'completed',
        activity: 'Worktree diffSha256 sealed | Draft PR #148',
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
        activeTaskId: `mission-${activePreset?.id ?? 'signal-sweep'}`,
        activeTaskTitle: activePreset?.headline ?? 'Autonomous Response',
        activeSessionId: 'session-9a2f',
        activityLabel,
        lastUpdatedAt: timestamp,
        recentEvents: [
          {
            id: `ev-${spec.slug}-${activePreset?.id ?? 'signal-sweep'}`,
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
    <section id="office-stage" className="scroll-mt-20 pb-24 lg:pb-32">
      {/* Top Bar (outside [data-ui]) */}
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2
            data-reveal
            className="text-3xl sm:text-4xl font-bold tracking-[-0.03em] text-[#f4f4f5]"
            style={{ textWrap: 'balance' }}
          >
            Live 3D Security Studio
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
                  className={`rounded-full px-4 py-2 text-sm transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.97] ${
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
                <span className="tabular-nums text-zinc-400">
                  {activeWorker.deskAnchorId}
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
              className="landing-glass pointer-events-auto absolute bottom-3 left-1/2 z-20 flex max-w-[94%] -translate-x-1/2 items-center gap-1.5 overflow-x-auto rounded-2xl px-2.5 py-2 sm:gap-2"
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
                        className={`h-9 w-9 rounded-xl object-cover sm:h-11 sm:w-11 ${
                          isSelected
                            ? 'bg-[#27272a]'
                            : 'bg-[#09090b] opacity-80 group-hover:opacity-100'
                        }`}
                      />
                    ) : (
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#17171b] text-[13px] font-bold text-[#f4f4f5] sm:h-11 sm:w-11">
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
    </section>
  );
}
