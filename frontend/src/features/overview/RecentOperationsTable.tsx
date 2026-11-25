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
        boxClass: 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-400/20',
        Icon: Radar,
      };
    case 'audit':
      return {
        label: 'Code Audit',
        boxClass: 'bg-indigo-500/15 text-indigo-300 ring-1 ring-indigo-400/20',
        Icon: FileSearch,
      };
    case 'runtime':
      return {
        label: 'Runtime Signal',
        boxClass: 'bg-sky-500/15 text-sky-300 ring-1 ring-sky-400/20',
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
      return 'border-emerald-500/25 bg-emerald-500/15 text-emerald-300';
    case 'escalated':
    case 'failed':
    case 'rolled_back':
    case 'reverted':
    case 'aborted':
      return 'border-rose-500/25 bg-rose-500/15 text-rose-300';
    case 'contained_remediating':
    case 'pr_opened':
    case 'awaiting_approval':
    case 'review':
      return 'border-amber-500/25 bg-amber-500/15 text-amber-300';
    case 'rolling_out':
    case 'exploiting':
    case 'triaging':
    case 'running':
      return 'border-indigo-500/25 bg-indigo-500/15 text-indigo-300';
    default:
      return 'border-white/10 bg-white/5 text-slate-300';
  }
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
      color: storeWorker?.accentColor ?? 'purple',
    };
  };

  return (
    <section className="flex flex-col rounded-2xl border border-white/[0.07] bg-gradient-to-b from-[#161826] via-[#131521] to-[#10111a] p-5 shadow-[0_12px_32px_-16px_rgba(0,0,0,0.7)]">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-tight text-white">
          Recent Security Operations
        </h2>
        <button
          type="button"
          onClick={() => onNavigate('incidents')}
          className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 transition-colors hover:text-white"
        >
          View all <ArrowRight className="h-3 w-3" />
        </button>
      </div>

      {operations.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.08] bg-[#0d0f18]/50 px-5 py-10 text-center">
          <ShieldCheck className="mb-2 h-6 w-6 text-slate-400" />
          <p className="text-xs font-medium text-slate-200">No recent security operations</p>
          <p className="mt-1 text-[0.72rem] text-slate-400">
            Launch a Code Audit or wait for an OSV Watchdog advisory to track end-to-end progress.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-white/[0.06] text-[0.7rem] font-medium text-slate-400">
                <th className="py-2.5 pr-3 font-medium">Operation</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-3 py-2.5 font-medium">Progress</th>
                <th className="px-3 py-2.5 font-medium">Team</th>
                <th className="py-2.5 pl-3 text-right font-medium">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {operations.map((op) => {
                const badge = sourceBadgeMeta(op.source);
                const SourceIcon = badge.Icon;
                const isDone = op.progressPct >= 100 || op.status === 'resolved';
                const avatars = op.workerSlugs.slice(0, 4).map(resolveWorkerAvatar);
                const extraCount = Math.max(0, op.workerSlugs.length - 4);

                return (
                  <tr
                    key={op.id}
                    onClick={() => onOpenIncident(op.id)}
                    className="group cursor-pointer transition-colors hover:bg-white/[0.025]"
                  >
                    <td className="py-3 pr-3">
                      <div className="flex items-center gap-3">
                        <div
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${badge.boxClass}`}
                        >
                          <SourceIcon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="max-w-[230px] truncate text-xs font-semibold text-slate-100 group-hover:text-white">
                            {op.title}
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[0.7rem] text-slate-400">
                            {op.targetId} · {badge.label}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="px-3 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[0.68rem] font-medium ${statusPillClass(
                          op.status,
                        )}`}
                      >
                        {formatStatusLabel(op.status)}
                      </span>
                    </td>

                    <td className="px-3 py-3">
                      <div className="flex items-center gap-2.5">
                        <span className="w-8 text-[0.72rem] font-medium text-slate-200 tabular-nums">
                          {op.progressPct}%
                        </span>
                        <div className="h-1.5 w-20 overflow-hidden rounded-full bg-white/[0.08]">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              isDone
                                ? 'bg-gradient-to-r from-emerald-400 to-teal-300 shadow-[0_0_10px_rgba(52,211,153,0.55)]'
                                : 'bg-gradient-to-r from-indigo-500 to-sky-400 shadow-[0_0_10px_rgba(99,102,241,0.55)]'
                            }`}
                            style={{ width: `${Math.max(4, Math.min(100, op.progressPct))}%` }}
                          />
                        </div>
                      </div>
                    </td>

                    <td className="px-3 py-3">
                      {avatars.length === 0 ? (
                        <span className="text-[0.7rem] text-slate-500">—</span>
                      ) : (
                        <div className="flex items-center">
                          {avatars.map((av) => (
                            <span key={av.key} title={av.displayName} className="-ml-1.5 first:ml-0">
                              <Avatar
                                initials={av.initials}
                                src={av.src}
                                color={av.color}
                                size="xs"
                                className="rounded-full ring-2 ring-[#131521]"
                              />
                            </span>
                          ))}
                          {extraCount > 0 && (
                            <span className="-ml-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full bg-slate-800 text-[0.625rem] font-semibold text-slate-200 ring-2 ring-[#131521]">
                              +{extraCount}
                            </span>
                          )}
                        </div>
                      )}
                    </td>

                    <td className="py-3 pl-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2 text-xs text-slate-300 tabular-nums">
                        <span>{formatShortDate(op.updatedAt)}</span>
                        <MoreVertical className="h-3.5 w-3.5 text-slate-500 group-hover:text-slate-300" />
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
