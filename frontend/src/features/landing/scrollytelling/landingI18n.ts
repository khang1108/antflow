import type { LandingActId, LandingLocale } from './scrollMath';

export const LANDING_LOCALE_STORAGE_KEY = 'antflow.landing.locale';

export interface LandingNavAct {
  id: LandingActId;
  number: string;
  href: `#${LandingActId}`;
  label: string;
  shortLabel: string;
}

export interface LandingStoryBeat {
  id: string;
  indexLabel: string;
  code: string;
  title: string;
  keywords: readonly [string, string, string];
  artifactLabel: string;
  metricValue: string;
}

export interface LandingChapterCopy {
  eyebrow: string;
  heading: string;
  keywords: readonly [string, string, string];
  stepPrefix: string;
  beats: readonly [LandingStoryBeat, LandingStoryBeat, LandingStoryBeat];
}

export interface LandingLocaleCopy {
  nav: {
    acts: readonly [
      LandingNavAct,
      LandingNavAct,
      LandingNavAct,
      LandingNavAct,
      LandingNavAct,
    ];
    navAriaLabel: string;
    signIn: string;
    enterStudio: string;
    openStudio: string;
    localeLabel: string;
    localeNames: Record<LandingLocale, string>;
  };
  act1Signals: LandingChapterCopy;
  act3Shield: LandingChapterCopy;
  finale: {
    cta: {
      heading: string;
      keywords: readonly [string, string, string];
      ctaEnter: string;
      ctaOpen: string;
    };
    footer: {
      tagline: string;
      ctaEnter: string;
      ctaOpen: string;
    };
  };
}

/**
 * Reads the persisted landing locale safely in both browser and Node 26 SSR/test
 * environments where globalThis.localStorage may exist without .getItem().
 */
export function readInitialLandingLocale(): LandingLocale {
  try {
    if (typeof window !== 'undefined' && typeof window.localStorage?.getItem === 'function') {
      const stored = window.localStorage.getItem(LANDING_LOCALE_STORAGE_KEY);
      if (stored === 'en' || stored === 'vi') {
        return stored;
      }
    }
  } catch {
    // Ignore storage read failures in restricted environments
  }
  return 'en';
}

/**
 * Persists the landing locale safely when functional localStorage is available.
 */
export function persistLandingLocale(locale: LandingLocale): void {
  try {
    if (typeof window !== 'undefined' && typeof window.localStorage?.setItem === 'function') {
      window.localStorage.setItem(LANDING_LOCALE_STORAGE_KEY, locale);
    }
  } catch {
    // Ignore storage write failures in restricted environments
  }
}

