import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui/Button';
import { IconCircleButton, InsightCard } from '@/shared/ui/IslandCard';
import { StatusPill } from '@/shared/ui/StatusPill';
import { formatStatusLabel } from '@/shared/ui/statusLabels';
import type { IncidentStatus, IncidentSummary } from "@contracts/index";
import type { LucideIcon } from 'lucide-react';
import {
  ArrowRight,
  ArrowUpRight,
  ShieldAlert
} from 'lucide-react';
import { IncidentQueueMeters } from "./IncidentQueueMeters";

interface IncidentQueueInspectorProps {
  previewIncident: IncidentSummary | null;
  previewMeta: { label: string; badgeClass: string; Icon: LucideIcon; } | null;
  PreviewIcon: LucideIcon;
  handleOpenIncident: (id: string) => void;
  severityTextClass: (severity: string | null | undefined) => string;
  summary: {
    totalRaw: number;
    cveCount: number;
    cvePct: number;
    auditCount: number;
    auditPct: number;
    runtimeCount: number;
    runtimePct: number;
    actionCount: number;
    highCritCount: number;
    resolvedCount: number;
    resolvedPct: number;
  };
  ACTION_NEEDED_STATUSES: Set<IncidentStatus>;
}

export function IncidentQueueInspector({
  previewIncident,
  previewMeta,
  PreviewIcon,
  handleOpenIncident,
  severityTextClass,
  summary,
  ACTION_NEEDED_STATUSES,
}: IncidentQueueInspectorProps) {
  return (
    <aside className="af-island flex min-w-0 flex-col gap-5 p-5 sm:p-6">
      {previewIncident && previewMeta ? (
        <>
          {/* Preview Header */}
          <div className="flex items-start justify-between gap-3 border-b border-dashed border-[var(--border-subtle-strong)] pb-4">
            <div className="flex min-w-0 items-center gap-3">
              <span
                className={cn(
                  'grid h-10 w-10 shrink-0 place-items-center rounded-full border',
                  previewMeta.badgeClass,
                )}
              >
                <PreviewIcon className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold text-zinc-100">
                  {previewIncident.title}
                </h2>
                <p className="mt-0.5 truncate font-mono text-[0.72rem] text-zinc-400">
                  {previewIncident.targetId} · {new Date(previewIncident.updatedAt).toLocaleString()}
                </p>
              </div>
            </div>

            <IconCircleButton
              aria-label="Open Incident Command"
              title="Open Incident Command"
              onClick={() => handleOpenIncident(previewIncident.id)}
            >
              <ArrowUpRight className="h-4 w-4" />
            </IconCircleButton>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-zinc-400">
              Origin: <strong className="font-medium text-zinc-200">{previewMeta.label}</strong>
            </span>
            <div className="flex items-center gap-2">
              {previewIncident.severity && (
                <span
                  className={cn(
                    'rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.72rem] uppercase',
                    severityTextClass(previewIncident.severity),
                  )}
                >
                  {previewIncident.severity}
                </span>
              )}
              <StatusPill status={previewIncident.status} />
            </div>
          </div>
        </>
      ) : (
        <div className="border-b border-dashed border-[var(--border-subtle-strong)] pb-4">
          <h2 className="text-sm font-semibold text-zinc-100">Queue Telemetry</h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Hover or select an incident record to inspect details.
          </p>
        </div>
      )}

      {/* 3-Column Dashed Metric Strip */}
      <div className="af-subcard overflow-hidden">
        <div className="grid grid-cols-3 divide-x divide-dashed divide-[var(--border-subtle-strong)]">
          <div className="px-3.5 py-3">
            <div className="af-kpi-label">Total Queue</div>
            <div className="mt-1.5 af-kpi-value text-zinc-100">
              {summary.totalRaw}
            </div>
          </div>
          <div className="px-3.5 py-3">
            <div className="af-kpi-label">Action Needed</div>
            <div className="mt-1.5 af-kpi-value text-amber-400">
              {summary.actionCount}
            </div>
          </div>
          <div className="px-3.5 py-3">
            <div className="af-kpi-label">Crit / High</div>
            <div className="mt-1.5 af-kpi-value text-rose-400">
              {summary.highCritCount}
            </div>
          </div>
        </div>
      </div>

      {/* 4-Panel Segmented Meters */}
      <IncidentQueueMeters
        summary={summary}
      />

      {/* Bottom Advisory Callout */}
      <InsightCard
        tone={
          previewIncident && ACTION_NEEDED_STATUSES.has(previewIncident.status)
            ? 'amber'
            : 'emerald'
        }
        icon={<ShieldAlert className="h-3.5 w-3.5" />}
        title="Operator Guidance"
        actions={
          previewIncident && (
            <Button
              variant="secondary"
              size="xs"
              onClick={() => handleOpenIncident(previewIncident.id)}
            >
              Inspect <ArrowRight className="h-3 w-3" />
            </Button>
          )
        }
      >
        <p className="line-clamp-2 min-h-[2.6rem]">
          {previewIncident
            ? `${previewIncident.title} is currently ${formatStatusLabel(previewIncident.status).toLowerCase()} on ${previewIncident.targetId}.`
            : 'Queue is empty. Import an OSV advisory or run a targeted code audit to open incidents.'}
        </p>
      </InsightCard>
    </aside>
  );
}
