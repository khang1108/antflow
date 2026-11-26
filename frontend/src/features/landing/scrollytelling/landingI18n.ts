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
  eyebrow: string;
  title: string;
  summary: string;
  detail: string;
  artifactLabel: string;
  metricLabel: string;
  metricValue: string;
}

export interface LandingChapterCopy {
  eyebrow: string;
  heading: string;
  lead: string;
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
      body: string;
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
      eyebrow: 'ACT 01 · SIGNAL TO EXPLOIT PROOF',
      heading: 'Three Signal Feeds. Zero Guesswork.',
      lead: 'AntFlow correlates live advisories, repo diffs, and Shield traffic, prunes guarded decoys at zero LLM cost, and proves every bug inside an offline Docker sandbox.',
      stepPrefix: 'Stage',
      beats: [
        {
          id: 'signals-intake',
          indexLabel: '01',
          code: 'SIG',
          eyebrow: 'Three Signal Sources -> ExploitSubject',
          title: 'Converge CVE, Audit & Traffic Signals',
          summary:
            'OSV/CVE Watchdog advisories, Diff/Scheduled Audits, and Shield :4330 traffic clusters normalize into one scoped ExploitSubject bound to antflow.target.json.',
          detail:
            'Default-deny IAM scopes the WorkSession and loads only synthetic .env.sandbox values before any specialist runs.',
          artifactLabel: 'ExploitSubject + WorkSession',
          metricLabel: 'Sources',
          metricValue: '3 Feeds Unified',
        },
        {
          id: 'graphify-ast',
          indexLabel: '02',
          code: 'AST',
          eyebrow: 'Security Graphify & FleetKnowledgeGraph',
          title: 'Prune Decoys at Zero LLM Tokens',
          summary:
            'Native TypeScript Compiler API and Python AST stitch cross-repo ENTRY_*, GUARDED_BY, and SINK_* paths across FleetKnowledgeGraph before calling any model.',
          detail:
            'Routes protected by verified GUARDED_BY middleware are eliminated deterministically while sharedStateContention exposes real race surfaces.',
          artifactLabel: 'ThreatModelArtifact',
          metricLabel: 'Graph Pass',
          metricValue: '0 LLM Tokens',
        },
        {
          id: 'docker-oracle',
          indexLabel: '03',
          code: 'RED',
          eyebrow: 'Hardened Docker PoC & FrozenImpactOracle',
          title: 'Prove Exploitability Offline on HEAD',
          summary:
            'Red Team boots the full target inside --network=none --cap-drop=ALL --read-only Docker to execute a reproducible PoC against HEAD.',
          detail:
            'The confirmed impact trace locks into an immutable SHA-256 FrozenImpactOracle so no downstream patch can move the goalpost.',
          artifactLabel: 'FrozenImpactOracle (SHA-256)',
          metricLabel: 'Sandbox',
          metricValue: '--network=none',
        },
      ],
    },
    act3Shield: {
      eyebrow: 'ACT 03 · CONTAINMENT TO DRAFT PR',
      heading: 'Block Live Attacks. Ship Isolated Fixes.',
      lead: 'While Shield Gateway :4330 stops active exploits with zero collateral drops, each confirmed finding is patched in its own worktree and gated before opening a Draft PR.',
      stepPrefix: 'Gate',
      beats: [
        {
          id: 'exploit-surge',
          indexLabel: '01',
          code: 'SURGE',
          eyebrow: 'Live Exploit Surge on HEAD',
          title: '100% Attack Pass Across Multi-Repo Flows',
          summary:
            'Unpatched HEAD targets pass 100% of verified exploit payloads across HTTP, Kafka, OAuth, and gRPC boundaries in finledger-pay, superapp-mini-gateway, and docflow-vault-py.',
          detail:
            'Legitimate traffic remains untouched at 40 rps as the sandbox isolates the exact exploit signature and sink call stack.',
          artifactLabel: 'HEAD Exploit Replay',
          metricLabel: 'Attack Pass (HEAD)',
          metricValue: '100% Confirmed',
        },
        {
          id: 'shield-worktree',
          indexLabel: '02',
          code: 'SHIELD',
          eyebrow: 'Shield :4330 + Isolated Worktree Patch',
          title: '100% -> 0% Attack Leak, 0% Legit Dropped',
          summary:
            'A human-approved Shield :4330 containment rule drops malicious requests from 100% to 0% with zero legitimate traffic loss while Blue patches an isolated per-finding git worktree.',
          detail:
            'Each finding receives its own antflow/fix-* branch and runs through the Dual Execution Oracle without modifying pre-existing tests.',
          artifactLabel: 'Shield :4330 + Worktree Branch',
          metricLabel: 'Legit Dropped',
          metricValue: '0% Collateral',
        },
        {
          id: 'trust-gates-pr',
          indexLabel: '03',
          code: 'G1-G7',
          eyebrow: '7 Trust Gates + Single-Use Human PR Sign-Off',
          title: '1 Finding = 1 Worktree = 1 GitHub Draft PR',
          summary:
            'Every fix clears all 7 fail-closed Trust Gates (G1-G7), including hidden held_out variant mutations and test-guard integrity, before requesting single-use SHA256 approval.',
          detail:
            'Human sign-off opens one real GitHub Draft PR per confirmed bug alongside an immutable TT-77 / TT-50 compliance pack.',
          artifactLabel: '1 Draft PR + TT-77 / TT-50 Pack',
          metricLabel: 'Trust Gates',
          metricValue: '7 / 7 Fail-Closed',
        },
      ],
    },
    finale: {
      cta: {
        heading: 'Ready When You Are',
        body: 'Open the live Digital Workforce Studio to trace real bugs proven in Docker, live attacks shielded at :4330, and clean worktree fixes awaiting your approval.',
        ctaEnter: 'Enter Studio',
        ctaOpen: 'Open Studio',
      },
      footer: {
        tagline:
          'AntFlow Digital Workforce Studio. Real exploits proven offline, live attacks contained at :4330, isolated fixes verified for human sign-off.',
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
      eyebrow: 'HỒI 01 · TỪ TÍN HIỆU ĐẾN BẰNG CHỨNG',
      heading: 'Ba Nguồn Tín Hiệu. Không Phỏng Đoán.',
      lead: 'AntFlow hợp nhất cảnh báo CVE, kiểm tra diff và lưu lượng Shield, loại bỏ nhiễu GUARDED_BY với 0 token LLM, rồi chứng minh lỗi trong Docker cách ly.',
      stepPrefix: 'Bước',
      beats: [
        {
          id: 'signals-intake',
          indexLabel: '01',
          code: 'SIG',
          eyebrow: '3 Nguồn Tín Hiệu -> ExploitSubject',
          title: 'Hội Tụ CVE, Audit & Lưu Lượng :4330',
          summary:
            'Cảnh báo OSV/CVE Watchdog, Diff/Scheduled Audit và cụm lưu lượng Shield :4330 được chuẩn hóa thành một ExploitSubject gắn với antflow.target.json.',
          detail:
            'Cơ chế IAM mặc định từ chối (default-deny) chỉ nạp biến giả lập .env.sandbox trước khi bất kỳ nhân sự số nào thực thi.',
          artifactLabel: 'ExploitSubject + WorkSession',
          metricLabel: 'Nguồn Đầu Vào',
          metricValue: '3 Luồng Hợp Nhất',
        },
        {
          id: 'graphify-ast',
          indexLabel: '02',
          code: 'AST',
          eyebrow: 'Security Graphify & FleetKnowledgeGraph',
          title: 'Loại Bỏ Bẫy Giả Với 0 Token LLM',
          summary:
            'Trình phân tích TypeScript Compiler API và Python AST dựng đồ thị ENTRY_*, GUARDED_BY và SINK_* xuyên nhiều repo trên FleetKnowledgeGraph trước khi gọi AI.',
          detail:
            'Các nhánh đã có middleware GUARDED_BY hợp lệ bị cắt bỏ tất định, chỉ giữ lại đường tấn công thật và điểm tranh chấp sharedStateContention.',
          artifactLabel: 'ThreatModelArtifact',
          metricLabel: 'Chi Phí Đồ Thị',
          metricValue: '0 Token LLM',
        },
        {
          id: 'docker-oracle',
          indexLabel: '03',
          code: 'RED',
          eyebrow: 'Docker PoC Cách Ly & FrozenImpactOracle',
          title: 'Chứng Minh Khai Thác Trên HEAD Ngoại Tuyến',
          summary:
            'Red Team khởi chạy toàn bộ ứng dụng trong Docker --network=none --cap-drop=ALL --read-only để tái lập PoC xác thực trên nhánh HEAD.',
          detail:
            'Dấu vết khai thác được khóa cứng bằng mã băm SHA-256 FrozenImpactOracle bất biến để mọi bản vá sau này phải vượt qua đúng bài kiểm tra gốc.',
          artifactLabel: 'FrozenImpactOracle (SHA-256)',
          metricLabel: 'Sandbox',
          metricValue: '--network=none',
        },
      ],
    },
    act3Shield: {
      eyebrow: 'HỒI 03 · LÁ CHẮN & CỔNG TIN CẬY',
      heading: 'Chặn Tấn Công Sống. Đẩy Bản Vá Sạch.',
      lead: 'Khi Shield Gateway :4330 chặn đứng luồng khai thác mà không ảnh hưởng người dùng thật, từng lỗi xác thực được vá riêng trên worktree độc lập trước khi mở Draft PR.',
      stepPrefix: 'Cổng',
      beats: [
        {
          id: 'exploit-surge',
          indexLabel: '01',
          code: 'SURGE',
          eyebrow: 'Đợt Tấn Công Thực Tế Trên HEAD',
          title: '100% Payload Vượt Qua Trên Chuỗi Đa Repo',
          summary:
            'Trên nhánh HEAD chưa vá, 100% payload khai thác đi xuyên ranh giới HTTP, Kafka, OAuth và gRPC giữa finledger-pay, superapp-mini-gateway và docflow-vault-py.',
          detail:
            'Lưu lượng hợp lệ vẫn giữ ổn định ở 40 rps trong khi sandbox ghi nhận chính xác chữ ký tấn công và điểm gọi sink.',
          artifactLabel: 'Tái Lập Tấn Công HEAD',
          metricLabel: 'Tỷ Lệ Vượt Qua HEAD',
          metricValue: '100% Xác Thực',
        },
        {
          id: 'shield-worktree',
          indexLabel: '02',
          code: 'SHIELD',
          eyebrow: 'Shield :4330 + Worktree Độc Lập Từng Lỗi',
          title: 'Rò Rỉ Giảm 100% -> 0%, 0% Chặn Nhầm',
          summary:
            'Quy tắc Shield :4330 được con người phê duyệt hạ tỷ lệ lọt tấn công từ 100% xuống 0% với 0% chặn nhầm lưu lượng sạch, song song Blue vá code trong git worktree riêng.',
          detail:
            'Mỗi lỗ hổng có nhánh antflow/fix-* độc lập và chạy Dual Execution Oracle mà không được sửa các file test có sẵn.',
          artifactLabel: 'Shield :4330 + Nhánh Worktree',
          metricLabel: 'Chặn Nhầm Sạch',
          metricValue: '0% Ảnh Hưởng',
        },
        {
          id: 'trust-gates-pr',
          indexLabel: '03',
          code: 'G1-G7',
          eyebrow: '7 Cổng Tin Cậy + Phê Duyệt SHA256 Một Lần',
          title: '1 Lỗi = 1 Worktree = 1 GitHub Draft PR',
          summary:
            'Mỗi bản vá phải vượt 7 cổng fail-closed (G1-G7), bao gồm bộ biến thể ẩn held_out và kiểm tra test-guard, trước khi xin phê duyệt SHA256 dùng một lần.',
          detail:
            'Xác nhận của kỹ sư mở đúng một GitHub Draft PR cho từng lỗi đã chứng minh cùng hồ sơ tuân thủ TT-77 / TT-50.',
          artifactLabel: '1 Draft PR + Hồ Sơ TT-77 / TT-50',
          metricLabel: 'Cổng Tin Cậy',
          metricValue: '7 / 7 Fail-Closed',
        },
      ],
    },
    finale: {
      cta: {
        heading: 'Sẵn Sàng Khi Bạn Muốn',
        body: 'Mở Studio trực tiếp để theo dõi lỗi thật được chứng minh trong Docker, tấn công sống bị chặn tại :4330 và các bản vá sạch chờ bạn duyệt.',
        ctaEnter: 'Vào Studio',
        ctaOpen: 'Mở Studio',
      },
      footer: {
        tagline:
          'AntFlow Digital Workforce Studio. Chứng minh lỗ hổng ngoại tuyến, chặn tấn công tại :4330, kiểm định bản vá độc lập cho con người phê duyệt.',
        ctaEnter: 'Vào Studio',
        ctaOpen: 'Mở Studio',
      },
    },
  },
};
