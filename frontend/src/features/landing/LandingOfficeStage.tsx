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
  shortStatus: LocalizedText;
  headline: LocalizedText;
  description: LocalizedText;
  overrides: Partial<
    Record<string, { status: WorkerStatus; activity: LocalizedText }>
  >;
}

const STAGE_COPY: Record<
  LandingOfficeLocale,
  {
    eyebrow: string;
    heading: string;
    lead: string;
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
    eyebrow: 'ACT 02 · LIVE 3D WORKSPACE',
    heading: 'Watch Your AI Team Work',
    lead: 'Scroll each mission beat to follow your 8 specialists on the floor, or click any desk directly.',
    beatsAriaLabel: '3D studio mission story beats',
    standbyTitle: '3D Studio Standby',
    standbyBody:
      'The isometric floor renders automatically when scrolled into view.',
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
    eyebrow: 'HỒI 02 · SÀN 3D TRỰC TIẾP',
    heading: 'Theo Dõi Đội Ngũ AI Làm Việc',
    lead: 'Cuộn qua từng nhịp nhiệm vụ để theo dõi 8 chuyên gia trên sàn, hoặc bấm trực tiếp vào từng bàn.',
    beatsAriaLabel: 'Các nhịp nhiệm vụ trong sàn 3D',
    standbyTitle: 'Sàn 3D Đang Chờ',
    standbyBody:
      'Sàn làm việc 3D sẽ tự động khởi tạo khi cuộn tới khu vực này.',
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
      en: 'Watching incoming security reports and live traffic spikes',
      vi: 'Theo dõi báo cáo lỗ hổng mới và biến động lưu lượng thực tế',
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
      en: 'Grouping duplicate alerts and discarding harmless false alarms',
      vi: 'Gom nhóm cảnh báo trùng lặp và loại bỏ báo động giả vô hại',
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
      en: 'Mapping which parts of your app are actually exposed to risk',
      vi: 'Xác định nhánh mã thực sự lộ ra ngoài và có thể bị khai thác',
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
      en: 'Confirming every proposed action stays inside team safety rules',
      vi: 'Đảm bảo mọi hành động đề xuất luôn nằm trong quy tắc an toàn',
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
      en: 'Bundling clean, verified patches for one-click human approval',
      vi: 'Đóng gói bản vá sạch đã kiểm chứng chờ con người phê duyệt',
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
      en: 'Reproducing suspected flaws safely to prove what is truly exploitable',
      vi: 'Tái hiện lỗ hổng trong sandbox cô lập để chứng minh khả năng khai thác',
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
      en: 'Writing clean code fixes and checking that existing tests stay green',
      vi: 'Viết bản vá trong worktree riêng và giữ toàn bộ test luôn xanh',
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
      en: 'Blocking malicious requests immediately while fixes are reviewed',
      vi: 'Chặn luồng khai thác độc hại ngay lập tức trong khi chờ duyệt vá',
    },
  },
];

