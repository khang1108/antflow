import { useState } from 'react';
import { avatarSrcForRole } from '@/shared/assets/workerAvatars';
import { SHOWCASE_WORKERS, type ShowcaseWorker } from './landingShowcaseData';

export interface HolographicTeamGridProps {
  onFocusWorkerInOffice?: (workerSlug: string) => void;
  locale?: 'en' | 'vi';
}

interface WorkerHumanProfile {
  shortName: string;
  roleTitle: string;
  roleTag: string;
  summary: string;
}

interface TeamGridLocaleCopy {
  heading: string;
  focusButton: string;
  rosterAriaLabel: string;
  selectAriaPrefix: string;
  workersBySlug: Record<string, WorkerHumanProfile>;
}

const TEAM_GRID_COPY: Record<'en' | 'vi', TeamGridLocaleCopy> = {
  en: {
    heading: 'Meet the Eight Specialists',
    focusButton: 'Focus Desk in 3D ↑',
    rosterAriaLabel: 'Eight security specialists',
    selectAriaPrefix: 'Select',
    workersBySlug: {
      'threat-intel-analyst': {
        shortName: 'Intel',
        roleTitle: 'Threat Intel Analyst',
        roleTag: 'Advisory Intake',
        summary:
          'Turns incoming security advisories into clear, prioritized checks before any work begins.',
      },
      'triage-hunt-analyst': {
        shortName: 'Triage',
        roleTitle: 'Triage & Hunt Analyst',
        roleTag: 'Traffic Triage',
        summary:
          'Spots suspicious traffic bursts while keeping every customer detail private.',
      },
      'recon-threat-modeler': {
        shortName: 'Recon',
        roleTitle: 'Recon & Threat Modeler',
        roleTag: 'Path Mapping',
        summary:
          'Traces how requests travel across services and automatically discards routes that are already safely guarded.',
      },
      'red-team-verifier': {
        shortName: 'Red Team',
        roleTitle: 'Red Team Operator',
        roleTag: 'Exploit Verification',
        summary:
          'Proves whether a weakness is truly exploitable inside an offline container before anyone edits code.',
      },
      'patch-engineer': {
        shortName: 'Blue Team',
        roleTitle: 'Blue Team Engineer',
        roleTag: 'Fix Engineering',
        summary:
          'Writes a focused root-cause fix and regression test in a dedicated branch without bundling unrelated changes.',
      },
      'containment-officer': {
        shortName: 'Shield',
        roleTitle: 'Containment Officer',
        roleTag: 'Live Shielding',
        summary:
          'Prepares targeted traffic rules for human approval to stop active attacks without disrupting real users.',
      },
      arbiter: {
        shortName: 'Arbiter',
        roleTitle: 'Arbiter',
        roleTag: 'Independent Judge',
        summary:
          'Independently tests every proposed fix against hidden attack variations so weak workarounds never slip through.',
      },
      'security-gatekeeper': {
        shortName: 'Gatekeeper',
        roleTitle: 'Security Gatekeeper',
        roleTag: 'Release Gatekeeper',
        summary:
          'Verifies all seven safety checks and prepares one clean pull request ready for your final sign-off.',
      },
    },
  },
  vi: {
    heading: 'Gặp Gỡ Tám Chuyên Gia Bảo Mật',
    focusButton: 'Xem Bàn Trong Sàn 3D ↑',
    rosterAriaLabel: 'Tám chuyên gia bảo mật',
    selectAriaPrefix: 'Chọn',
    workersBySlug: {
      'threat-intel-analyst': {
        shortName: 'Tình Báo',
        roleTitle: 'Chuyên Viên Tình Báo Mối Đe Dọa',
        roleTag: 'Tiếp Nhận Cảnh Báo',
        summary:
          'Chuyển các cảnh báo lỗ hổng mới thành danh sách kiểm tra rõ ràng trước khi đội ngũ bắt đầu xử lý.',
      },
      'triage-hunt-analyst': {
        shortName: 'Sàng Lọc',
        roleTitle: 'Chuyên Viên Sàng Lọc & Săn Lỗi',
        roleTag: 'Theo Dõi Lưu Lượng',
        summary:
          'Phát hiện các đột biến lưu lượng đáng ngờ trong khi vẫn giữ kín toàn bộ thông tin cá nhân của khách hàng.',
      },
      'recon-threat-modeler': {
        shortName: 'Trinh Sát',
        roleTitle: 'Kỹ Sư Trinh Sát & Bản Đồ Lỗi',
        roleTag: 'Vẽ Đường Khai Thác',
        summary:
          'Lần theo đường đi của yêu cầu qua các dịch vụ và tự động loại bỏ những nhánh đã được bảo vệ an toàn.',
      },
      'red-team-verifier': {
        shortName: 'Red Team',
        roleTitle: 'Chuyên Gia Tấn Công Red Team',
        roleTag: 'Chứng Minh Lỗ Hổng',
        summary:
          'Kiểm chứng lỗ hổng có thật hay không bên trong môi trường cô lập trước khi bất kỳ ai chạm vào mã nguồn.',
      },
      'patch-engineer': {
        shortName: 'Blue Team',
        roleTitle: 'Kỹ Sư Vá Lỗi Blue Team',
        roleTag: 'Kỹ Sư Bản Vá',
        summary:
          'Viết bản vá tận gốc cùng bài kiểm thử hồi quy trên một nhánh riêng biệt, không gộp lẫn thay đổi khác.',
      },
      'containment-officer': {
        shortName: 'Lá Chắn',
        roleTitle: 'Sĩ Quan Cô Lập Shield',
        roleTag: 'Bảo Vệ Lưu Lượng',
        summary:
          'Chuẩn bị luật chặn lưu lượng chính xác chờ con người duyệt để ngăn tấn công mà không làm gián đoạn khách thật.',
      },
      arbiter: {
        shortName: 'Trọng Tài',
        roleTitle: 'Trọng Tài Kiểm Chứng Độc Lập',
        roleTag: 'Kiểm Định Độc Lập',
        summary:
          'Kiểm tra độc lập mọi bản vá với các biến thể tấn công ẩn để đảm bảo không có giải pháp đối phó nào lọt qua.',
      },
      'security-gatekeeper': {
        shortName: 'Gác Cổng',
        roleTitle: 'Người Gác Cổng Bảo Mật',
        roleTag: 'Kiểm Duyệt Phát Hành',
        summary:
          'Xác nhận đủ bảy bước kiểm tra an toàn và chuẩn bị một bản vá sạch sẽ sẵn sàng chờ bạn ký duyệt.',
      },
    },
  },
};

