import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Eye, Minus, Plus, RotateCcw } from 'lucide-react';
import {
  OfficeViewport3D,
  type OfficeViewportHandle,
} from '@/features/office/components/OfficeViewport3D';
import type { OfficeWorker, WorkerStatus } from '@/features/office/model/types';
import { DESK_BY_SLUG } from '@/features/office/state/placements';
import { avatarSrcForRole } from '@/shared/assets/workerAvatars';

export type LandingOfficeLocale = 'en' | 'vi';

export interface LandingOfficeStageProps {
  locale?: LandingOfficeLocale;
  focusedWorkerSlug?: string | null;
  focusRequestNonce?: number;
  onSelectWorkerSlug?: (slug: string | null) => void;
  onLaunchConsole?: () => void;
}

type LocalizedText = Record<LandingOfficeLocale, string>;

interface CoreWorkerSpec {
  slug: string;
  displayName: LocalizedText;
  role: string;
  roleLabel: LocalizedText;
  initials: string;
  tier: 'fast' | 'strong';
  department: LocalizedText;
  characterId: string;
  defaultActivity: LocalizedText;
}

interface MissionPreset {
  id: string;
  stepNumber: string;
  label: LocalizedText;
  focusSlug: string;
  headline: LocalizedText;
  keywords: Record<LandingOfficeLocale, readonly [string, string, string]>;
  overrides: Partial<
    Record<string, { status: WorkerStatus; activity: LocalizedText }>
  >;
}

const STAGE_COPY: Record<
  LandingOfficeLocale,
  {
    eyebrow: string;
    heading: string;
    beatsAriaLabel: string;
    standbyTitle: string;
    standbyBody: string;
    zoomIn: string;
    zoomOut: string;
    overview: string;
    overviewTooltip: string;
    openStudio: string;
    dockAriaLabel: string;
    focusActionPrefix: string;
    focusedOnLabel: string;
    manualModeTag: string;
    scrollSyncTag: string;
    bedRockStrong: string;
    bedRockFast: string;
    accountableLead: string;
  }
> = {
  en: {
    eyebrow: 'ACT 02 · 3D FLOOR',
    heading: 'Watch Your AI Team',
    beatsAriaLabel: '3D studio mission story beats',
    standbyTitle: '3D Studio Standby',
    standbyBody: 'Renders automatically on scroll.',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    overview: 'Overview',
    overviewTooltip: 'Reset isometric overview',
    openStudio: 'Open in Studio',
    dockAriaLabel: 'Select 3D security specialist',
    focusActionPrefix: 'Focus',
    focusedOnLabel: 'Specialist',
    manualModeTag: 'Manual Focus',
    scrollSyncTag: 'Scroll Sync',
    bedRockStrong: 'Bedrock | Strong',
    bedRockFast: 'Bedrock | Fast',
    accountableLead: 'SecOps Lead',
  },
  vi: {
    eyebrow: 'HỒI 02 · SÀN 3D',
    heading: 'Sàn Tác Chiến AI 3D',
    beatsAriaLabel: 'Các nhịp nhiệm vụ trong sàn 3D',
    standbyTitle: 'Sàn 3D Đang Chờ',
    standbyBody: 'Tự khởi tạo khi cuộn tới.',
    zoomIn: 'Phóng to',
    zoomOut: 'Thu nhỏ',
    overview: 'Toàn cảnh',
    overviewTooltip: 'Đưa góc nhìn về toàn cảnh',
    openStudio: 'Mở Studio',
    dockAriaLabel: 'Chọn chuyên gia bảo mật 3D',
    focusActionPrefix: 'Xem',
    focusedOnLabel: 'Chuyên gia',
    manualModeTag: 'Chọn Thủ Công',
    scrollSyncTag: 'Theo Nhịp Cuộn',
    bedRockStrong: 'Bedrock | Mạnh',
    bedRockFast: 'Bedrock | Nhanh',
    accountableLead: 'Trưởng Nhóm SecOps',
  },
};

