import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Cpu,
  Eye,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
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
  accentHex: string;
  iamSummary: string;
  defaultActivity: string;
}

interface MissionPreset {
  id: string;
  label: string;
  focusSlug: string;
  accentHex: string;
  headline: string;
  detail: string;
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
    accentHex: '#22d3ee',
    iamSummary: 'OSV/CVE feed & target matcher',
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
    accentHex: '#38bdf8',
    iamSummary: 'Signal cluster & WorkSession binder',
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
    accentHex: '#7dd3fc',
    iamSummary: 'Security Graphify AST (0 LLM tokens)',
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
    accentHex: '#fbbf24',
    iamSummary: 'Action-bound SHA256 approval gate',
    defaultActivity: 'Validating single-use approval fingerprint',
  },
  {
    slug: 'security-gatekeeper',
    displayName: 'Gatekeeper',
    role: 'Security Gatekeeper',
    initials: 'SG',
    tier: 'fast',
    department: 'Pod A | Trust G1-G7',
    characterId: 'office-char-05',
    accentHex: '#fb923c',
    iamSummary: 'Fail-closed G1-G7 Trust Gate & PR',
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
    accentHex: '#fb7185',
    iamSummary: 'Hardened --network=none Docker PoC',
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
    accentHex: '#34d399',
    iamSummary: '1 Finding = 1 Isolated Git Worktree',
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
    accentHex: '#2dd4bf',
    iamSummary: 'Shield Gateway :4330 block_signature',
    defaultActivity: 'block_signature active | 100% -> 0% attack pass',
  },
];

