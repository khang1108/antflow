import { Activity, ArrowRight, FileSearch, MoreVertical, Radar, ShieldCheck } from 'lucide-react';
import type { DigitalWorker } from '@domain/index';
import type {
  TelemetryRecentOperation,
  TelemetryWorkforceItem,
} from '@/shared/api/telemetryApi';
import type { AppRoute } from '@/store/useWorkforceStore';
import { SLUG_BY_ROLE_TITLE } from '@/features/office/state/placements';
import { avatarSrcForRole } from '@/shared/assets/workerAvatars';
import { Avatar } from '@/shared/ui/Avatar';
import { SegmentedMeter, type SegmentedMeterTone } from '@/shared/ui/SegmentedMeter';
import { formatStatusLabel } from '@/shared/ui/statusLabels';
import { formatShortDate } from './telemetryFormatters';

interface RecentOperationsTableProps {
  operations: TelemetryRecentOperation[];
  workers: DigitalWorker[];
  workforceTelemetry: TelemetryWorkforceItem[];
  onNavigate: (route: AppRoute) => void;
  onOpenIncident: (incidentId: string) => void;
}

const ROLE_TITLE_BY_SLUG: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(SLUG_BY_ROLE_TITLE).map(([roleTitle, slug]) => [slug, roleTitle]),
);

function sourceBadgeMeta(source: TelemetryRecentOperation['source']) {
  switch (source) {
    case 'cve':
      return {
        label: 'CVE Watchdog',
        boxClass: 'border border-amber-400/25 bg-amber-400/10 text-amber-300',
        Icon: Radar,
      };
    case 'audit':
      return {
        label: 'Code Audit',
        boxClass: 'border border-[#2b2b34] bg-[#181820] text-zinc-200',
        Icon: FileSearch,
      };
    case 'runtime':
      return {
        label: 'Runtime Signal',
        boxClass: 'border border-emerald-400/25 bg-emerald-400/10 text-emerald-300',
        Icon: Activity,
      };
  }
}

function statusPillClass(status: string): string {
  switch (status) {
    case 'resolved':
    case 'verified':
    case 'passed':
    case 'completed':
      return 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300';
    case 'escalated':
    case 'failed':
    case 'rolled_back':
    case 'reverted':
    case 'aborted':
      return 'border-rose-400/25 bg-rose-400/10 text-rose-300';
    case 'contained_remediating':
    case 'pr_opened':
    case 'awaiting_approval':
    case 'review':
      return 'border-amber-400/25 bg-amber-400/10 text-amber-300';
    case 'rolling_out':
    case 'exploiting':
    case 'triaging':
    case 'running':
      return 'border-sky-400/25 bg-sky-400/10 text-sky-300';
    default:
      return 'border-zinc-700/70 bg-zinc-800/70 text-zinc-300';
  }
}

function progressMeterTone(status: string, progressPct: number): SegmentedMeterTone {
  if (
    progressPct >= 100 ||
    status === 'resolved' ||
    status === 'verified' ||
    status === 'passed' ||
    status === 'completed'
  ) {
    return 'emerald';
  }
  if (
    status === 'escalated' ||
    status === 'failed' ||
    status === 'rolled_back' ||
    status === 'reverted' ||
    status === 'aborted'
  ) {
    return 'rose';
  }
  if (
    status === 'contained_remediating' ||
    status === 'pr_opened' ||
    status === 'awaiting_approval' ||
    status === 'review'
  ) {
    return 'amber';
  }
  return 'zinc';
}

function initialsFromSlug(slug: string): string {
  const parts = slug.split(/[-_]+/).filter(Boolean);
  if (parts.length === 0) return 'DW';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
}

function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'DW';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