const CORE_WORKER_SPECS: readonly CoreWorkerSpec[] = [
  {
    slug: 'threat-intel-analyst',
    displayName: { en: 'Signal Watcher', vi: 'Theo Dõi Tín Hiệu' },
    role: 'Threat Intel Analyst',
    roleLabel: { en: 'Threat Intel Analyst', vi: 'Phân Tích Tín Hiệu' },
    initials: 'SW',
    tier: 'fast',
    department: { en: 'Early Detection', vi: 'Phát Hiện Sớm' },
    characterId: 'office-char-06',
    defaultActivity: {
      en: 'OSV + traffic intake',
      vi: 'Thu nhận OSV + traffic',
    },
  },
  {
    slug: 'triage-hunt-analyst',
    displayName: { en: 'Noise Filter', vi: 'Bộ Lọc Nhiễu' },
    role: 'Triage & Hunt Analyst',
    roleLabel: { en: 'Triage & Hunt Analyst', vi: 'Phân Loại & Lọc Nhiễu' },
    initials: 'NF',
    tier: 'fast',
    department: { en: 'Noise Filtering', vi: 'Lọc Báo Động Giả' },
    characterId: 'office-char-08',
    defaultActivity: {
      en: 'Dedup alerts & anomalies',
      vi: 'Gom trùng & lọc nhiễu',
    },
  },
  {
    slug: 'recon-threat-modeler',
    displayName: { en: 'Path Mapper', vi: 'Định Tuyến Mã' },
    role: 'Recon & Threat Modeler',
    roleLabel: { en: 'Recon & Threat Modeler', vi: 'Lập Bản Đồ Bề Mặt' },
    initials: 'PM',
    tier: 'fast',
    department: { en: 'Code Mapping', vi: 'Đồ Thị Mã Nguồn' },
    characterId: 'office-char-02',
    defaultActivity: {
      en: '0-token AST pathing',
      vi: 'Đồ thị AST 0 token',
    },
  },
  {
    slug: 'arbiter',
    displayName: { en: 'Policy Guard', vi: 'Bảo Vệ Chính Sách' },
    role: 'Arbiter',
    roleLabel: { en: 'Arbiter', vi: 'Trọng Tài Chính Sách' },
    initials: 'PG',
    tier: 'fast',
    department: { en: 'Change Guard', vi: 'Kiểm Soát Giới Hạn' },
    characterId: 'office-char-09',
    defaultActivity: {
      en: 'Held-out evaluation',
      vi: 'Chấm điểm held-out',
    },
  },
  {
    slug: 'security-gatekeeper',
    displayName: { en: 'Release Gate', vi: 'Cổng Phát Hành' },
    role: 'Security Gatekeeper',
    roleLabel: { en: 'Security Gatekeeper', vi: 'Kiểm Duyệt Phát Hành' },
    initials: 'RG',
    tier: 'fast',
    department: { en: 'Release Check', vi: 'Kiểm Tra Trước Gộp' },
    characterId: 'office-char-05',
    defaultActivity: {
      en: 'Trust Gate G1-G7',
      vi: 'Cổng tin cậy G1-G7',
    },
  },
  {
    slug: 'red-team-verifier',
    displayName: { en: 'Attack Prover', vi: 'Kiểm Định Tấn Công' },
    role: 'Red Team Operator',
    roleLabel: { en: 'Red Team Operator', vi: 'Chuyên Gia Tấn Công' },
    initials: 'AP',
    tier: 'strong',
    department: { en: 'Bug Proof', vi: 'Chứng Minh Lỗ Hổng' },
    characterId: 'office-char-03',
    defaultActivity: {
      en: '--network=none PoC',
      vi: 'PoC Docker cô lập',
    },
  },
  {
    slug: 'patch-engineer',
    displayName: { en: 'Fix Builder', vi: 'Kỹ Sư Vá Lỗi' },
    role: 'Blue Team Engineer',
    roleLabel: { en: 'Blue Team Engineer', vi: 'Kỹ Sư Phòng Thủ' },
    initials: 'FB',
    tier: 'strong',
    department: { en: 'Fix & Test', vi: 'Vá Mã & Chạy Test' },
    characterId: 'office-char-04',
    defaultActivity: {
      en: 'Worktree patch + test',
      vi: 'Vá & test cô lập',
    },
  },
  {
    slug: 'containment-officer',
    displayName: { en: 'Live Shield', vi: 'Lá Chắn Trực Tiếp' },
    role: 'Containment Officer',
    roleLabel: { en: 'Containment Officer', vi: 'Điều Phối Lá Chắn' },
    initials: 'LS',
    tier: 'fast',
    department: { en: 'Attack Blocking', vi: 'Chặn Khai Thác' },
    characterId: 'office-char-07',
    defaultActivity: {
      en: 'Shield :4330 blocking',
      vi: 'Chặn nóng :4330',
    },
  },
];