const MISSION_PRESETS: readonly MissionPreset[] = [
  {
    id: 'filter-noise',
    stepNumber: '01',
    label: { en: 'Filter False Alarms', vi: 'Lọc Báo Động Giả' },
    focusSlug: 'triage-hunt-analyst',
    shortStatus: {
      en: 'Only real risks reach your team',
      vi: 'Chỉ rủi ro thật mới đến tay đội ngũ',
    },
    headline: {
      en: 'False Alarms Filtered Out',
      vi: 'Loại Bỏ Cảnh Báo Nhiễu',
    },
    description: {
      en: 'Signal Watcher ingests live alerts while Noise Filter deduplicates scanner spam and Path Mapper prunes guarded routes before waking engineers.',
      vi: 'Theo Dõi Tín Hiệu thu nhận cảnh báo, Bộ Lọc Nhiễu gom mẫu trùng lặp và Định Tuyến Mã loại bỏ các nhánh đã có middleware bảo vệ.',
    },
    overrides: {
      'threat-intel-analyst': {
        status: 'working',
        activity: {
          en: 'Collecting new vulnerability reports and suspicious request patterns',
          vi: 'Thu thập báo cáo CVE và các mẫu truy cập bất thường mới nhất',
        },
      },
      'triage-hunt-analyst': {
        status: 'collaborating',
        activity: {
          en: 'Filtering out noisy scanner alerts so engineers focus on real bugs',
          vi: 'Lọc bỏ cảnh báo nhiễu từ scanner để kỹ sư chỉ xử lý lỗ hổng thật',
        },
      },
      'recon-threat-modeler': {
        status: 'working',
        activity: {
          en: 'Checking whether flagged code paths are actually reachable',
          vi: 'Kiểm tra xem nhánh mã bị gắn cờ có thực sự chạm tới được không',
        },
      },
    },
  },
  {
    id: 'block-attacks',
    stepNumber: '02',
    label: { en: 'Block Live Attacks', vi: 'Chặn Tấn Công Thực Tế' },
    focusSlug: 'containment-officer',
    shortStatus: {
      en: 'Exploit attempts stopped right away',
      vi: 'Ngăn chặn luồng khai thác tức thì',
    },
    headline: {
      en: 'Live Attacks Shielded',
      vi: 'Lá Chắn Thời Gian Thực',
    },
    description: {
      en: 'Live Shield arms reversible Shield :4330 containment rules under human approval while Policy Guard keeps every rule strictly bounded.',
      vi: 'Lá Chắn Trực Tiếp kích hoạt quy tắc Shield :4330 có thể hoàn tác sau khi duyệt, trong khi Bảo Vệ Chính Sách giữ giới hạn an toàn.',
    },
    overrides: {
      'containment-officer': {
        status: 'working',
        activity: {
          en: 'Stopping harmful exploit traffic in real time with team approval',
          vi: 'Chặn luồng khai thác độc hại theo thời gian thực khi được duyệt',
        },
      },
      arbiter: {
        status: 'collaborating',
        activity: {
          en: 'Keeping emergency shield rules bounded and reversible',
          vi: 'Đảm bảo quy tắc lá chắn khẩn cấp có thời hạn và thu hồi được',
        },
      },
    },
  },
  {
    id: 'verify-fixes',
    stepNumber: '03',
    label: { en: 'Verify Code Fixes', vi: 'Kiểm Chứng Bản Vá' },
    focusSlug: 'patch-engineer',
    shortStatus: {
      en: 'Every fix tested before review',
      vi: 'Mọi bản vá đều chạy thử trước khi duyệt',
    },
    headline: {
      en: 'Fixes Proven Safe Before Merge',
      vi: 'Chứng Minh An Toàn Trước Khi Gộp',
    },
    description: {
      en: 'Fix Builder patches each confirmed finding in an isolated git worktree while Attack Prover verifies the PoC fails and full tests pass.',
      vi: 'Kỹ Sư Vá Lỗi xử lý từng lỗi trong worktree tách biệt, còn Kiểm Định Tấn Công chứng minh PoC cũ thất bại và toàn bộ test vẫn xanh.',
    },
    overrides: {
      'red-team-verifier': {
        status: 'collaborating',
        activity: {
          en: 'Confirming the original attack no longer succeeds after the patch',
          vi: 'Xác nhận kịch bản tấn công ban đầu không còn chạy được sau bản vá',
        },
      },
      'patch-engineer': {
        status: 'collaborating',
        activity: {
          en: 'Testing the isolated code fix against the full product test suite',
          vi: 'Chạy toàn bộ bộ kiểm thử sản phẩm trên bản vá trong worktree riêng',
        },
      },
    },
  },
  {
    id: 'ready-approval',
    stepNumber: '04',
    label: { en: 'Ready for Approval', vi: 'Sẵn Sàng Phê Duyệt' },
    focusSlug: 'security-gatekeeper',
    shortStatus: {
      en: 'Clean fixes queued for sign-off',
      vi: 'Bản vá sạch chờ con người ký duyệt',
    },
    headline: {
      en: 'Ready for Human Sign-Off',
      vi: 'Chờ Phê Duyệt Từ Con Người',
    },
    description: {
      en: 'Release Gate enforces 7 deterministic trust checks and single-use SHA-256 approval before opening 1 GitHub Draft PR per finding.',
      vi: 'Cổng Phát Hành kiểm đủ 7 cổng tin cậy và khóa SHA-256 dùng một lần trước khi mở đúng 1 GitHub Draft PR cho mỗi lỗ hổng.',
    },
    overrides: {
      'security-gatekeeper': {
        status: 'completed',
        activity: {
          en: 'All safety checks passed and queued for your team to approve',
          vi: 'Mọi kiểm tra an toàn đã đạt và sẵn sàng chờ đội ngũ phê duyệt',
        },
      },
      'patch-engineer': {
        status: 'completed',
        activity: {
          en: 'Clean pull request ready for final developer review',
          vi: 'Pull request sạch đã sẵn sàng để lập trình viên rà soát cuối',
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
          <aside className="landing-glass pointer-events-auto absolute top-[76px] right-4 z-20 hidden w-[300px] rounded-2xl p-4 sm:right-8 sm:block">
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

            <p className="mt-2 line-clamp-2 text-[13px] leading-snug text-zinc-300">
              {activeWorker.activityLabel}
            </p>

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
        <div className="max-w-[400px]">
          <div className="landing-glass pointer-events-auto rounded-2xl p-5 sm:p-6">
            <div className="font-mono text-[11px] font-semibold tracking-[0.14em] text-[#fb923c] uppercase">
              {copy.eyebrow}
            </div>
            <h2
              data-reveal=""
              className="mt-2 text-3xl font-bold tracking-[-0.03em] text-[#f4f4f5] sm:text-4xl"
              style={{ textWrap: 'balance' }}
            >
              {copy.heading}
            </h2>
            <p className="mt-2.5 text-[14px] leading-relaxed text-zinc-300">
              {copy.lead}
            </p>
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
                className={`landing-glass pointer-events-auto block w-full max-w-[400px] cursor-pointer rounded-2xl border p-5 text-left ${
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

                <p className="mt-2 text-[14px] leading-relaxed text-zinc-300">
                  {preset.description[locale]}
                </p>

                <div className="mt-3.5 flex items-center gap-2 text-[12px] font-medium text-zinc-200">
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 rounded-full ${
                      isActive ? 'bg-[#f97316]' : 'bg-zinc-500'
                    }`}
                  />
                  <span>{preset.shortStatus[locale]}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
