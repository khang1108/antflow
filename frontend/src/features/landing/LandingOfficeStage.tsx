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
  phrase: LocalizedText;
  overrides: Partial<
    Record<string, { status: WorkerStatus; activity: LocalizedText }>
  >;
}

const STAGE_COPY: Record<
  LandingOfficeLocale,
  {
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
    bedRockStrong: string;
    bedRockFast: string;
    accountableLead: string;
  }
> = {
  en: {
    heading: 'Watch 8 AI Specialists Work Live',
    beatsAriaLabel: '3D studio story phases',
    standbyTitle: '3D Studio Standby',
    standbyBody: 'Renders automatically as you scroll.',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    overview: 'Overview',
    overviewTooltip: 'Reset isometric overview',
    openStudio: 'Open in Studio',
    dockAriaLabel: 'Select 3D security specialist',
    focusActionPrefix: 'Focus',
    bedRockStrong: 'Bedrock | Strong',
    bedRockFast: 'Bedrock | Fast',
    accountableLead: 'SecOps Lead',
  },
  vi: {
    heading: '8 Chuyên Viên AI Phối Hợp Trực Tiếp',
    beatsAriaLabel: 'Các giai đoạn trong sàn 3D',
    standbyTitle: 'Sàn 3D Đang Chờ',
    standbyBody: 'Tự khởi tạo khi bạn cuộn tới.',
    zoomIn: 'Phóng to',
    zoomOut: 'Thu nhỏ',
    overview: 'Toàn cảnh',
    overviewTooltip: 'Đưa góc nhìn về toàn cảnh',
    openStudio: 'Mở Studio',
    dockAriaLabel: 'Chọn chuyên gia bảo mật 3D',
    focusActionPrefix: 'Xem',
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
      en: 'Isolated container PoC',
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
    label: { en: 'Filter Noise', vi: 'Lọc Nhiễu' },
    focusSlug: 'triage-hunt-analyst',
    headline: {
      en: 'False Alarms Pruned',
      vi: 'Loại Bỏ Cảnh Báo Giả',
    },
    phrase: {
      en: 'Reachable bugs are separated from noisy alerts automatically.',
      vi: 'Tự động tách lỗ hổng thật khỏi biển cảnh báo nhiễu.',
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
    label: { en: 'Live Shield', vi: 'Lá Chắn' },
    focusSlug: 'containment-officer',
    headline: {
      en: 'Live Attacks Shielded',
      vi: 'Chặn Tấn Công Trực Tiếp',
    },
    phrase: {
      en: 'Human-approved gateway rules block active exploits immediately.',
      vi: 'Luật lá chắn do người duyệt chặn đứng khai thác tức thì.',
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
    label: { en: 'Verify Fix', vi: 'Vá & Kiểm Thử' },
    focusSlug: 'patch-engineer',
    headline: {
      en: 'Fixes Proven Safe',
      vi: 'Vá Cô Lập An Toàn',
    },
    phrase: {
      en: 'Isolated patches stop the exploit while keeping every test green.',
      vi: 'Bản vá cô lập chặn lỗ hổng và giữ toàn bộ kiểm thử xanh.',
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
    label: { en: 'Draft PR', vi: 'Draft PR' },
    focusSlug: 'security-gatekeeper',
    headline: {
      en: 'Ready for Sign-Off',
      vi: 'Sẵn Sàng Chờ Ký Duyệt',
    },
    phrase: {
      en: 'Seven verification gates pass before one clean Draft PR opens.',
      vi: 'Vượt qua bảy cổng kiểm chứng trước khi mở một Draft PR sạch.',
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
  const beatRefs = useRef<(HTMLDivElement | null)[]>([]);

  const lastScrollBeatRef = useRef<number>(0);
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
      if (rect.height === 0 && rect.width === 0) continue;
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

      // Guard programmatic smooth-scroll triggered by clicking a phase step.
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

  const handleSelectBeat = useCallback(
    (index: number) => {
      const preset = MISSION_PRESETS[index];
      if (!preset) return;
      externalFocusLockUntilRef.current = 0;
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
    setLocalSelectedSlug(null);
    emitSelectSlug(null);
    viewportRef.current?.resetOverview();
  }, [emitSelectSlug]);

  if (!activePreset || !activeWorker) return null;

  const statusMeta = STATUS_META[activeWorker.status];

  return (
    <div ref={stageContainerRef} className="relative w-full lg:min-h-[300svh]">
      {/* Sticky Full-Screen 3D Viewport */}
      <div className="sticky top-0 z-10 h-[68svh] min-h-[540px] w-full overflow-hidden bg-[#09090b] lg:h-[100svh]">
        <div data-ui className="relative h-full w-full">
          <div className="keynote-3d-feather h-full w-full">
            {isNearViewport ? (
              <OfficeViewport3D
                ref={viewportRef}
                workers={workers}
                selectedWorkerId={effectiveSelectedSlug}
                hoveredWorkerId={hoveredSlug}
                reducedMotion={reducedMotion}
                scrollPassthrough
                horizontalBiasRatio={0}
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
          </div>

          {/* Minimal Top Whisper Title */}
          <div className="pointer-events-none absolute top-[78px] left-4 right-[150px] z-20 flex justify-start sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:justify-center">
            <div className="landing-glass inline-flex max-w-full items-center gap-2 rounded-full px-3.5 py-1.5">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#fb923c]"
              />
              <h2 className="truncate text-[12px] font-medium tracking-[-0.01em] text-[#e4e4e7] sm:text-[13px]">
                {copy.heading}
              </h2>
            </div>
          </div>

          {/* Compact Top-Right Camera Zoom Pill */}
          <div className="landing-glass pointer-events-auto absolute top-[78px] right-4 z-20 flex items-center gap-0.5 rounded-full p-1 sm:right-8">
            <button
              type="button"
              onClick={() => viewportRef.current?.zoomBy?.(1.18)}
              title={copy.zoomIn}
              aria-label={copy.zoomIn}
              className={`grid h-7 w-7 cursor-pointer place-items-center rounded-full text-[#f4f4f5] hover:bg-white/10 ${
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
              className={`grid h-7 w-7 cursor-pointer place-items-center rounded-full text-[#f4f4f5] hover:bg-white/10 ${
                reducedMotion
                  ? ''
                  : 'transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-95'
              }`}
            >
              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="mx-0.5 h-3.5 w-px bg-white/10" aria-hidden="true" />
            <button
              type="button"
              onClick={handleResetOverview}
              title={copy.overviewTooltip}
              className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold text-[#fb923c] hover:bg-white/10 ${
                reducedMotion
                  ? ''
                  : 'transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-95'
              }`}
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>{copy.overview}</span>
            </button>
          </div>

          {/* Single Bottom Dynamic Island Bar */}
          <div className="landing-glass pointer-events-auto absolute bottom-5 left-1/2 z-20 w-[min(94vw,760px)] -translate-x-1/2 rounded-3xl px-4 py-3 sm:px-6 sm:py-4">
            {/* Row 1: Story Phase Steps, Active Status & Studio CTA */}
            <div className="flex flex-col gap-2.5">
              <div className="max-w-full overflow-x-auto">
                <div
                  role="tablist"
                  aria-label={copy.beatsAriaLabel}
                  className="relative inline-grid grid-flow-col auto-cols-fr items-center rounded-full bg-white/[0.04] p-0.5"
                >
                  <div
                    aria-hidden="true"
                    className="keynote-pill-glider pointer-events-none absolute inset-y-0.5 left-0.5 rounded-full bg-[#f4f4f5] shadow-[0_2px_8px_rgba(0,0,0,0.28)]"
                    style={{
                      width: `calc((100% - 0.25rem) / ${MISSION_PRESETS.length})`,
                      transform: `translate3d(${activePresetIdx * 100}%, 0, 0)`,
                    }}
                  />
                  {MISSION_PRESETS.map((preset, idx) => {
                    const isActive = idx === activePresetIdx;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => handleSelectBeat(idx)}
                        className={`relative z-10 inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold sm:px-3 sm:text-[12px] ${
                          reducedMotion
                            ? ''
                            : 'transition-[color,transform] duration-200 ease-[var(--ease-out)] active:scale-[0.97]'
                        } ${
                          isActive
                            ? 'text-[#09090b]'
                            : 'text-zinc-400 hover:text-[#f4f4f5]'
                        }`}
                      >
                        <span
                          className={`font-mono text-[10px] transition-colors duration-200 ${
                            isActive ? 'text-[#f97316]' : 'text-zinc-500'
                          }`}
                        >
                          {preset.stepNumber}
                        </span>
                        <span>{preset.label[locale]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="keynote-stack min-w-0 flex-1">
                  {MISSION_PRESETS.map((preset, idx) => {
                    const state =
                      idx === activePresetIdx ? 'active' : idx < activePresetIdx ? 'before' : 'after';
                    return (
                      <div
                        key={preset.id}
                        data-state={state}
                        aria-hidden={idx !== activePresetIdx}
                        className="keynote-h-stack-item min-w-0"
                      >
                        <div className="truncate text-[14px] font-semibold tracking-[-0.02em] text-[#f4f4f5] sm:text-[15px]">
                          {preset.headline[locale]}
                        </div>
                        <p className="truncate text-[12px] text-zinc-400">
                          {preset.phrase[locale]}
                        </p>
                      </div>
                    );
                  })}
                </div>

                <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-end">
                  <div className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#111114]/90 px-2.5 py-1 text-[12px]">
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: statusMeta.color }}
                    />
                    <span className="truncate font-medium text-[#f4f4f5]">
                      {activeWorker.displayName}
                    </span>
                    <span className="hidden text-[11px] text-zinc-400 sm:inline">
                      {statusMeta.label[locale]}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onLaunchConsole?.()}
                    className={`inline-flex shrink-0 cursor-pointer items-center rounded-full bg-[#f97316] px-3.5 py-1.5 text-[12px] font-semibold text-[#0a1020] hover:bg-[#fb923c] ${
                      reducedMotion
                        ? ''
                        : 'transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97]'
                    }`}
                  >
                    {copy.openStudio} →
                  </button>
                </div>
              </div>
            </div>

            {/* Row 2: 8-Chibi Avatar Dock */}
            <nav
              aria-label={copy.dockAriaLabel}
              className="mt-2.5 flex items-center justify-between gap-1 overflow-x-auto border-t border-white/[0.08] pt-2.5 sm:justify-center sm:gap-2.5"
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
                        : 'transition-transform duration-150 ease-[var(--ease-out)] hover:-translate-y-0.5 hover:scale-105 active:scale-95'
                    }`}
                  >
                    {avatar ? (
                      <img
                        src={avatar}
                        alt={localizedName}
                        className={`h-8 w-8 rounded-xl object-cover sm:h-10 sm:w-10 ${
                          isSelected
                            ? 'bg-[#27272a] ring-2 ring-[#f97316]/80'
                            : 'bg-[#09090b] opacity-75 group-hover:opacity-100'
                        }`}
                      />
                    ) : (
                      <span
                        className={`flex h-8 w-8 items-center justify-center rounded-xl bg-[#17171b] text-[12px] font-bold text-[#f4f4f5] sm:h-10 sm:w-10 ${
                          isSelected ? 'ring-2 ring-[#f97316]/80' : ''
                        }`}
                      >
                        {spec.initials}
                      </span>
                    )}
                    <span
                      aria-hidden="true"
                      className={`mt-1 h-1 w-4 origin-center rounded-full ${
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
      </div>

      {/* Desktop Invisible Scroll Waypoints Driving 3D Camera Flights */}
      <div className="pointer-events-none relative z-0 -mt-[100svh] hidden py-[12svh] lg:block">
        {MISSION_PRESETS.map((preset, idx) => (
          <div
            key={preset.id}
            ref={(el) => {
              beatRefs.current[idx] = el;
            }}
            aria-hidden="true"
            className="h-[65svh]"
          />
        ))}
      </div>
    </div>
  );
}