const MISSION_PRESETS: readonly MissionPreset[] = [
  {
    id: 'filter-noise',
    stepNumber: '01',
    label: { en: 'Noise Filter', vi: 'Lọc Nhiễu' },
    focusSlug: 'triage-hunt-analyst',
    headline: {
      en: 'False Alarms Pruned',
      vi: 'Loại Cảnh Báo Nhiễu',
    },
    keywords: {
      en: ['Dedup Alerts', 'AST Reachability', 'Decoys Pruned'],
      vi: ['Gom Trùng Lặp', 'Đường Tới Sink', 'Loại Mồi Nhử'],
    },
    overrides: {
      'threat-intel-analyst': {
        status: 'working',
        activity: {
          en: 'Correlating CVE + traffic',
          vi: 'Khớp CVE + lưu lượng',
        },
      },
      'triage-hunt-analyst': {
        status: 'collaborating',
        activity: {
          en: 'Deduplicating noise',
          vi: 'Loại cảnh báo giả',
        },
      },
      'recon-threat-modeler': {
        status: 'working',
        activity: {
          en: 'Pruning guarded routes',
          vi: 'Loại nhánh có guard',
        },
      },
    },
  },
  {
    id: 'block-attacks',
    stepNumber: '02',
    label: { en: 'Live Shield', vi: 'Lá Chắn Sống' },
    focusSlug: 'containment-officer',
    headline: {
      en: 'Live Attacks Shielded',
      vi: 'Chặn Tức Thì :4330',
    },
    keywords: {
      en: ['Shield :4330', '24h TTL', 'Human Sign-Off'],
      vi: ['Shield :4330', 'TTL 24 Giờ', 'Người Phê Duyệt'],
    },
    overrides: {
      'containment-officer': {
        status: 'working',
        activity: {
          en: 'Shield :4330 active',
          vi: 'Bật chặn :4330',
        },
      },
      arbiter: {
        status: 'collaborating',
        activity: {
          en: 'Rule TTL bounded',
          vi: 'Giới hạn TTL luật',
        },
      },
    },
  },
  {
    id: 'verify-fixes',
    stepNumber: '03',
    label: { en: 'Verify Fix', vi: 'Kiểm Chứng Vá' },
    focusSlug: 'patch-engineer',
    headline: {
      en: 'Fixes Proven Safe',
      vi: 'Vá Cô Lập An Toàn',
    },
    keywords: {
      en: ['Red vs Blue', 'Isolated Worktree', 'Tests Green'],
      vi: ['Đối Kháng Red-Blue', 'Worktree Riêng', 'Giữ Test Xanh'],
    },
    overrides: {
      'red-team-verifier': {
        status: 'collaborating',
        activity: {
          en: 'PoC blocked (GREEN)',
          vi: 'Chặn PoC (GREEN)',
        },
      },
      'patch-engineer': {
        status: 'collaborating',
        activity: {
          en: 'Worktree patch + test',
          vi: 'Vá & test cô lập',
        },
      },
    },
  },
  {
    id: 'ready-approval',
    stepNumber: '04',
    label: { en: 'Draft PR', vi: 'Sẵn Sàng PR' },
    focusSlug: 'security-gatekeeper',
    headline: {
      en: 'Ready for Sign-Off',
      vi: 'Chờ Ký Draft PR',
    },
    keywords: {
      en: ['7/7 Gates', 'SHA-256 Lock', '1 Draft PR'],
      vi: ['Đạt 7/7 Cổng', 'Khóa SHA-256', '1 Draft PR'],
    },
    overrides: {
      'security-gatekeeper': {
        status: 'completed',
        activity: {
          en: '7/7 Gates + SHA-256',
          vi: 'Đạt 7/7 + SHA-256',
        },
      },
      'patch-engineer': {
        status: 'completed',
        activity: {
          en: 'Draft PR ready',
          vi: 'Draft PR sẵn sàng',
        },
      },
    },
  },
];

const STATUS_META: Record<
  WorkerStatus,
  { label: LocalizedText; color: string }