export const LANDING_COPY: Record<LandingLocale, LandingLocaleCopy> = {
  en: {
    nav: {
      acts: [
        {
          id: 'top',
          number: '01',
          href: '#top',
          label: 'Overview',
          shortLabel: 'Overview',
        },
        {
          id: 'act-signals',
          number: '02',
          href: '#act-signals',
          label: 'Signal to Proof',
          shortLabel: 'Signals',
        },
        {
          id: 'office-stage',
          number: '03',
          href: '#office-stage',
          label: 'Live Floor',
          shortLabel: '3D Floor',
        },
        {
          id: 'act-shield-trust',
          number: '04',
          href: '#act-shield-trust',
          label: 'Shield & Gates',
          shortLabel: 'Shield',
        },
        {
          id: 'act-workforce',
          number: '05',
          href: '#act-workforce',
          label: 'Workforce',
          shortLabel: 'Team',
        },
      ],
      navAriaLabel: 'Landing story chapters',
      signIn: 'Sign In',
      enterStudio: 'Enter Studio',
      openStudio: 'Open Studio',
      localeLabel: 'Language',
      localeNames: {
        en: 'EN',
        vi: 'VI',
      },
    },
    act1Signals: {
      eyebrow: 'ACT 01 · SIGNAL TO PROOF',
      heading: 'Three Feeds. Zero Noise.',
      keywords: ['CVE + Audit + Traffic', '0-Token AST', 'Offline PoC'],
      stepPrefix: 'Stage',
      beats: [
        {
          id: 'signals-intake',
          indexLabel: '01',
          code: 'SIG',
          title: '3 Threat Feeds',
          keywords: ['OSV Watchdog', 'Scheduled Audit', 'Gateway :4330'],
          artifactLabel: '-> ExploitSubject',
          metricValue: 'Org-Scoped',
        },
        {
          id: 'graphify-ast',
          indexLabel: '02',
          code: 'AST',
          title: '0-Token Code Graph',
          keywords: ['TS + Python AST', 'Fleet Topology', 'Decoys Pruned'],
          artifactLabel: '-> ThreatModel',
          metricValue: '0 LLM Tokens',
        },
        {
          id: 'docker-oracle',
          indexLabel: '03',
          code: 'RED',
          title: 'Offline Sandbox PoC',
          keywords: ['--network=none', '--cap-drop=ALL', 'SHA-256 Lock'],
          artifactLabel: '-> FrozenOracle',
          metricValue: 'HEAD Proven',
        },
      ],
    },
    act3Shield: {
      eyebrow: 'ACT 03 · SHIELD & TRUST GATES',
      heading: 'Shield Live. Ship Isolated.',
      keywords: ['Shield :4330', '1 Finding = 1 PR', 'Gates G1-G7'],
      stepPrefix: 'Gate',
      beats: [
        {
          id: 'exploit-surge',
          indexLabel: '01',
          code: 'SURGE',
          title: 'Live Exploit Replay',
          keywords: ['HTTP + Kafka', 'OAuth + gRPC', '40 RPS Legit'],
          artifactLabel: '-> CWE Proven',
          metricValue: '100% Pass',
        },
        {
          id: 'shield-worktree',
          indexLabel: '02',
          code: 'SHIELD',
          title: 'Instant Edge Shield',
          keywords: ['100% -> 0% Leak', '0% False Drop', 'Isolated Worktree'],
          artifactLabel: '-> antflow/fix-*',
          metricValue: '0% Collateral',
        },
        {
          id: 'trust-gates-pr',
          indexLabel: '03',
          code: 'G1-G7',
          title: '7 Gates to Draft PR',
          keywords: ['Held-Out Suite', '0 Tests Edited', 'SHA-256 Sign-Off'],
          artifactLabel: '-> Draft PR + TT-77',
          metricValue: '7 / 7 Gates',
        },
      ],
    },
    finale: {
      cta: {
        heading: 'Ready When You Are',
        keywords: ['Real Bugs Proven', '0% Legit Drop', '1-Click Draft PR'],
        ctaEnter: 'Enter Studio',
        ctaOpen: 'Open Studio',
      },
      footer: {
        tagline: 'Zero-Trust AI Security Workforce',
        ctaEnter: 'Enter Studio',
        ctaOpen: 'Open Studio',
      },
    },
  },
  vi: {
    nav: {
      acts: [
        {
          id: 'top',
          number: '01',
          href: '#top',
          label: 'Tổng Quan',
          shortLabel: 'Tổng Quan',
        },
        {
          id: 'act-signals',
          number: '02',
          href: '#act-signals',
          label: 'Tín Hiệu -> PoC',
          shortLabel: 'Tín Hiệu',
        },
        {
          id: 'office-stage',
          number: '03',
          href: '#office-stage',
          label: 'Sàn 3D Trực Tiếp',
          shortLabel: 'Sàn 3D',
        },
        {
          id: 'act-shield-trust',
          number: '04',
          href: '#act-shield-trust',
          label: 'Lá Chắn & Cổng',
          shortLabel: 'Lá Chắn',
        },
        {
          id: 'act-workforce',
          number: '05',
          href: '#act-workforce',
          label: 'Đội Ngũ Số',
          shortLabel: 'Đội Ngũ',
        },
      ],
      navAriaLabel: 'Các phần trình diễn trang chủ',
      signIn: 'Đăng Nhập',
      enterStudio: 'Vào Studio',
      openStudio: 'Mở Studio',
      localeLabel: 'Ngôn ngữ',
      localeNames: {
        en: 'EN',
        vi: 'VI',
      },
    },
    act1Signals: {
      eyebrow: 'HỒI 01 · TÍN HIỆU ĐẾN BẰNG CHỨNG',
      heading: 'Ba Nguồn Tín Hiệu. Không Nhiễu.',
      keywords: ['CVE + Audit + Traffic', 'AST 0 Token', 'PoC Cô Lập'],
      stepPrefix: 'Bước',
      beats: [
        {
          id: 'signals-intake',
          indexLabel: '01',
          code: 'SIG',
          title: '3 Nguồn Tín Hiệu',
          keywords: ['OSV Watchdog', 'Audit Định Kỳ', 'Gateway :4330'],
          artifactLabel: '-> ExploitSubject',
          metricValue: 'Cô Lập Org',
        },
        {
          id: 'graphify-ast',
          indexLabel: '02',
          code: 'AST',
          title: 'Đồ Thị AST 0 Token',
          keywords: ['AST TS + Python', 'Đồ Thị Liên Repo', 'Loại Mồi Nhử'],
          artifactLabel: '-> ThreatModel',
          metricValue: '0 Token LLM',
        },
        {
          id: 'docker-oracle',
          indexLabel: '03',
          code: 'RED',
          title: 'PoC Docker Cô Lập',
          keywords: ['--network=none', '--cap-drop=ALL', 'Khóa SHA-256'],
          artifactLabel: '-> FrozenOracle',
          metricValue: 'Chứng Minh HEAD',
        },
      ],
    },
    act3Shield: {
      eyebrow: 'HỒI 03 · LÁ CHẮN & CỔNG TIN CẬY',
      heading: 'Chặn Tức Thì. Vá Cô Lập.',
      keywords: ['Shield :4330', '1 Lỗi = 1 PR', '7 Cổng G1-G7'],
      stepPrefix: 'Cổng',
      beats: [
        {
          id: 'exploit-surge',
          indexLabel: '01',
          code: 'SURGE',
          title: 'Xung Tấn Công Thật',
          keywords: ['HTTP + Kafka', 'OAuth + gRPC', '40 RPS Sạch'],
          artifactLabel: '-> CWE Xác Thực',
          metricValue: '100% Vượt',
        },
        {
          id: 'shield-worktree',
          indexLabel: '02',
          code: 'SHIELD',
          title: 'Lá Chắn Tức Thì',
          keywords: ['100% -> 0% Lọt', '0% Chặn Nhầm', 'Worktree Riêng'],
          artifactLabel: '-> antflow/fix-*',
          metricValue: '0% Ảnh Hưởng',
        },
        {
          id: 'trust-gates-pr',
          indexLabel: '03',
          code: 'G1-G7',
          title: '7 Cổng Tới Draft PR',
          keywords: ['Bộ Held-Out Ẩn', 'Giữ Nguyên Test', 'Chữ Ký SHA-256'],
          artifactLabel: '-> Draft PR + TT-77',
          metricValue: '7 / 7 Cổng',
        },
      ],
    },
    finale: {
      cta: {
        heading: 'Sẵn Sàng Triển Khai',
        keywords: ['Chứng Minh Lỗi Thật', '0% Chặn Nhầm', '1-Click Draft PR'],
        ctaEnter: 'Vào Studio',
        ctaOpen: 'Mở Studio',
      },
      footer: {
        tagline: 'Đội Ngũ AI An Ninh Zero-Trust',
        ctaEnter: 'Vào Studio',
        ctaOpen: 'Mở Studio',
      },
    },
  },
};
