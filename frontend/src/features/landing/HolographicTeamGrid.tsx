import { useState } from 'react';
import { Shield } from 'lucide-react';
import { avatarSrcForRole } from '@/shared/assets/workerAvatars';
import { SHOWCASE_WORKERS, type ShowcaseWorker } from './landingShowcaseData';

export interface HolographicTeamGridProps {
  onFocusWorkerInOffice?: (workerSlug: string) => void;
  locale?: 'en' | 'vi';
}

interface WorkerLocalizedFields {
  roleTitle: string;
  roleTag: string;
  pod: string;
  iamScope: string;
  superpower: string;
}

interface TeamGridLocaleCopy {
  heading: string;
  subtitle: string;
  iamScopeLabel: string;
  focusButton: string;
  rosterAriaLabel: string;
  selectAriaPrefix: string;
  tierLabels: Record<'fast' | 'strong', string>;
  workersBySlug: Record<string, WorkerLocalizedFields>;
}

const TEAM_GRID_COPY: Record<'en' | 'vi', TeamGridLocaleCopy> = {
  en: {
    heading: 'Meet the Eight Specialists',
    subtitle:
      'Fixed response roster with persistent identity, bounded IAM grants, and zero cross-role privilege creep.',
    iamScopeLabel: 'IAM Scope',
    focusButton: 'Focus Desk in 3D ↑',
    rosterAriaLabel: 'Core security response specialists',
    selectAriaPrefix: 'Select',
    tierLabels: {
      fast: 'Fast',
      strong: 'Strong',
    },
    workersBySlug: {},
  },
  vi: {
    heading: 'Gặp Gỡ Tám Chuyên Gia Bảo Mật',
    subtitle:
      'Đội hình cố định với danh tính bền vững, quyền IAM giới hạn chặt chẽ và kiểm soát phê duyệt theo từng hành động.',
    iamScopeLabel: 'Phạm vi IAM',
    focusButton: 'Xem Bàn Trong Sàn 3D ↑',
    rosterAriaLabel: 'Danh sách tám chuyên gia ứng phó bảo mật cốt lõi',
    selectAriaPrefix: 'Chọn',
    tierLabels: {
      fast: 'Nhanh (Fast)',
      strong: 'Chuyên sâu (Strong)',
    },
    workersBySlug: {
      'threat-intel-analyst': {
        roleTitle: 'Chuyên Viên Tình Báo Mối Đe Dọa',
        roleTag: 'Tiếp Nhận CVE / OSV',
        pod: 'Khối Phát Hiện A',
        iamScope: 'intel:advisory:read, không quyền sandbox hay ghi mã nguồn',
        superpower:
          'Chuẩn hóa cảnh báo CVE và GHSA thành hồ sơ mã nguồn xác thực trước khi phiên kiểm toán khởi chạy.',
      },
      'triage-hunt-analyst': {
        roleTitle: 'Chuyên Viên Sàng Lọc & Săn Lỗi',
        roleTag: 'Săn Bất Thường Lưu Lượng',
        pod: 'Khối Phát Hiện A',
        iamScope: 'monitoring:traffic:read, dữ liệu PII đã ẩn danh',
        superpower:
          'Gom cụm lưu lượng bất thường từ Shield Gateway và đối chiếu với các lỗ hổng đã xác nhận.',
      },
      'recon-threat-modeler': {
        roleTitle: 'Kỹ Sư Trinh Sát & Mô Hình Hóa',
        roleTag: 'Security Graphify',
        pod: 'Khối Phát Hiện A',
        iamScope: 'workspace:files:read, phân tích AST 0 token LLM',
        superpower:
          'Dựng đường đi từ ENTRY đến SINK trên Security Graphify và loại bỏ các route mồi nhử có guard.',
      },
      'red-team-verifier': {
        roleTitle: 'Chuyên Gia Tấn Công Red Team',
        roleTag: 'Chứng Minh Khai Thác',
        pod: 'Khối Xác Minh B',
        iamScope: 'sandbox:exec:run, bị chặn ghi vào worktree vá lỗi',
        superpower:
          'Khởi chạy toàn bộ ứng dụng trong Docker --network=none để tái hiện lỗi thật trước khi sửa mã.',
      },
      'patch-engineer': {
        roleTitle: 'Kỹ Sư Vá Lỗi Blue Team',
        roleTag: 'Vá Lỗi Trên Worktree',
        pod: 'Khối Xác Minh B',
        iamScope: 'worktree:write, cô lập 1 lỗ hổng / 1 nhánh riêng',
        superpower:
          'Viết bản vá tối thiểu đúng nguyên nhân gốc cùng kiểm thử hồi quy mới trong git worktree cô lập.',
      },
      'containment-officer': {
        roleTitle: 'Sĩ Quan Cô Lập Shield',
        roleTag: 'Lá Chắn Gateway :4330',
        pod: 'Khối Xác Minh B',
        iamScope: 'containment:propose, bắt buộc con người phê duyệt',
        superpower:
          'Đề xuất luật chặn tức thời trên Shield Gateway :4330 với TTL giới hạn chặt theo route.',
      },
      arbiter: {
        roleTitle: 'Trọng Tài Kiểm Chứng Độc Lập',
        roleTag: 'Chấm Điểm Held-Out',
        pod: 'Khối Phát Hiện A',
        iamScope: 'sandbox:exec:run, đánh giá bộ test ẩn độc lập',
        superpower:
          'Chấm điểm khai thác Red và bản vá Blue một cách tất định trên bộ kiểm thử held-out bị đóng băng.',
      },
      'security-gatekeeper': {
        roleTitle: 'Người Gác Cổng Bảo Mật',
        roleTag: 'Trust Gate G1-G7',
        pod: 'Khối Phát Hiện A',
        iamScope: 'approval:request, giới hạn trần phê duyệt bản vá',
        superpower:
          'Thực thi đủ 7 cổng Trust Gate đóng kín và gắn chữ ký SHA256 dùng một lần trước khi mở Draft PR.',
      },
    },
  },
};