> = {
  working: {
    label: { en: 'Working', vi: 'Đang xử lý' },
    color: '#fb923c',
  },
  collaborating: {
    label: { en: 'Collaborating', vi: 'Đang phối hợp' },
    color: '#38bdf8',
  },
  completed: {
    label: { en: 'Verified', vi: 'Đã kiểm chứng' },
    color: '#34d399',
  },
  waiting: {
    label: { en: 'Awaiting Gate', vi: 'Chờ phê duyệt' },
    color: '#fbbf24',
  },
  idle: {
    label: { en: 'Standby', vi: 'Sẵn sàng' },
    color: '#a1a1aa',
  },
  meeting: {
    label: { en: 'Syncing', vi: 'Đang đồng bộ' },
    color: '#93c5fd',
  },
  error: {
    label: { en: 'Alert', vi: 'Cảnh báo' },
    color: '#fb7185',
  },
  offline: {
    label: { en: 'Offline', vi: 'Ngoại tuyến' },
    color: '#71717a',
  },
  unknown: {
    label: { en: 'Ready', vi: 'Sẵn sàng' },
    color: '#a1a1aa',
  },
};

function findPresetIndexForSlug(slug: string): number {
  return MISSION_PRESETS.findIndex((preset) => preset.focusSlug === slug);
}

function getClockMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export function LandingOfficeStage({
  locale = 'en',
  focusedWorkerSlug = null,
  focusRequestNonce = 0,
  onSelectWorkerSlug,
  onLaunchConsole,
}: LandingOfficeStageProps) {
  const copy = STAGE_COPY[locale];
  const stageContainerRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<OfficeViewportHandle | null>(null);
  const beatRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const lastScrollBeatRef = useRef<number>(0);
  const manualOverrideRef = useRef<boolean>(false);
  const programmaticTargetRef = useRef<{ idx: number; expiresAt: number } | null>(
    null,
  );
  const externalFocusLockUntilRef = useRef<number>(0);
  const emittedSlugRef = useRef<string | null>(null);

  const [reducedMotion, setReducedMotion] = useState(() => {
    if (
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return;
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = (event: MediaQueryListEvent) => {
      setReducedMotion(event.matches);
    };
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  const [isNearViewport, setIsNearViewport] = useState(
    () => typeof window !== 'undefined' && !('IntersectionObserver' in window),
  );
  const [activePresetIdx, setActivePresetIdx] = useState(0);
  const [localSelectedSlug, setLocalSelectedSlug] = useState<string | null>(
    MISSION_PRESETS[0]?.focusSlug ?? 'triage-hunt-analyst',
  );
  const [hoveredSlug, setHoveredSlug] = useState<string | null>(null);

  const emitSelectSlug = useCallback(
    (slug: string | null) => {
      emittedSlugRef.current = slug;
      onSelectWorkerSlug?.(slug);
    },
    [onSelectWorkerSlug],
  );

  const computeClosestBeatIndex = useCallback((): number => {
    if (typeof window === 'undefined') return lastScrollBeatRef.current;
    const targetY = window.innerHeight * 0.45;
    let closestIdx = lastScrollBeatRef.current;
    let minDist = Number.POSITIVE_INFINITY;

    for (let i = 0; i < MISSION_PRESETS.length; i += 1) {
      const el = beatRefs.current[i];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      const centerY = rect.top + rect.height / 2;
      const dist = Math.abs(centerY - targetY);
      if (dist < minDist) {
        minDist = dist;
        closestIdx = i;
      }
    }

    return closestIdx;
  }, []);

  // Sync external focus requests cleanly without calling setState inside useEffect.
  const focusRequestKey = `${focusedWorkerSlug ?? ''}:${focusRequestNonce}`;
  const [lastFocusRequestKey, setLastFocusRequestKey] = useState<string>(
    focusRequestKey,
  );
  if (focusRequestKey !== lastFocusRequestKey) {
    setLastFocusRequestKey(focusRequestKey);
    if (focusedWorkerSlug) {
      setLocalSelectedSlug(focusedWorkerSlug);
      const matchedPreset = findPresetIndexForSlug(focusedWorkerSlug);
      if (matchedPreset >= 0) {
        setActivePresetIdx(matchedPreset);
      }
    }
  }

  useEffect(() => {
    if (!focusedWorkerSlug) return;
    if (focusRequestNonce === 0 && focusedWorkerSlug === emittedSlugRef.current) {
      return;
    }
    emittedSlugRef.current = focusedWorkerSlug;
    manualOverrideRef.current = true;
    programmaticTargetRef.current = null;
    lastScrollBeatRef.current = computeClosestBeatIndex();
    externalFocusLockUntilRef.current = getClockMs() + 3500;
  }, [focusedWorkerSlug, focusRequestNonce, computeClosestBeatIndex]);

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
      { rootMargin: '350px' },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Scroll-driven beat selection throttled with rAF (only updates state on discrete beat changes).
  useEffect(() => {
    if (typeof window === 'undefined') return;

    let rafId = 0;

    const evaluateClosestBeat = () => {
      rafId = 0;
      const closestIdx = computeClosestBeatIndex();
      const now = getClockMs();

      // Hold external Act 4 focus lock while parent smoothly scrolls up to #office-stage.
      if (now < externalFocusLockUntilRef.current) {
        lastScrollBeatRef.current = closestIdx;
        return;
      }

      // Guard programmatic smooth-scroll triggered by clicking a story beat card.
      const progTarget = programmaticTargetRef.current;
      if (progTarget) {
        if (closestIdx === progTarget.idx || now >= progTarget.expiresAt) {
          programmaticTargetRef.current = null;
          lastScrollBeatRef.current = closestIdx;
        } else {
          return;
        }
      }

      if (closestIdx === lastScrollBeatRef.current) {
        return;
      }

      lastScrollBeatRef.current = closestIdx;
      manualOverrideRef.current = false;

      const nextPreset = MISSION_PRESETS[closestIdx];
      if (!nextPreset) return;

      setActivePresetIdx((prev) => (prev === closestIdx ? prev : closestIdx));
      setLocalSelectedSlug((prev) =>
        prev === nextPreset.focusSlug ? prev : nextPreset.focusSlug,
      );
      emitSelectSlug(nextPreset.focusSlug);
    };

    const scheduleEval = () => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(evaluateClosestBeat);
    };

    const handleScrollEnd = () => {
      if (externalFocusLockUntilRef.current > 0) {
        externalFocusLockUntilRef.current = 0;
        lastScrollBeatRef.current = computeClosestBeatIndex();
      }
    };

    const cancelProgrammaticOnUserScroll = () => {
      programmaticTargetRef.current = null;
      externalFocusLockUntilRef.current = 0;
    };

    window.addEventListener('scroll', scheduleEval, { passive: true });
    window.addEventListener('scrollend', handleScrollEnd, { passive: true });
    window.addEventListener('resize', scheduleEval, { passive: true });
    window.addEventListener('wheel', cancelProgrammaticOnUserScroll, {
      passive: true,
    });
    window.addEventListener('touchstart', cancelProgrammaticOnUserScroll, {
      passive: true,
    });

    return () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener('scroll', scheduleEval);
      window.removeEventListener('scrollend', handleScrollEnd);
      window.removeEventListener('resize', scheduleEval);
      window.removeEventListener('wheel', cancelProgrammaticOnUserScroll);
      window.removeEventListener('touchstart', cancelProgrammaticOnUserScroll);
    };
  }, [emitSelectSlug, computeClosestBeatIndex]);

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

  const specBySlug = useMemo(() => {
    const map = new Map<string, CoreWorkerSpec>();
    for (const spec of CORE_WORKER_SPECS) {
      map.set(spec.slug, spec);
    }
    return map;
  }, []);

  const workers: OfficeWorker[] = useMemo(() => {
    const timestamp = '2026-11-25T15:00:00.000Z';
    return CORE_WORKER_SPECS.map((spec, index) => {
      const deskAnchorId = DESK_BY_SLUG[spec.slug] ?? `desk-a-${index + 1}`;
      const seatAnchorId = deskAnchorId.replace('desk-', 'seat-');
      const override = activePreset?.overrides[spec.slug];
      const status: WorkerStatus = override?.status ?? 'idle';
      const activityLabel = override
        ? override.activity[locale]
        : spec.defaultActivity[locale];
      const avatarUrl = avatarSrcForRole(spec.role);
      const displayName = spec.displayName[locale];

      return {
        workerId: spec.slug,
        displayName,
        // Keep canonical English role for OfficeViewport3D red-team nameplate detection.
        role: spec.role,
        modelLabel:
          spec.tier === 'strong' ? copy.bedRockStrong : copy.bedRockFast,
        department: spec.department[locale],
        characterId: spec.characterId,
        deskAnchorId,
        seatAnchorId,
        status,
        avatarUrl,
        initials: spec.initials,
        accountableHumanName: copy.accountableLead,
        activeTaskId: `mission-${activePreset?.id ?? 'filter-noise'}`,
        activeTaskTitle: activePreset?.headline[locale] ?? copy.heading,
        activeSessionId: 'session-9a2f',
        activityLabel,
        lastUpdatedAt: timestamp,
        recentEvents: [
          {
            id: `ev-${spec.slug}-${activePreset?.id ?? 'filter-noise'}`,
            timestamp,
            workerId: spec.slug,
            workerName: displayName,
            status,
            summary: activityLabel,
            source: 'studio',
          },
        ],
      };
    });
  }, [
    activePreset,
    copy.accountableLead,
    copy.bedRockFast,
    copy.bedRockStrong,
    copy.heading,
    locale,
  ]);

  const telemetrySlug =
    effectiveSelectedSlug ?? activePreset?.focusSlug ?? 'triage-hunt-analyst';
  const activeWorker =
    workers.find((w) => w.workerId === telemetrySlug) ?? workers[0];
  const activeSpec = specBySlug.get(activeWorker?.workerId ?? '');

  const handleSelectBeat = useCallback(
    (index: number) => {
      const preset = MISSION_PRESETS[index];
      if (!preset) return;
      externalFocusLockUntilRef.current = 0;
      manualOverrideRef.current = true;
      lastScrollBeatRef.current = index;
      programmaticTargetRef.current = {
        idx: index,
        expiresAt: getClockMs() + 900,
      };
      setActivePresetIdx(index);
      setLocalSelectedSlug(preset.focusSlug);
      viewportRef.current?.focusWorker(preset.focusSlug);
      emitSelectSlug(preset.focusSlug);

      const beatEl = beatRefs.current[index];
      if (beatEl && typeof beatEl.scrollIntoView === 'function') {
        beatEl.scrollIntoView({
          behavior: reducedMotion ? 'auto' : 'smooth',
          block: 'center',
        });
      }
    },
    [emitSelectSlug, reducedMotion],
  );

  const handleSelectWorkerChip = useCallback(
    (slug: string) => {
      programmaticTargetRef.current = null;
      externalFocusLockUntilRef.current = 0;
      manualOverrideRef.current = true;
      setLocalSelectedSlug(slug);
      const matchedPreset = findPresetIndexForSlug(slug);
      if (matchedPreset >= 0) {
        setActivePresetIdx(matchedPreset);
      }
      viewportRef.current?.focusWorker(slug);
      emitSelectSlug(slug);
    },
    [emitSelectSlug],
  );

  const handleViewportSelectWorker = useCallback(
    (workerId: string | null) => {
      programmaticTargetRef.current = null;
      externalFocusLockUntilRef.current = 0;
      manualOverrideRef.current = true;
      setLocalSelectedSlug(workerId);
      if (workerId) {
        const matchedPreset = findPresetIndexForSlug(workerId);
        if (matchedPreset >= 0) {
          setActivePresetIdx(matchedPreset);
        }
        viewportRef.current?.focusWorker(workerId);
      }
      emitSelectSlug(workerId);
    },
    [emitSelectSlug],
  );

  const handleResetOverview = useCallback(() => {
    programmaticTargetRef.current = null;
    externalFocusLockUntilRef.current = 0;
    manualOverrideRef.current = true;
    setLocalSelectedSlug(null);
    emitSelectSlug(null);
    viewportRef.current?.resetOverview();
  }, [emitSelectSlug]);

  if (!activePreset || !activeWorker) return null;

  const statusMeta = STATUS_META[activeWorker.status];
  const liveDotColor =
    activeWorker.status === 'completed' ? '#34d399' : '#fb923c';

  return (
    <div ref={stageContainerRef} className="relative w-full lg:min-h-[340svh]">
      {/* Sticky Full-Bleed 3D Stage */}
      <div className="sticky top-0 z-10 h-[62svh] w-full overflow-hidden bg-[#09090b] lg:h-[100svh]">
        <div data-ui className="relative h-full w-full">
          {isNearViewport ? (
            <OfficeViewport3D
              ref={viewportRef}
              workers={workers}
              selectedWorkerId={effectiveSelectedSlug}
              hoveredWorkerId={hoveredSlug}
              reducedMotion={reducedMotion}
              scrollPassthrough
              horizontalBiasRatio={0.18}
              hideDefaultHud
              onSelectWorker={handleViewportSelectWorker}
              onHoverWorker={setHoveredSlug}
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[#09090b] p-6 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#17171b] text-zinc-200">
                <Eye className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="text-sm font-semibold text-[#f4f4f5]">
                {copy.standbyTitle}
              </div>
              <p className="max-w-sm text-[13px] text-zinc-400">
                {copy.standbyBody}
              </p>
            </div>
          )}

          {/* Mobile Compact Camera Zoom Strip (< sm) */}
          <div className="landing-glass pointer-events-auto absolute top-[76px] right-4 z-20 flex items-center gap-1 rounded-xl p-1 sm:hidden">
            <button
              type="button"
              onClick={() => viewportRef.current?.zoomBy?.(1.18)}
              title={copy.zoomIn}
              aria-label={copy.zoomIn}
              className="grid h-7 w-7 place-items-center rounded-lg text-[#f4f4f5] hover:bg-[#27272a]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => viewportRef.current?.zoomBy?.(0.85)}
              title={copy.zoomOut}
              aria-label={copy.zoomOut}
              className="grid h-7 w-7 place-items-center rounded-lg text-[#f4f4f5] hover:bg-[#27272a]"
            >
              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="h-4 w-px bg-white/10" aria-hidden="true" />
            <button
              type="button"
              onClick={handleResetOverview}
              title={copy.overviewTooltip}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#fb923c] hover:bg-[#27272a]"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>{copy.overview}</span>
            </button>
          </div>

          {/* Top-Right Specialist Telemetry & Camera Controls HUD (clears sticky header) */}
          <aside className="landing-glass pointer-events-auto absolute top-[76px] right-4 z-20 hidden w-[264px] rounded-2xl p-3.5 sm:right-8 sm:block">
            <div className="mb-3 flex items-center justify-between gap-2 border-b border-white/10 pb-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: liveDotColor }}
                  aria-hidden="true"
                />
                <span className="truncate text-[12px] font-semibold text-[#f4f4f5]">
                  {activePreset.label[locale]}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => viewportRef.current?.zoomBy?.(1.18)}
                  title={copy.zoomIn}
                  aria-label={copy.zoomIn}
                  className={`grid h-7 w-7 place-items-center rounded-lg bg-[#17171b] text-[#e4e4e7] hover:bg-[#27272a] ${
                    reducedMotion
                      ? ''
                      : 'transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-95'
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => viewportRef.current?.zoomBy?.(0.85)}
                  title={copy.zoomOut}
                  aria-label={copy.zoomOut}
                  className={`grid h-7 w-7 place-items-center rounded-lg bg-[#17171b] text-[#e4e4e7] hover:bg-[#27272a] ${
                    reducedMotion
                      ? ''
                      : 'transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-95'
                  }`}
                >
                  <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={handleResetOverview}
                  title={copy.overviewTooltip}
                  className={`inline-flex h-7 items-center gap-1 rounded-lg bg-[#17171b] px-2 text-[11px] font-semibold text-[#fb923c] hover:bg-[#27272a] ${
                    reducedMotion
                      ? ''
                      : 'transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-95'
                  }`}
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>{copy.overview}</span>
                </button>
              </div>
            </div>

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
                  {activeSpec ? activeSpec.roleLabel[locale] : activeWorker.role}
                </div>
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between gap-2 text-[13px]">
              <span className="truncate text-zinc-400">
                {activeWorker.department}
              </span>
              <span
                className="shrink-0 font-medium"
                style={{ color: statusMeta.color }}
              >
                {statusMeta.label[locale]}
              </span>
            </div>

            <div className="mt-2.5 inline-flex max-w-full items-center rounded-md bg-[#111114] px-2.5 py-1 font-mono text-[11px] text-zinc-200">
              <span className="truncate">{activeWorker.activityLabel}</span>
            </div>

            <button
              type="button"
              onClick={() => onLaunchConsole?.()}
              className={`mt-3.5 inline-flex w-full cursor-pointer items-center justify-center rounded-xl bg-[#f97316] px-3.5 py-2 text-[13px] font-semibold text-[#0a1020] hover:bg-[#fb923c] ${
                reducedMotion
                  ? ''
                  : 'transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.98]'
              }`}
            >
              {copy.openStudio} →
            </button>
          </aside>

          {/* Bottom-Center Floating 8-Agent Chibi Dock */}
          <nav
            aria-label={copy.dockAriaLabel}
            className="landing-glass pointer-events-auto absolute bottom-4 left-1/2 z-20 flex max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-1 overflow-x-auto rounded-2xl px-2 py-1.5 sm:gap-2 sm:px-2.5 sm:py-2"
          >
            {CORE_WORKER_SPECS.map((spec) => {
              const isSelected = effectiveSelectedSlug === spec.slug;
              const avatar = avatarSrcForRole(spec.role);
              const localizedName = spec.displayName[locale];
              const localizedRole = spec.roleLabel[locale];

              return (
                <button
                  key={spec.slug}
                  type="button"
                  onClick={() => handleSelectWorkerChip(spec.slug)}
                  title={`${localizedName} (${localizedRole})`}
                  aria-label={`${copy.focusActionPrefix} ${localizedName}`}
                  aria-pressed={isSelected}
                  className={`group relative flex shrink-0 cursor-pointer flex-col items-center rounded-xl p-0.5 ${
                    reducedMotion
                      ? ''
                      : 'transition-transform duration-150 ease-[var(--ease-out)] hover:-translate-y-1 hover:scale-105 active:scale-95'
                  }`}
                >
                  {avatar ? (
                    <img
                      src={avatar}
                      alt={localizedName}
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
                    className={`mt-1 h-1 w-5 origin-center rounded-full ${
                      reducedMotion
                        ? ''
                        : 'transition-[transform,background-color] duration-150 ease-[var(--ease-out)]'
                    } ${
                      isSelected
                        ? 'scale-x-100 bg-[#f97316]'
                        : 'scale-x-[0.3] bg-zinc-600 group-hover:scale-x-[0.65] group-hover:bg-zinc-400'
                    }`}
                  />
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      {/* Left-Lane Floating Story Beats Overlay */}
      <div className="pointer-events-none relative z-20 mx-auto max-w-7xl px-5 py-10 sm:px-8 lg:-mt-[100svh] lg:py-[18svh]">
        <div className="max-w-[330px]">
          <div className="landing-glass pointer-events-auto rounded-2xl p-4 sm:p-5">
            <div className="font-mono text-[11px] font-semibold tracking-[0.14em] text-[#fb923c] uppercase">
              {copy.eyebrow}
            </div>
            <h2
              data-reveal=""
              className="mt-1.5 text-2xl font-bold tracking-[-0.03em] text-[#f4f4f5] sm:text-3xl"
              style={{ textWrap: 'balance' }}
            >
              {copy.heading}
            </h2>
          </div>
        </div>

        <div
          role="tablist"
          aria-label={copy.beatsAriaLabel}
          className="mt-6 space-y-4 lg:mt-[14svh] lg:space-y-[38svh]"
        >
          {MISSION_PRESETS.map((preset, idx) => {
            const isActive = idx === activePresetIdx;
            const focusSpec = specBySlug.get(preset.focusSlug);
            const focusName = focusSpec
              ? focusSpec.displayName[locale]
              : preset.focusSlug;

            return (
              <button
                key={preset.id}
                ref={(el) => {
                  beatRefs.current[idx] = el;
                }}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => handleSelectBeat(idx)}
                className={`landing-glass pointer-events-auto block w-full max-w-[330px] cursor-pointer rounded-2xl border p-4 text-left ${
                  reducedMotion
                    ? ''
                    : 'transition-[transform,opacity,background-color,border-color] duration-200 ease-[var(--ease-out)] active:scale-[0.99]'
                } ${
                  isActive
                    ? 'border-[#f97316]/70 bg-[#17171b]/90 opacity-100'
                    : 'border-white/10 opacity-75 hover:border-white/20 hover:opacity-100'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 font-mono text-[11px] font-bold ${
                        isActive
                          ? 'bg-[#f97316] text-[#09090b]'
                          : 'bg-[#17171b] text-zinc-300'
                      }`}
                    >
                      {preset.stepNumber}
                    </span>
                    <span className="text-[13px] font-semibold text-[#fb923c]">
                      {preset.label[locale]}
                    </span>
                  </div>
                  <span className="rounded-md bg-[#111114] px-2 py-0.5 font-mono text-[11px] text-zinc-300">
                    {focusName}
                  </span>
                </div>

                <h3
                  className="mt-3 text-xl font-bold tracking-[-0.02em] text-[#f4f4f5]"
                  style={{ textWrap: 'balance' }}
                >
                  {preset.headline[locale]}
                </h3>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {preset.keywords[locale].map((keyword) => (
                    <span
                      key={keyword}
                      className="rounded-lg border border-white/[0.08] bg-[#111114] px-2.5 py-1 font-mono text-[11px] text-[#e4e4e7]"
                    >
                      {keyword}
                    </span>
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
