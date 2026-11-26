import type { LandingActId, LandingLocale } from './scrollMath';

export type { LandingActId, LandingLocale };

export const LANDING_LOCALE_STORAGE_KEY = 'antflow.landing.locale';

export interface LandingNavAct {
  id: LandingActId;
  href: `#${LandingActId}`;
  label: string;
  shortLabel: string;
}

export interface LandingStoryBeat {
  id: string;
  indexLabel: string;
  label: string;
}

export interface LandingChapterCopy {
  eyebrow: string;
  heading: string;
  lead: string;
  showHeaderInStage: boolean;
  stepLabels: readonly [string, string, string];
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
      body: string;
      /** Transitional until LandingPage.tsx switches from keywords to body. */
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
          href: '#top',
          label: 'Overview',
          shortLabel: 'Overview',
        },
        {
          id: 'act-signals',
          href: '#act-signals',
          label: 'Proof',
          shortLabel: 'Proof',
        },
        {
          id: 'office-stage',
          href: '#office-stage',
          label: '3D Floor',
          shortLabel: '3D Floor',
        },
        {
          id: 'act-shield-trust',
          href: '#act-shield-trust',
          label: 'Live Shield',
          shortLabel: 'Live Shield',
        },
        {
          id: 'act-workforce',
          href: '#act-workforce',
          label: 'Team',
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
      eyebrow: 'ACT 01',
      heading: 'Signal to Proof.',
      lead: 'Real vulnerabilities proved offline before your team is ever paged.',
      showHeaderInStage: false,
      stepLabels: ['Noise Cut', 'Path Map', 'Offline Proof'],
      beats: [
        {
          id: 'signals-intake',
          indexLabel: '01',
          label: 'Noise Cut',
        },
        {
          id: 'graphify-ast',
          indexLabel: '02',
          label: 'Path Map',
        },
        {
          id: 'docker-oracle',
          indexLabel: '03',
          label: 'Offline Proof',
        },
      ],
    },
    act3Shield: {
      eyebrow: 'ACT 03',
      heading: 'Block in Seconds. Ship One Clean PR.',
      lead: 'Shield active traffic immediately while an isolated fix clears seven verification gates.',
      showHeaderInStage: true,
      stepLabels: ['Live Attack', 'Shield Armed', 'PR Ready'],
      beats: [
        {
          id: 'exploit-surge',
          indexLabel: '01',
          label: 'Live Attack',
        },
        {
          id: 'shield-worktree',
          indexLabel: '02',
          label: 'Shield Armed',
        },
        {
          id: 'trust-gates-pr',
          indexLabel: '03',
          label: 'PR Ready',
        },
      ],
    },
    finale: {
      cta: {
        heading: 'Ready When You Are.',
        body: 'See real exploits proven, live attacks blocked, and clean fixes ready for your sign-off.',
        keywords: ['Real Bugs Proven', '0% Legit Drop', '1-Click Draft PR'],
        ctaEnter: 'Enter Studio',
        ctaOpen: 'Open Studio',
      },
      footer: {
        tagline: 'Human-Centered Autonomous Security.',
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
          href: '#top',
          label: 'Tổng Quan',
          shortLabel: 'Tổng Quan',
        },
        {
          id: 'act-signals',
          href: '#act-signals',
          label: 'Chứng Thực',
          shortLabel: 'Chứng Thực',
        },
        {
          id: 'office-stage',
          href: '#office-stage',
          label: 'Sàn 3D',
          shortLabel: 'Sàn 3D',
        },
        {
          id: 'act-shield-trust',
          href: '#act-shield-trust',
          label: 'Lá Chắn',
          shortLabel: 'Lá Chắn',
        },
        {
          id: 'act-workforce',
          href: '#act-workforce',
          label: 'Đội Ngũ',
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
      eyebrow: 'HỒI 01',
      heading: 'Từ Tín Hiệu Tới Bằng Chứng.',
      lead: 'Mọi lỗ hổng đều được kiểm chứng ngoại tuyến trước khi báo động kỹ sư.',
      showHeaderInStage: false,
      stepLabels: ['Lọc Nhiễu', 'Bản Đồ', 'Kiểm Chứng'],
      beats: [
        {
          id: 'signals-intake',
          indexLabel: '01',
          label: 'Lọc Nhiễu',
        },
        {
          id: 'graphify-ast',
          indexLabel: '02',
          label: 'Bản Đồ',
        },
        {
          id: 'docker-oracle',
          indexLabel: '03',
          label: 'Kiểm Chứng',
        },
      ],
    },
    act3Shield: {
      eyebrow: 'HỒI 03',
      heading: 'Chặn Trong Tích Tắc. Mở Một PR Sạch.',
      lead: 'Lá chắn chặn tấn công tức thì trong khi bản vá cô lập vượt qua bảy cổng kiểm chứng.',
      showHeaderInStage: true,
      stepLabels: ['Đang Tấn Công', 'Bật Lá Chắn', 'Sẵn Sàng PR'],
      beats: [
        {
          id: 'exploit-surge',
          indexLabel: '01',
          label: 'Đang Tấn Công',
        },
        {
          id: 'shield-worktree',
          indexLabel: '02',
          label: 'Bật Lá Chắn',
        },
        {
          id: 'trust-gates-pr',
          indexLabel: '03',
          label: 'Sẵn Sàng PR',
        },
      ],
    },
    finale: {
      cta: {
        heading: 'Sẵn Sàng Bảo Vệ Hệ Thống.',
        body: 'Theo dõi lỗi thật được chứng minh, tấn công sống bị chặn và bản vá sạch chờ bạn duyệt.',
        keywords: ['Chứng Minh Lỗi Thật', '0% Chặn Nhầm', '1-Click Draft PR'],
        ctaEnter: 'Vào Studio',
        ctaOpen: 'Mở Studio',
      },
      footer: {
        tagline: 'Đội Ngũ An Ninh Tự Chủ Lấy Con Người Làm Trung Tâm.',
        ctaEnter: 'Vào Studio',
        ctaOpen: 'Mở Studio',
      },
    },
  },
};