const MISSION_PRESETS: readonly MissionPreset[] = [
  {
    id: 'signal-intake',
    label: 'Signal Intake',
    focusSlug: 'threat-intel-analyst',
    accentHex: '#22d3ee',
    headline: 'CVE/OSV + Audit + Traffic Correlated',
    detail:
      'Threat Intel matches GHSA-49q2-7m8x while Triage correlates live :4330 traffic anomalies.',
    overrides: {
      'threat-intel-analyst': {
        status: 'working',
        activity: 'Correlating OSV/CVE & :4330 live traffic cluster',
      },
      'triage-hunt-analyst': {
        status: 'collaborating',
        activity: 'Binding antflow.target.json & .env.sandbox',
      },
    },
  },
  {
    id: 'ast-graphify',
    label: 'AST Graphify',
    focusSlug: 'recon-threat-modeler',
    accentHex: '#38bdf8',
    headline: '142 AST Nodes | 0 LLM Tokens',
    detail:
      'Native TS/Python AST maps ENTRY_*, GUARDED_BY, and SINK_* paths and prunes 2 decoys.',
    overrides: {
      'recon-threat-modeler': {
        status: 'working',
        activity: '142 AST nodes, 2 decoys pruned, 0 LLM tokens',
      },
      'threat-intel-analyst': {
        status: 'completed',
        activity: 'Signal pack handed to Reachability Graph',
      },
    },
  },
  {
    id: 'red-blue-duel',
    label: 'Red-Blue Duel',
    focusSlug: 'red-team-verifier',
    accentHex: '#fb7185',
    headline: 'Docker --network=none RED -> Worktree GREEN',
    detail:
      'Red Team proves exploitability in isolated Docker; Blue Team patches a clean 1-finding worktree.',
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
    id: 'shield-gateway',
    label: 'Shield :4330',
    focusSlug: 'containment-officer',
    accentHex: '#2dd4bf',
    headline: 'Human-Approved block_signature Active',
    detail:
      'Containment Officer and Arbiter arm Shield :4330 rule, dropping exploit pass rate to 0%.',
    overrides: {
      'containment-officer': {
        status: 'working',
        activity: 'Human-approved block_signature active | 100% -> 0% attack pass',
      },
      arbiter: {
        status: 'collaborating',
        activity: 'Attested gateway_containment approval (24h TTL)',
      },
    },
  },
  {
    id: 'trust-draft-pr',
    label: '7-Gate & Draft PR',
    focusSlug: 'security-gatekeeper',
    accentHex: '#fb923c',
    headline: 'G1-G7 PASS | 1 Finding = 1 Draft PR',
    detail:
      'Fail-closed Gatekeeper verifies held-out variants; SHA256 approval opens Draft PR #148.',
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

const STATUS_BADGE_STYLES: Record<
  WorkerStatus,
  { label: string; color: string; bg: string }
> = {
  working: {
    label: 'Working',
    color: '#67e8f9',
    bg: 'rgba(34, 211, 238, 0.14)',
  },
  collaborating: {
    label: 'Collaborating',
    color: '#7dd3fc',
    bg: 'rgba(56, 189, 248, 0.14)',
  },
  completed: {
    label: 'Verified',
    color: '#6ee7b7',
    bg: 'rgba(52, 211, 153, 0.16)',
  },
  waiting: {
    label: 'Awaiting Gate',
    color: '#fcd34d',
    bg: 'rgba(251, 191, 36, 0.14)',
  },
  idle: {
    label: 'Standby',
    color: '#cbd5e1',
    bg: 'rgba(148, 163, 184, 0.14)',
  },
  meeting: {
    label: 'Syncing',
    color: '#93c5fd',
    bg: 'rgba(59, 130, 246, 0.14)',
  },
  error: {
    label: 'Alert',
    color: '#fda4af',
    bg: 'rgba(251, 113, 133, 0.16)',
  },
  offline: {
    label: 'Offline',
    color: '#a1a1aa',
    bg: 'rgba(113, 113, 122, 0.16)',
  },
  unknown: {
    label: 'Ready',
    color: '#a1a1aa',
    bg: 'rgba(113, 113, 122, 0.16)',
  },
};

function findPresetIndexForSlug(slug: string): number {
  const idx = MISSION_PRESETS.findIndex((preset) => preset.focusSlug === slug);
  return idx >= 0 ? idx : -1;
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

  // Track external prop changes cleanly without calling setState in useEffect.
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

  // WebGL Context Guard: mount OfficeViewport3D only when near/inside viewport.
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

  // Auto Tour across the 5 Mission Camera Presets.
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

  // Imperatively fly the 3D isometric camera when selection or viewport visibility updates.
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
        activeTaskId: `mission-${activePreset?.id ?? 'signals'}`,
        activeTaskTitle: activePreset?.headline ?? 'Autonomous Response',
        activeSessionId: 'session-9a2f',
        activityLabel,
        lastUpdatedAt: timestamp,
        recentEvents: [
          {
            id: `ev-${spec.slug}-${activePreset?.id ?? 'signals'}`,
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
  const activeSpec =
    CORE_WORKER_SPECS.find((s) => s.slug === telemetrySlug) ?? CORE_WORKER_SPECS[0];

  if (!activePreset || !activeWorker || !activeSpec) return null;

  const statusMeta = STATUS_BADGE_STYLES[activeWorker.status];
  const stageAccent = activePreset.accentHex;

  const handleSelectPreset = (index: number) => {
    const preset = MISSION_PRESETS[index];
    if (!preset) return;
    setIsAutoTour(false);
    setActivePresetIdx(index);
    setLocalSelectedSlug(preset.focusSlug);
    onSelectWorkerSlug?.(preset.focusSlug);
  };

  const handleSelectWorkerChip = (slug: string) => {
    setIsAutoTour(false);
    setLocalSelectedSlug(slug);
    const matchedPreset = findPresetIndexForSlug(slug);
    if (matchedPreset >= 0) {
      setActivePresetIdx(matchedPreset);
    }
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
    <section id="office-stage" className="mx-auto max-w-6xl scroll-mt-20 px-6 pb-24 lg:pb-32">
      {/* Editorial section header outside [data-ui] */}
      <div data-reveal className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div className="max-w-2xl">
          <h2
            className="text-3xl font-semibold tracking-tight text-[#f4f4f5] sm:text-4xl"
            style={{ textWrap: 'balance' }}
          >
            Live autonomous security floor
          </h2>
          <p className="mt-3 text-base leading-relaxed text-zinc-300">
            Eight fixed Digital Workers across Pod A detection and Pod B containment.
            Select a mission preset or click any workstation to inspect live scope.
          </p>
        </div>
        <p className="text-sm text-zinc-400">
          Pod A Detect and Pod B Red, Blue, Shield :4330
        </p>
      </div>

      {/* Interactive 3D Office Stage [data-ui] */}
      <div
        ref={stageContainerRef}
        data-ui
        data-reveal
        className="landing-glass mt-8 overflow-hidden rounded-2xl"
      >
        {/* Floating mission control strip */}
        <div className="landing-glass-bar flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="tablist"
            aria-label="3D office mission camera presets"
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
                  className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] ${
                    isActive
                      ? 'bg-white/[0.14] text-[#f4f4f5]'
                      : 'bg-white/[0.04] text-zinc-300 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/[0.09] [@media(hover:hover)_and_(pointer:fine)]:hover:text-[#f4f4f5]'
                  }`}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{
                      backgroundColor: isActive ? preset.accentHex : 'rgba(255,255,255,0.28)',
                    }}
                  />
                  <span>{preset.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetOverview}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-zinc-200 transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/[0.12] [@media(hover:hover)_and_(pointer:fine)]:hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Overview
            </button>
            <button
              type="button"
              onClick={() => setIsAutoTour((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] ${
                isAutoTour
                  ? 'bg-[#f4f4f5] text-zinc-950'
                  : 'bg-white/[0.06] text-zinc-200 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/[0.12]'
              }`}
              aria-label={isAutoTour ? 'Pause 3D office auto tour' : 'Start 3D office auto tour'}
            >
              {isAutoTour ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {isAutoTour ? 'Pause Tour' : 'Auto Tour'}
            </button>
          </div>
        </div>

        {/* 3D Isometric Office + Worker Inspector HUD */}
        <div className="grid grid-cols-1 gap-3 p-3 lg:grid-cols-12">
          {/* 3D Isometric Viewport */}
          <div className="relative h-[300px] overflow-hidden rounded-xl bg-[#090b10] sm:h-[400px] lg:col-span-8 lg:h-[460px]">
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
              <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[#0c0d11] p-6 text-center">
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.06] text-zinc-200">
                  <Eye className="h-5 w-5" />
                </div>
                <div className="text-sm font-semibold text-[#f4f4f5]">
                  WebGL context guard active
                </div>
                <p className="max-w-sm text-xs text-zinc-400">
                  The 3D isometric floor renders automatically when scrolled into view.
                </p>
              </div>
            )}

            {/* Floating mission readout strip */}
            <div className="pointer-events-none absolute top-3 left-3 right-3 z-10 flex flex-wrap items-center justify-between gap-2">
              <div className="landing-glass-bar inline-flex max-w-full items-center gap-2 rounded-lg px-3 py-1.5">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: stageAccent }}
                />
                <span className="truncate text-xs font-semibold text-[#f4f4f5]">
                  {activePreset.label}
                </span>
                <span className="hidden truncate text-xs text-zinc-300 sm:inline">
                  {activePreset.headline}
                </span>
              </div>

              <span className="landing-glass-bar hidden rounded-lg px-2.5 py-1.5 text-xs text-zinc-300 md:inline-block">
                Click any agent to focus desk
              </span>
            </div>
          </div>

          {/* Live Worker Inspector HUD */}
          <aside className="flex flex-col justify-between rounded-xl bg-zinc-900/75 p-4 sm:p-5 lg:col-span-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-400">
                  Worker Inspector
                </span>
                <span
                  className="inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold"
                  style={{
                    color: statusMeta.color,
                    backgroundColor: statusMeta.bg,
                  }}
                >
                  {statusMeta.label}
                </span>
              </div>

              {/* Avatar + Identity */}
              <div className="mt-3.5 flex items-center gap-3 rounded-xl bg-white/[0.04] p-3">
                <div className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-950">
                  {activeWorker.avatarUrl ? (
                    <img
                      src={activeWorker.avatarUrl}
                      alt={activeWorker.displayName}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="text-sm font-bold text-[#f4f4f5]">
                      {activeWorker.initials}
                    </span>
                  )}
                </div>

                <div className="min-w-0">
                  <div className="truncate text-base font-semibold text-[#f4f4f5]">
                    {activeWorker.displayName}
                  </div>
                  <span
                    className="mt-1 inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium"
                    style={{
                      backgroundColor: `${activeSpec.accentHex}1f`,
                      color: activeSpec.accentHex,
                    }}
                  >
                    {activeWorker.role}
                  </span>
                </div>
              </div>

              {/* Telemetry Key-Values */}
              <div className="mt-3 space-y-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl bg-white/[0.04] px-3 py-2">
                    <div className="text-xs text-zinc-400">Desk Anchor</div>
                    <div className="mt-0.5 tabular-nums text-xs font-semibold text-[#f4f4f5]">
                      {activeWorker.deskAnchorId}
                    </div>
                  </div>

                  <div className="rounded-xl bg-white/[0.04] px-3 py-2">
                    <div className="text-xs text-zinc-400">Model Tier</div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold">
                      <Cpu
                        className="h-3.5 w-3.5"
                        style={{
                          color: activeSpec.tier === 'strong' ? '#fb7185' : '#22d3ee',
                        }}
                      />
                      <span
                        className={
                          activeSpec.tier === 'strong' ? 'text-rose-300' : 'text-cyan-300'
                        }
                      >
                        {activeSpec.tier === 'strong' ? 'Strong' : 'Fast'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="rounded-xl bg-white/[0.04] px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
                    <span>Live Activity</span>
                    <span className="truncate text-zinc-300">{activeWorker.department}</span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[#f4f4f5]">
                    {activeWorker.activityLabel}
                  </p>
                </div>

                <div className="rounded-xl bg-white/[0.04] px-3 py-2.5">
                  <div className="flex items-center gap-1.5 text-xs text-zinc-400">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                    <span>IAM Capability Scope</span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-300">
                    {activeSpec.iamSummary} (Default-deny IAM)
                  </p>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onLaunchConsole?.()}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#f4f4f5] px-4 py-2.5 text-xs font-semibold text-zinc-950 transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white"
            >
              Inspect Worker in Live Studio
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </aside>
        </div>

        {/* 8 Worker Quick-Jump Chips */}
        <div className="landing-glass-bar px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs font-medium text-zinc-400">
              Quick-Jump
            </span>
            {CORE_WORKER_SPECS.map((spec) => {
              const deskId = DESK_BY_SLUG[spec.slug] ?? 'desk';
              const shortDesk = deskId.replace('desk-', '');
              const isSelected = effectiveSelectedSlug === spec.slug;
              const avatar = avatarSrcForRole(spec.role);

              return (
                <button
                  key={spec.slug}
                  type="button"
                  onClick={() => handleSelectWorkerChip(spec.slug)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] ${
                    isSelected
                      ? 'bg-white/[0.16] text-[#f4f4f5]'
                      : 'bg-white/[0.04] text-zinc-300 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/[0.1] [@media(hover:hover)_and_(pointer:fine)]:hover:text-[#f4f4f5]'
                  }`}
                >
                  {avatar ? (
                    <img
                      src={avatar}
                      alt=""
                      className="h-4 w-4 rounded-full object-cover"
                    />
                  ) : (
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: spec.accentHex }}
                    />
                  )}
                  <span>{spec.displayName}</span>
                  <span className="tabular-nums text-zinc-400">{shortDesk}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
