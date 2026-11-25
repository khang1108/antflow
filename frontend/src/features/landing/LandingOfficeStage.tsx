import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Cpu,
  Eye,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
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
  step: string;
  label: string;
  focusSlug: string;
  accentHex: string;
  glowRgba: string;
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
    department: 'Pod A · Signals',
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
    department: 'Pod A · Triage',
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
    department: 'Pod A · Graphify',
    characterId: 'office-char-02',
    accentHex: '#a855f7',
    iamSummary: 'Security Graphify AST (0 LLM tokens)',
    defaultActivity: '142 AST nodes · 2 decoys pruned · 0 LLM tokens',
  },
  {
    slug: 'arbiter',
    displayName: 'Arbiter',
    role: 'Arbiter',
    initials: 'AR',
    tier: 'fast',
    department: 'Pod A · Policy',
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
    department: 'Pod A · Trust G1–G7',
    characterId: 'office-char-05',
    accentHex: '#fb923c',
    iamSummary: 'Fail-closed G1–G7 Trust Gate & PR',
    defaultActivity: 'G1–G7 PASS · SHA256 approval ready for Draft PR',
  },
  {
    slug: 'red-team-verifier',
    displayName: 'Red Team',
    role: 'Red Team Operator',
    initials: 'RT',
    tier: 'strong',
    department: 'Pod B · Exploit',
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
    department: 'Pod B · Worktree',
    characterId: 'office-char-04',
    accentHex: '#34d399',
    iamSummary: '1 Finding = 1 Isolated Git Worktree',
    defaultActivity: 'Applying atomic saga lock · Oracle GREEN',
  },
  {
    slug: 'containment-officer',
    displayName: 'Shield Officer',
    role: 'Containment Officer',
    initials: 'SO',
    tier: 'fast',
    department: 'Pod B · Shield :4330',
    characterId: 'office-char-07',
    accentHex: '#2dd4bf',
    iamSummary: 'Shield Gateway :4330 block_signature',
    defaultActivity: 'block_signature active · 100% -> 0% attack pass',
  },
];

const MISSION_PRESETS: readonly MissionPreset[] = [
  {
    id: 'signal-intake',
    step: '01',
    label: '01 · Signal Intake',
    focusSlug: 'threat-intel-analyst',
    accentHex: '#22d3ee',
    glowRgba: 'rgba(34, 211, 238, 0.22)',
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
    step: '02',
    label: '02 · AST Graphify',
    focusSlug: 'recon-threat-modeler',
    accentHex: '#a855f7',
    glowRgba: 'rgba(168, 85, 247, 0.22)',
    headline: '142 AST Nodes · 0 LLM Tokens',
    detail:
      'Native TS/Python AST maps ENTRY_*, GUARDED_BY, and SINK_* paths and prunes 2 decoys.',
    overrides: {
      'recon-threat-modeler': {
        status: 'working',
        activity: '142 AST nodes · 2 decoys pruned · 0 LLM tokens',
      },
      'threat-intel-analyst': {
        status: 'completed',
        activity: 'Signal pack handed to Reachability Graph',
      },
    },
  },
  {
    id: 'red-blue-duel',
    step: '03',
    label: '03 · Red ↔ Blue Duel',
    focusSlug: 'red-team-verifier',
    accentHex: '#fb7185',
    glowRgba: 'rgba(251, 113, 133, 0.24)',
    headline: 'Docker --network=none RED → Worktree GREEN',
    detail:
      'Red Team proves exploitability in isolated Docker; Blue Team patches in a clean 1-finding worktree.',
    overrides: {
      'red-team-verifier': {
        status: 'collaborating',
        activity: 'Docker --network=none PoC RED -> verifying fix',
      },
      'patch-engineer': {
        status: 'collaborating',
        activity: 'Isolated worktree fix GREEN · 42/42 tests PASS',
      },
    },
  },
  {
    id: 'shield-gateway',
    step: '04',
    label: '04 · Shield :4330',
    focusSlug: 'containment-officer',
    accentHex: '#2dd4bf',
    glowRgba: 'rgba(45, 212, 191, 0.24)',
    headline: 'Human-Approved block_signature Active',
    detail:
      'Containment Officer & Arbiter arm Shield :4330 rule, dropping exploit pass rate from 100% to 0%.',
    overrides: {
      'containment-officer': {
        status: 'working',
        activity: 'Human-approved block_signature active · 100% -> 0% attack pass',
      },
      arbiter: {
        status: 'collaborating',
        activity: 'Attested gateway_containment approval (24h TTL)',
      },
    },
  },
  {
    id: 'trust-draft-pr',
    step: '05',
    label: '05 · 7-Gate & Draft PR',
    focusSlug: 'security-gatekeeper',
    accentHex: '#fb923c',
    glowRgba: 'rgba(251, 146, 60, 0.24)',
    headline: 'G1–G7 PASS · 1 Finding = 1 Draft PR',
    detail:
      'Fail-closed Gatekeeper verifies held-out variants; SHA256 approval opens Draft PR #148 + TT-77 report.',
    overrides: {
      'security-gatekeeper': {
        status: 'completed',
        activity: 'G1–G7 PASS · SHA256 human approval ready for Draft PR',
      },
      'patch-engineer': {
        status: 'completed',
        activity: 'Worktree diffSha256 sealed · Draft PR #148',
      },
    },
  },
];