export function RecentOperationsTable({
  operations,
  workers,
  workforceTelemetry,
  onNavigate,
  onOpenIncident,
}: RecentOperationsTableProps) {
  const resolveWorkerAvatar = (slug: string) => {
    const wt = workforceTelemetry.find((item) => item.slug === slug);
    const roleTitle = wt?.roleTitle ?? ROLE_TITLE_BY_SLUG[slug];
    const storeWorker = workers.find(
      (w) =>
        (wt && w.id === wt.workerId) ||
        SLUG_BY_ROLE_TITLE[w.role] === slug ||
        (roleTitle ? w.role === roleTitle : false),
    );

    const displayName = storeWorker?.name ?? wt?.displayName ?? roleTitle ?? slug;
    const initials =
      storeWorker?.initials ??
      (wt?.displayName ? initialsFromName(wt.displayName) : initialsFromSlug(slug));
    const src =
      storeWorker?.avatarUrl ?? (roleTitle ? avatarSrcForRole(roleTitle) : undefined);

    return {
      key: slug,
      displayName,
      initials,
      src,
      color: storeWorker?.accentColor,
    };
  };

  return (
    <section className="af-island af-island-hover flex flex-col p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
          Recent Security Operations
        </h2>
        <button
          type="button"
          onClick={() => onNavigate('incidents')}
          className="inline-flex items-center gap-1 rounded-full border border-[var(--border-input)] bg-[#18181f] px-3 py-1 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-600 hover:text-zinc-100"
        >
          View all <ArrowRight className="h-3 w-3" />
        </button>
      </div>

      {operations.length === 0 ? (
        <div className="af-subcard flex flex-1 flex-col items-center justify-center border-dashed px-5 py-10 text-center">
          <ShieldCheck className="mb-2 h-6 w-6 text-zinc-400" />
          <p className="text-xs font-medium text-zinc-200">No recent security operations</p>
          <p className="mt-1 text-[0.72rem] text-zinc-400">
            Launch a Code Audit or wait for an OSV Watchdog advisory to track end-to-end progress.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-dashed border-[var(--border-subtle-strong)] text-[0.7rem] font-medium text-zinc-400">
                <th className="py-2.5 pr-3 font-medium">Operation</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-3 py-2.5 font-medium">Progress</th>
                <th className="px-3 py-2.5 font-medium">Team</th>
                <th className="py-2.5 pl-3 text-right font-medium">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dashed divide-[var(--border-subtle-strong)]">
              {operations.map((op) => {
                const badge = sourceBadgeMeta(op.source);
                const SourceIcon = badge.Icon;
                const avatars = op.workerSlugs.slice(0, 4).map(resolveWorkerAvatar);
                const extraCount = Math.max(0, op.workerSlugs.length - 4);

                return (
                  <tr
                    key={op.id}
                    onClick={() => onOpenIncident(op.id)}
                    className="group cursor-pointer transition-colors hover:bg-[#191922]"
                  >
                    <td className="py-3 pr-3">
                      <div className="flex items-center gap-3">
                        <div
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${badge.boxClass}`}
                        >
                          <SourceIcon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="max-w-[230px] truncate text-xs font-semibold text-zinc-100 group-hover:text-white">
                            {op.title}
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[0.7rem] text-zinc-400">
                            {op.targetId} · {badge.label}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="px-3 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[0.74rem] font-medium ${statusPillClass(
                          op.status,
                        )}`}
                      >
                        {formatStatusLabel(op.status)}
                      </span>
                    </td>

                    <td className="px-3 py-3">
                      <div className="flex items-center gap-2.5">
                        <span className="w-8 text-[0.72rem] font-medium text-zinc-200 tabular-nums">
                          {op.progressPct}%
                        </span>
                        <div className="w-24">
                          <SegmentedMeter
                            value={Math.max(4, Math.min(100, op.progressPct))}
                            segments={14}
                            tone={progressMeterTone(op.status, op.progressPct)}
                            compact
                          />
                        </div>
                      </div>
                    </td>

                    <td className="px-3 py-3">
                      {avatars.length === 0 ? (
                        <span className="text-[0.7rem] text-zinc-400">—</span>
                      ) : (
                        <div className="flex items-center">
                          {avatars.map((av) => (
                            <span key={av.key} title={av.displayName} className="-ml-1.5 first:ml-0">
                              <Avatar
                                initials={av.initials}
                                src={av.src}
                                color={av.color}
                                size="xs"
                                className="rounded-full ring-2 ring-[#111114]"
                              />
                            </span>
                          ))}
                          {extraCount > 0 && (
                            <span className="-ml-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full bg-zinc-800 text-[0.625rem] font-semibold text-zinc-200 ring-2 ring-[#111114]">
                              +{extraCount}
                            </span>
                          )}
                        </div>
                      )}
                    </td>

                    <td className="py-3 pl-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2 text-xs text-zinc-300 tabular-nums">
                        <span>{formatShortDate(op.updatedAt)}</span>
                        <MoreVertical className="h-3.5 w-3.5 text-zinc-400 group-hover:text-zinc-300" />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