const DEFAULT_WORKER: ShowcaseWorker = {
  slug: 'threat-intel-analyst',
  roleTitle: 'Threat Intel Analyst',
  roleTag: 'Advisory Intake',
  pod: 'Detect Pod A',
  tier: 'fast',
  deskId: 'desk-a-01',
  iamScope: 'intel:advisory:read, no sandbox or SCM write',
  superpower:
    'Normalizes CVE and GHSA advisories into verified symbol digests before execution starts.',
  featured: false,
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
  const activeWorker = resolveWorkerBySlug(activeSlug);
  const activeLocalized = copy.workersBySlug[activeWorker.slug];
  const activeTitle = activeLocalized?.roleTitle ?? activeWorker.roleTitle;
  const activeTag = activeLocalized?.roleTag ?? activeWorker.roleTag;
  const activePod = activeLocalized?.pod ?? activeWorker.pod;
  const activeIamScope = activeLocalized?.iamScope ?? activeWorker.iamScope;
  const activeSuperpower = activeLocalized?.superpower ?? activeWorker.superpower;

  const activeAvatarSrc = avatarSrcForRole(activeWorker.roleTitle);
  const featuredWorkers = SHOWCASE_WORKERS.filter((worker) => worker.featured).slice(0, 3);
  const tierLabel = copy.tierLabels[activeWorker.tier];

  return (
    <div className="mx-auto max-w-7xl px-5 sm:px-8" data-reveal="">
      <div className="max-w-2xl">
        <h2
          className="text-3xl font-bold tracking-[-0.03em] text-[#f4f4f5] sm:text-4xl"
          style={{ textWrap: 'balance' }}
        >
          {copy.heading}
        </h2>
        <p className="mt-2.5 text-base leading-relaxed text-[#a1a1aa]">{copy.subtitle}</p>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-12 lg:items-stretch">
        <div className="landing-glass flex flex-col justify-between rounded-3xl p-6 sm:p-8 lg:col-span-7">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
            {activeAvatarSrc ? (
              <img
                src={activeAvatarSrc}
                alt={activeTitle}
                width={208}
                height={208}
                className="h-52 w-52 shrink-0 rounded-2xl bg-[#111114] object-cover p-2"
              />
            ) : (
              <div className="flex h-52 w-52 shrink-0 items-center justify-center rounded-2xl bg-[#111114] text-3xl font-bold text-[#f4f4f5]">
                {workerInitials(activeWorker.roleTitle)}
              </div>
            )}

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center rounded-full bg-[#111114] px-3 py-1 text-sm font-medium text-[#fb923c]">
                  {activeTag}
                </span>
                <span className="text-sm font-medium text-[#a1a1aa]">
                  {activePod} · {tierLabel}
                </span>
              </div>

              <h3 className="mt-3 text-2xl font-bold tracking-[-0.02em] text-[#f4f4f5] sm:text-3xl">
                {activeTitle}
              </h3>

              <p className="mt-2.5 text-[17px] leading-snug text-[#e4e4e7]">
                {activeSuperpower}
              </p>

              <div className="mt-3.5 inline-flex max-w-full items-center gap-2 rounded-xl bg-[#111114] px-3 py-1.5 text-xs text-[#e4e4e7]">
                <Shield className="h-3.5 w-3.5 shrink-0 text-[#34d399]" aria-hidden="true" />
                <span className="font-semibold text-[#a1a1aa]">{copy.iamScopeLabel}:</span>
                <span className="truncate font-mono text-[#f4f4f5]">{activeIamScope}</span>
              </div>

              <div className="mt-5">
                <button
                  type="button"
                  onClick={() => onFocusWorkerInOffice?.(activeWorker.slug)}
                  className="inline-flex cursor-pointer items-center rounded-full bg-[#f97316] px-5 py-2.5 text-sm font-semibold text-[#0a1020] transition-[background-color,transform] duration-150 ease-[var(--ease-out)] hover:bg-[#fb923c] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100"
                >
                  {copy.focusButton}
                </button>
              </div>
            </div>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {featuredWorkers.map((thumb) => {
              const thumbSrc = avatarSrcForRole(thumb.roleTitle);
              const thumbTitle = copy.workersBySlug[thumb.slug]?.roleTitle ?? thumb.roleTitle;
              const isSelected = thumb.slug === activeWorker.slug;
              return (
                <button
                  key={thumb.slug}
                  type="button"
                  aria-label={`${copy.selectAriaPrefix} ${thumbTitle}`}
                  aria-pressed={isSelected}
                  onClick={() => setActiveSlug(thumb.slug)}
                  className={`flex cursor-pointer flex-col items-center gap-2 rounded-2xl p-3 transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 ${
                    isSelected
                      ? 'bg-[#1f1f24]'
                      : 'bg-[#111114] hover:bg-[#17171b]'
                  }`}
                >
                  {thumbSrc ? (
                    <img
                      src={thumbSrc}
                      alt={thumbTitle}
                      width={148}
                      height={132}
                      loading="lazy"
                      decoding="async"
                      className="h-[132px] w-[148px] rounded-xl bg-[#111114] object-contain"
                    />
                  ) : (
                    <span className="flex h-[132px] w-[148px] items-center justify-center rounded-xl bg-[#111114] text-lg font-bold text-[#f4f4f5]">
                      {workerInitials(thumb.roleTitle)}
                    </span>
                  )}
                  <span
                    className={`text-center text-sm font-semibold leading-tight ${
                      isSelected ? 'text-[#fb923c]' : 'text-[#e4e4e7]'
                    }`}
                  >
                    {thumbTitle}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div
          data-ui
          role="listbox"
          aria-label={copy.rosterAriaLabel}
          className="landing-glass flex flex-col justify-between gap-1.5 rounded-3xl p-4 sm:p-5 lg:col-span-5"
        >
          {SHOWCASE_WORKERS.map((worker) => {
            const isActive = worker.slug === activeWorker.slug;
            const avatarSrc = avatarSrcForRole(worker.roleTitle);
            const workerLocalized = copy.workersBySlug[worker.slug];
            const workerTitle = workerLocalized?.roleTitle ?? worker.roleTitle;
            const workerPod = workerLocalized?.pod ?? worker.pod;
            const workerTierLabel = copy.tierLabels[worker.tier];

            return (
              <button
                key={worker.slug}
                type="button"
                role="option"
                aria-selected={isActive}
                onClick={() => setActiveSlug(worker.slug)}
                onMouseEnter={() => setActiveSlug(worker.slug)}
                onFocus={() => setActiveSlug(worker.slug)}
                className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-left transition-[background-color,color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.99] motion-reduce:transition-none motion-reduce:active:scale-100 ${
                  isActive ? 'bg-[#1f1f24]' : 'bg-transparent hover:bg-[#17171b]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  {avatarSrc ? (
                    <img
                      src={avatarSrc}
                      alt={workerTitle}
                      width={40}
                      height={40}
                      loading="lazy"
                      decoding="async"
                      className="h-10 w-10 shrink-0 rounded-xl bg-[#111114] object-cover p-0.5"
                    />
                  ) : (
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#111114] text-sm font-bold text-[#f4f4f5]">
                      {workerInitials(worker.roleTitle)}
                    </span>
                  )}

                  <div className="min-w-0">
                    <div
                      className={`truncate text-[15px] font-semibold ${
                        isActive ? 'text-[#f4f4f5]' : 'text-zinc-200'
                      }`}
                    >
                      {workerTitle}
                    </div>
                    <div className="truncate text-[13px] text-[#a1a1aa]">
                      {workerPod} · {workerTierLabel}
                    </div>
                  </div>
                </div>

                <span
                  aria-hidden="true"
                  className={`h-2 w-6 shrink-0 rounded-full transition-colors duration-150 motion-reduce:transition-none ${
                    isActive ? 'bg-[#f97316]' : 'bg-zinc-800'
                  }`}
                />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