const STATUS_BADGE_STYLES: Record<
  WorkerStatus,
  { label: string; color: string; bg: string; border: string }
> = {
  working: {
    label: 'WORKING',
    color: '#67e8f9',
    bg: 'rgba(34, 211, 238, 0.14)',
    border: 'rgba(34, 211, 238, 0.45)',
  },
  collaborating: {
    label: 'COLLABORATING',
    color: '#c4b5fd',
    bg: 'rgba(168, 85, 247, 0.16)',
    border: 'rgba(168, 85, 247, 0.45)',
  },
  completed: {
    label: 'VERIFIED',
    color: '#6ee7b7',
    bg: 'rgba(52, 211, 153, 0.16)',
    border: 'rgba(52, 211, 153, 0.45)',
  },
  waiting: {
    label: 'AWAITING GATE',
    color: '#fcd34d',
    bg: 'rgba(251, 191, 36, 0.14)',
    border: 'rgba(251, 191, 36, 0.45)',
  },
  idle: {
    label: 'STANDBY',
    color: '#cbd5e1',
    bg: 'rgba(148, 163, 184, 0.12)',
    border: 'rgba(148, 163, 184, 0.35)',
  },
  meeting: {
    label: 'SYNCING',
    color: '#93c5fd',
    bg: 'rgba(59, 130, 246, 0.14)',
    border: 'rgba(59, 130, 246, 0.4)',
  },
  error: {
    label: 'ALERT',
    color: '#fda4af',
    bg: 'rgba(251, 113, 133, 0.16)',
    border: 'rgba(251, 113, 133, 0.45)',
  },
  offline: {
    label: 'OFFLINE',
    color: '#94a3b8',
    bg: 'rgba(100, 116, 139, 0.12)',
    border: 'rgba(100, 116, 139, 0.3)',
  },
  unknown: {
    label: 'READY',
    color: '#94a3b8',
    bg: 'rgba(100, 116, 139, 0.12)',
    border: 'rgba(100, 116, 139, 0.3)',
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
      const deskAnchorId = DESK_BY_SLUG[spec.slug] ?? `desk-a-0${index + 1}`;
      const seatAnchorId = deskAnchorId.replace('desk-', 'seat-');
      const override = activePreset?.overrides[spec.slug];
      const status: WorkerStatus = override?.status ?? 'idle';
      const activityLabel = override?.activity ?? spec.defaultActivity;
      const avatarUrl = avatarSrcForRole(spec.role);

      return {
        workerId: spec.slug,
        displayName: spec.displayName,
        role: spec.role,
        modelLabel: `Bedrock · ${spec.tier.toUpperCase()}`,
        department: spec.department,
        characterId: spec.characterId,
        deskAnchorId,
        seatAnchorId,
        status,
        avatarUrl,
        initials: spec.initials,
        accountableHumanName: 'SecOps Lead',
        activeTaskId: `mission-${activePreset?.id ?? '01'}`,
        activeTaskTitle: activePreset?.headline ?? 'Autonomous Response',
        activeSessionId: 'session-9a2f',
        activityLabel,
        lastUpdatedAt: timestamp,
        recentEvents: [
          {
            id: `ev-${spec.slug}-${activePreset?.id ?? '01'}`,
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
    <section id="office-stage" className="mx-auto max-w-6xl scroll-mt-20 px-6 pb-20">
      <div
        ref={stageContainerRef}
        className="relative overflow-hidden rounded-2xl border bg-[#090b12]/95 shadow-2xl shadow-black/85 backdrop-blur-md transition-[border-color,box-shadow] duration-300"
        style={{
          borderColor: `${stageAccent}44`,
          boxShadow: `0 24px 80px -24px rgba(0, 0, 0, 0.9), 0 0 56px -20px ${activePreset.glowRgba}`,
        }}
      >
        {/* Top ambient spotlight matching active mission */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-44"
          style={{
            background: `radial-gradient(60% 110% at 50% 0%, ${activePreset.glowRgba}, transparent 74%)`,
          }}
        />

        {/* Header bar */}
        <div className="relative flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.07] px-5 py-4">
          <div>
            <div className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-zinc-400">
              <Sparkles className="h-3.5 w-3.5" style={{ color: stageAccent }} />
              <span>3D Virtual Office Stage · 8 Core Digital Workers</span>
            </div>
            <h2 className="mt-1 text-lg font-bold tracking-tight text-white sm:text-xl">
              Live Autonomous Security Floor{' '}
              <span className="font-mono text-sm font-medium text-zinc-400">
                (Pod A Detect · Pod B Red/Blue/Shield)
              </span>
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetOverview}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-zinc-900/90 px-3 py-1.5 text-xs font-medium text-zinc-300 transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] [@media(hover:hover)_and_(pointer:fine)]:hover:border-white/25 [@media(hover:hover)_and_(pointer:fine)]:hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Overview
            </button>
            <button
              type="button"
              onClick={() => setIsAutoTour((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97]"
              style={{
                borderColor: isAutoTour ? `${stageAccent}66` : 'rgba(255,255,255,0.12)',
                backgroundColor: isAutoTour ? `${stageAccent}1c` : 'rgba(24,24,27,0.9)',
                color: isAutoTour ? stageAccent : '#e4e4e7',
              }}
              aria-label={isAutoTour ? 'Pause 3D office auto tour' : 'Start 3D office auto tour'}
            >
              {isAutoTour ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {isAutoTour ? 'Pause Tour' : 'Auto Tour'}
            </button>
          </div>
        </div>

        {/* 5 Interactive Mission Camera Presets */}
        <div
          className="relative grid grid-cols-1 gap-1.5 border-b border-white/[0.07] bg-[#0b0d15] p-2.5 sm:grid-cols-2 lg:grid-cols-5"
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
                style={
                  isActive
                    ? {
                        borderColor: `${preset.accentHex}70`,
                        backgroundColor: `${preset.accentHex}18`,
                        boxShadow: `0 0 22px -10px ${preset.accentHex}`,
                      }
                    : undefined
                }
                className={`flex flex-col justify-between rounded-xl border px-3 py-2 text-left transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] ${
                  isActive
                    ? 'text-white'
                    : 'border-white/[0.06] bg-white/[0.02] text-zinc-400 [@media(hover:hover)_and_(pointer:fine)]:hover:border-white/[0.14] [@media(hover:hover)_and_(pointer:fine)]:hover:text-zinc-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="font-mono text-[11px] font-semibold"
                    style={{ color: isActive ? preset.accentHex : '#a1a1aa' }}
                  >
                    {preset.label}
                  </span>
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{
                      backgroundColor: isActive ? preset.accentHex : 'rgba(255,255,255,0.16)',
                    }}
                  />
                </div>
                <span className="mt-1 truncate text-[11px] text-zinc-400">
                  {preset.headline}
                </span>
              </button>
            );
          })}
        </div>

        {/* 3D Isometric Office + Right-Side Neon Telemetry Card */}
        <div className="relative grid divide-y divide-white/[0.07] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          {/* 3D Isometric Viewport */}
          <div className="relative h-[420px] bg-[#0a101e] sm:h-[490px] lg:col-span-8">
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
              <div
                className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center"
                style={{
                  backgroundImage:
                    'linear-gradient(rgba(34,211,238,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(34,211,238,0.06) 1px, transparent 1px)',
                  backgroundSize: '28px 28px',
                }}
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-full border border-cyan-400/30 bg-cyan-400/10 text-cyan-300">
                  <Eye className="h-5 w-5" />
                </div>
                <div className="font-mono text-xs font-semibold text-zinc-200">
                  Cyber-Blueprint Standby · WebGL Context Guard Active
                </div>
                <p className="max-w-sm text-xs text-zinc-400">
                  3D Isometric Office renders automatically when scrolled into view.
                </p>
              </div>
            )}

            {/* Top-left floating mission overlay */}
            <div className="pointer-events-none absolute top-3 left-3 right-3 z-10 flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex max-w-full items-center gap-2 rounded-lg border border-white/[0.1] bg-[#0a101e]/90 px-3 py-1.5 backdrop-blur-md">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: stageAccent }}
                />
                <span className="truncate font-mono text-[11px] font-semibold text-white">
                  {activePreset.label}
                </span>
                <span className="hidden truncate text-[11px] text-zinc-400 sm:inline">
                  — {activePreset.detail}
                </span>
              </div>

              <span className="hidden rounded-md border border-white/[0.08] bg-[#0a101e]/85 px-2 py-1 font-mono text-[10px] text-zinc-400 backdrop-blur sm:inline-block">
                Click any agent or chip to focus desk
              </span>
            </div>
          </div>

          {/* Right-side Neon Worker Telemetry Card */}
          <aside className="flex flex-col justify-between bg-[#0c0e17] p-5 lg:col-span-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-500">
                  Worker Telemetry
                </span>
                <span
                  className="inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[10px] font-semibold"
                  style={{
                    color: statusMeta.color,
                    backgroundColor: statusMeta.bg,
                    borderColor: statusMeta.border,
                  }}
                >
                  {statusMeta.label}
                </span>
              </div>

              {/* Avatar + Identity */}
              <div
                className="mt-4 flex items-center gap-3.5 rounded-xl border p-3.5"
                style={{
                  borderColor: `${activeSpec.accentHex}44`,
                  background: `linear-gradient(135deg, ${activeSpec.accentHex}14 0%, rgba(16,18,28,0.95) 70%)`,
                }}
              >
                <div
                  className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 bg-[#090b12]"
                  style={{
                    borderColor: activeSpec.accentHex,
                    boxShadow: `0 0 22px -6px ${activeSpec.accentHex}`,
                  }}
                >
                  {activeWorker.avatarUrl ? (
                    <img
                      src={activeWorker.avatarUrl}
                      alt={activeWorker.displayName}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="font-mono text-sm font-bold text-white">
                      {activeWorker.initials}
                    </span>
                  )}
                </div>

                <div className="min-w-0">
                  <div className="truncate text-base font-bold text-white">
                    {activeWorker.displayName}
                  </div>
                  <span
                    className="mt-1 inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold"
                    style={{
                      borderColor: `${activeSpec.accentHex}55`,
                      backgroundColor: `${activeSpec.accentHex}1a`,
                      color: activeSpec.accentHex,
                    }}
                  >
                    {activeWorker.role}
                  </span>
                </div>
              </div>

              {/* Telemetry Key-Values */}
              <div className="mt-4 space-y-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-lg border border-white/[0.07] bg-[#121522] px-3 py-2">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                      Desk Anchor
                    </div>
                    <div className="mt-0.5 font-mono text-xs font-semibold text-zinc-100">
                      {activeWorker.deskAnchorId}
                    </div>
                  </div>

                  <div className="rounded-lg border border-white/[0.07] bg-[#121522] px-3 py-2">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                      Model Tier
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 font-mono text-xs font-semibold">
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
                        {activeSpec.tier.toUpperCase()}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-white/[0.07] bg-[#121522] px-3 py-2.5">
                  <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-zinc-500">
                    <span>Live Activity</span>
                    <span className="font-mono text-zinc-400">{activeWorker.department}</span>
                  </div>
                  <p className="mt-1 font-mono text-xs leading-relaxed text-zinc-100">
                    {activeWorker.activityLabel}
                  </p>
                </div>

                <div className="rounded-lg border border-white/[0.07] bg-[#121522] px-3 py-2.5">
                  <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-zinc-500">
                    <ShieldCheck className="h-3 w-3 text-emerald-400" />
                    <span>IAM Capability Scope</span>
                  </div>
                  <p className="mt-1 text-xs text-zinc-300">
                    {activeSpec.iamSummary} · Default-deny IAM
                  </p>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onLaunchConsole?.()}
              className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold text-black transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] [@media(hover:hover)_and_(pointer:fine)]:hover:-translate-y-0.5"
              style={{
                background: `linear-gradient(90deg, ${activeSpec.accentHex}, #ffffff)`,
              }}
            >
              Inspect Worker in Live Studio
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </aside>
        </div>

        {/* 8 Worker Quick-Jump Chips */}
        <div className="relative border-t border-white/[0.07] bg-[#080a10] px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 font-mono text-[10px] uppercase tracking-wider text-zinc-500">
              Quick-Jump:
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
                  style={
                    isSelected
                      ? {
                          borderColor: `${spec.accentHex}88`,
                          backgroundColor: `${spec.accentHex}1f`,
                          color: '#ffffff',
                        }
                      : undefined
                  }
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] ${
                    isSelected
                      ? 'shadow-sm'
                      : 'border-white/[0.08] bg-white/[0.03] text-zinc-300 [@media(hover:hover)_and_(pointer:fine)]:hover:border-white/[0.2] [@media(hover:hover)_and_(pointer:fine)]:hover:text-white'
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
                  <span className="font-mono text-[10px] text-zinc-500">{shortDesk}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