const DEFAULT_WORKER: ShowcaseWorker = {
  slug: 'recon-threat-modeler',
  roleTitle: 'Recon & Threat Modeler',
  roleTag: 'Path Mapping',
  pod: 'Detect Pod A',
  tier: 'fast',
  deskId: 'desk-a-03',
  iamScope: '',
  superpower: '',
  featured: true,
};

function resolveWorkerBySlug(slug: string): ShowcaseWorker {
  return (
    SHOWCASE_WORKERS.find((worker) => worker.slug === slug) ??
    SHOWCASE_WORKERS[0] ??
    DEFAULT_WORKER
  );
}

function workerInitials(roleTitle: string): string {
  return roleTitle
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
}

export function HolographicTeamGrid({
  onFocusWorkerInOffice,
  locale = 'en',
}: HolographicTeamGridProps) {
  const [activeSlug, setActiveSlug] = useState<string>(
    SHOWCASE_WORKERS[2]?.slug ?? DEFAULT_WORKER.slug,
  );

  const copy = TEAM_GRID_COPY[locale];
  const resolvedIndex = SHOWCASE_WORKERS.findIndex((worker) => worker.slug === activeSlug);
  const activeIndex = resolvedIndex >= 0 ? resolvedIndex : 2;
  const activeWorker = SHOWCASE_WORKERS[activeIndex] ?? resolveWorkerBySlug(activeSlug);

  return (
    <div className="mx-auto max-w-5xl px-5 sm:px-8" data-reveal="">
      <h2
        className="text-center text-3xl font-bold tracking-[-0.03em] text-[#f4f4f5] sm:text-5xl"
        style={{ textWrap: 'balance' }}
      >
        {copy.heading}
      </h2>

      {/* Centered 8-avatar strip (all 8 specialists rendered once) */}
      <div
        role="listbox"
        aria-label={copy.rosterAriaLabel}
        className="mx-auto mt-8 grid max-w-4xl grid-cols-4 gap-3 sm:grid-cols-8"
      >
        {SHOWCASE_WORKERS.map((worker) => {
          const isActive = worker.slug === activeWorker.slug;
          const profile = copy.workersBySlug[worker.slug];
          const workerTitle = profile?.roleTitle ?? worker.roleTitle;
          const shortName = profile?.shortName ?? worker.roleTitle;
          const avatarSrc = avatarSrcForRole(worker.roleTitle);

          return (
            <button
              key={worker.slug}
              type="button"
              role="option"
              aria-selected={isActive}
              aria-label={`${copy.selectAriaPrefix} ${workerTitle}`}
              onClick={() => setActiveSlug(worker.slug)}
              onFocus={() => setActiveSlug(worker.slug)}
              className={`group flex cursor-pointer flex-col items-center gap-2 rounded-2xl border p-2.5 text-center transition-[background-color,border-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 ${
                isActive
                  ? 'border-[#fb923c]/60 bg-[#1f1f24]'
                  : 'border-white/[0.06] bg-[#111114] [@media(hover:hover)_and_(pointer:fine)]:hover:border-white/15 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[#17171b]'
              }`}
            >
              {avatarSrc ? (
                <img
                  src={avatarSrc}
                  alt=""
                  width={56}
                  height={56}
                  loading="lazy"
                  decoding="async"
                  className="h-14 w-14 rounded-xl bg-[#09090b] object-cover p-0.5"
                />
              ) : (
                <span className="flex h-14 w-14 items-center justify-center rounded-xl bg-[#09090b] text-sm font-bold text-[#f4f4f5]">
                  {workerInitials(worker.roleTitle)}
                </span>
              )}
              <span
                className={`w-full truncate text-xs font-medium ${
                  isActive ? 'text-[#fb923c]' : 'text-[#a1a1aa]'
                }`}
              >
                {shortName}
              </span>
            </button>
          );
        })}
      </div>

      {/* One spacious Spotlight Card (horizontal stacked crossfade across all 8 specialists) */}
      <div className="landing-glass mx-auto mt-6 max-w-3xl overflow-hidden rounded-3xl p-6 sm:p-8">
        <div className="keynote-stack">
          {SHOWCASE_WORKERS.map((worker, idx) => {
            const state = idx === activeIndex ? 'active' : idx < activeIndex ? 'before' : 'after';
            const isActive = state === 'active';
            const profile = copy.workersBySlug[worker.slug];
            const workerTitle = profile?.roleTitle ?? worker.roleTitle;
            const workerTag = profile?.roleTag ?? worker.roleTag;
            const workerSummary = profile?.summary ?? worker.superpower;
            const workerAvatarSrc = avatarSrcForRole(worker.roleTitle);

            return (
              <div
                key={worker.slug}
                data-state={state}
                aria-hidden={!isActive}
                className="keynote-h-stack-item flex flex-col items-center gap-6 text-center sm:flex-row sm:items-center sm:text-left"
              >
                {workerAvatarSrc ? (
                  <img
                    src={workerAvatarSrc}
                    alt={workerTitle}
                    width={112}
                    height={112}
                    className="h-28 w-28 shrink-0 rounded-2xl bg-[#111114] object-cover p-1.5"
                  />
                ) : (
                  <div className="flex h-28 w-28 shrink-0 items-center justify-center rounded-2xl bg-[#111114] text-2xl font-bold text-[#f4f4f5]">
                    {workerInitials(worker.roleTitle)}
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold uppercase tracking-[0.12em] text-[#fb923c]">
                    {workerTag}
                  </div>
                  <h3 className="mt-1.5 text-2xl font-bold tracking-[-0.02em] text-[#f4f4f5] sm:text-3xl">
                    {workerTitle}
                  </h3>
                  <p className="mt-2.5 text-sm leading-relaxed text-[#a1a1aa] sm:text-base">
                    {workerSummary}
                  </p>
                  <div className="mt-5">
                    <button
                      type="button"
                      tabIndex={isActive ? 0 : -1}
                      onClick={() => onFocusWorkerInOffice?.(worker.slug)}
                      className="inline-flex cursor-pointer items-center rounded-full bg-[#f97316] px-5 py-2.5 text-sm font-semibold text-[#0a1020] transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[#fb923c]"
                    >
                      {copy.focusButton}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
