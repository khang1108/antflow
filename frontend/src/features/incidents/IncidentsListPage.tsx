import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  FileSearch,
  Radar,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type { IncidentSource, IncidentStatus, IncidentSummary } from '@contracts/index';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { Button } from '@/shared/ui/Button';
import { EmptyState } from '@/shared/ui/EmptyState';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { IconCircleButton, InsightCard } from '@/shared/ui/IslandCard';
import { SegmentedMeter } from '@/shared/ui/SegmentedMeter';
import { StatusPill } from '@/shared/ui/StatusPill';
import { formatStatusLabel } from '@/shared/ui/statusLabels';
import { cn } from '@/shared/lib/cn';
import { useReviewWorkspace } from '@/features/security-review/components/ReviewWorkspaceProvider';

const PAGE_SIZE = 10;

const STATUS_OPTIONS: IncidentStatus[] = [
  'received',
  'triaging',
  'not_affected',
  'not_reachable',
  'unsupported_runtime',
  'exploiting',
  'not_exploitable',
  'inconclusive',
  'contained_remediating',
  'rolling_out',
  'awaiting_approval',
  'pr_opened',
  'escalated',
  'resolved',
  'failed',
  'cancelled',
];

const SOURCE_OPTIONS: IncidentSource[] = ['cve', 'audit', 'runtime'];

const ACTION_NEEDED_STATUSES = new Set<IncidentStatus>([
  'inconclusive',
  'awaiting_approval',
  'escalated',
  'contained_remediating',
  'pr_opened',
]);

const RESOLVED_STATUSES = new Set<IncidentStatus>([
  'resolved',
  'not_affected',
  'not_reachable',
  'not_exploitable',
]);

function severityTextClass(severity: string | null | undefined): string {
  const s = (severity ?? '').toUpperCase();
  if (s === 'CRITICAL') return 'font-semibold text-rose-400';
  if (s === 'HIGH') return 'font-semibold text-amber-400';
  if (s === 'MEDIUM') return 'text-zinc-200';
  return 'text-zinc-400';
}

function sourceIconMeta(source: IncidentSource) {
  if (source === 'cve') {
    return {
      label: 'CVE Watchdog',
      badgeClass: 'border-amber-400/25 bg-amber-400/10 text-amber-300',
      Icon: Radar,
    };
  }
  if (source === 'audit') {
    return {
      label: 'Code Audit',
      badgeClass: 'border-[#2c2c36] bg-[#191922] text-zinc-200',
      Icon: FileSearch,
    };
  }
  return {
    label: 'Runtime Signal',
    badgeClass: 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300',
    Icon: Activity,
  };
}

function rowSelectedBorder(incident: IncidentSummary): string {
  const sev = (incident.severity ?? '').toUpperCase();
  if (incident.status === 'escalated' || incident.status === 'failed' || sev === 'CRITICAL') {
    return 'border-rose-400/45 bg-rose-400/[0.045]';
  }
  if (incident.status === 'awaiting_approval' || sev === 'HIGH') {
    return 'border-amber-400/40 bg-amber-400/[0.04]';
  }
  return 'border-emerald-400/40 bg-emerald-400/[0.045]';
}

export function IncidentsListPage() {
  const incidents = useIncidentsStore((s) => s.incidents);
  const filter = useIncidentsStore((s) => s.filter);
  const loadingList = useIncidentsStore((s) => s.loadingList);
  const error = useIncidentsStore((s) => s.error);
  const setFilter = useIncidentsStore((s) => s.setFilter);
  const loadList = useIncidentsStore((s) => s.loadList);
  const selectIncident = useIncidentsStore((s) => s.selectIncident);
  const setRoute = useWorkforceStore((s) => s.setRoute);
  const review = useReviewWorkspace();

  const [page, setPage] = useState(1);
  const [previewId, setPreviewId] = useState<string | null>(null);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const totalPages = Math.max(1, Math.ceil(incidents.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);

  const pagedIncidents = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return incidents.slice(start, start + PAGE_SIZE);
  }, [incidents, safePage]);

  const previewIncident = useMemo(() => {
    if (pagedIncidents.length === 0) return null;
    return pagedIncidents.find((i) => i.id === previewId) ?? pagedIncidents[0] ?? null;
  }, [pagedIncidents, previewId]);

  const summary = useMemo(() => {
    const total = Math.max(1, incidents.length);
    const cveCount = incidents.filter((i) => i.source === 'cve').length;
    const auditCount = incidents.filter((i) => i.source === 'audit').length;
    const runtimeCount = incidents.filter((i) => i.source === 'runtime').length;
    const actionCount = incidents.filter((i) => ACTION_NEEDED_STATUSES.has(i.status)).length;
    const resolvedCount = incidents.filter((i) => RESOLVED_STATUSES.has(i.status)).length;
    const highCritCount = incidents.filter((i) => {
      const s = (i.severity ?? '').toUpperCase();
      return s === 'CRITICAL' || s === 'HIGH';
    }).length;

    return {
      totalRaw: incidents.length,
      cveCount,
      cvePct: (cveCount / total) * 100,
      auditCount,
      auditPct: (auditCount / total) * 100,
      runtimeCount,
      runtimePct: (runtimeCount / total) * 100,
      actionCount,
      highCritCount,
      resolvedCount,
      resolvedPct: (resolvedCount / total) * 100,
    };
  }, [incidents]);

  const handleOpenIncident = (id: string) => {
    selectIncident(id);
    setRoute('incident-command');
  };

  const previewMeta = previewIncident ? sourceIconMeta(previewIncident.source) : null;
  const PreviewIcon = previewMeta?.Icon ?? ShieldAlert;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">Incidents</h1>
          <p className="mt-1 text-xs text-zinc-400">
            Active response queue across CVE advisories, code audits, and runtime signals.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadList()}
            disabled={loadingList}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button variant="secondary" size="sm" onClick={() => { review.enable(); setRoute('incident-preview'); }}>Preview finding feedback</Button>
          <Button variant="primary" size="sm" onClick={() => setRoute('watchdog')}>
            Import Advisory
          </Button>
        </div>
      </div>

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      {/* Master-Detail 2-Island Split */}
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[1.58fr_1fr]">
        {/* Left Island: Incident Records Table + Inline Filters + Pagination */}
        <section className="af-island flex flex-col p-5 sm:p-6">
          {/* Capsule Filter Strip */}
          <div className="flex flex-wrap items-center gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setPage(1);
                void loadList();
              }}
              className="flex min-w-[200px] flex-1 items-center gap-2"
            >
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  type="text"
                  aria-label="Filter by target ID"
                  value={filter.targetId ?? ''}
                  onChange={(e) => setFilter({ targetId: e.target.value || undefined })}
                  placeholder="Target ID (e.g. minibank-mobile)"
                  className="af-capsule-input w-full pl-9"
                />
              </div>
              <Button type="submit" variant="secondary" size="sm">
                Apply
              </Button>
            </form>

            <select
              aria-label="Filter by status"
              value={filter.status ?? ''}
              onChange={(e) => {
                const next = (e.target.value || undefined) as IncidentStatus | undefined;
                setPage(1);
                setFilter({ status: next });
                void loadList({ ...filter, status: next });
              }}
              className="af-capsule-select"
            >
              <option value="">All statuses</option>
              <optgroup label="Action Needed">
                {STATUS_OPTIONS.filter((s) => ACTION_NEEDED_STATUSES.has(s)).map((status) => (
                  <option key={status} value={status}>
                    {formatStatusLabel(status)}
                  </option>
                ))}
              </optgroup>
              <optgroup label="In Progress">
                {STATUS_OPTIONS.filter((s) => !ACTION_NEEDED_STATUSES.has(s) && !RESOLVED_STATUSES.has(s)).map((status) => (
                  <option key={status} value={status}>
                    {formatStatusLabel(status)}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Resolved / Closed">
                {STATUS_OPTIONS.filter((s) => RESOLVED_STATUSES.has(s)).map((status) => (
                  <option key={status} value={status}>
                    {formatStatusLabel(status)}
                  </option>
                ))}
              </optgroup>
            </select>

            <select
              aria-label="Filter by source"
              value={filter.source ?? ''}
              onChange={(e) => {
                const next = (e.target.value || undefined) as IncidentSource | undefined;
                setPage(1);
                setFilter({ source: next });
                void loadList({ ...filter, source: next });
              }}
              className="af-capsule-select"
            >
              <option value="">All sources</option>
              {SOURCE_OPTIONS.map((source) => (
                <option key={source} value={source}>
                  {source.toUpperCase()}
                </option>
              ))}
            </select>
          </div>

          {loadingList && incidents.length === 0 ? (
            <div className="py-12 text-center text-xs text-zinc-400">Loading incidents…</div>
          ) : incidents.length === 0 ? (
            <div className="pt-4">
              <EmptyState
                icon={<ShieldAlert className="h-5 w-5" />}
                title="No matching incidents"
                description="Import an OSV advisory from Signal Sources or adjust the active filter."
                action={
                  <Button variant="secondary" onClick={() => setRoute('watchdog')}>
                    Go to Signal Sources
                  </Button>
                }
              />
            </div>
          ) : (
            <>
              {/* Column Header */}
              <div className="hidden grid-cols-[minmax(0,2.1fr)_120px_70px_80px_130px_100px_28px] items-center gap-3 border-b border-dashed border-[var(--border-subtle-strong)] px-3 py-2.5 text-[0.75rem] font-medium text-zinc-400 md:grid">
                <span>Incident</span>
                <span>Target</span>
                <span>Source</span>
                <span>Severity</span>
                <span>Status</span>
                <span className="text-right">Updated</span>
                <span className="sr-only">Open</span>
              </div>

              {/* Capsule Rows with Dashed Separators */}
              <div className="divide-y divide-dashed divide-[var(--border-subtle-strong)] py-1">
                {pagedIncidents.map((incident) => {
                  const meta = sourceIconMeta(incident.source);
                  const SourceIcon = meta.Icon;
                  const isPreviewed = previewIncident?.id === incident.id;

                  return (
                    <div key={incident.id} className="py-1">
                      <button
                        type="button"
                        onMouseEnter={() => setPreviewId(incident.id)}
                        onFocus={() => setPreviewId(incident.id)}
                        onClick={() => handleOpenIncident(incident.id)}
                        className={cn(
                          'grid w-full grid-cols-1 items-center gap-2 rounded-2xl border px-3 py-2.5 text-left text-xs transition-colors md:grid-cols-[minmax(0,2.1fr)_120px_70px_80px_130px_100px_28px] md:gap-3',
                          isPreviewed
                            ? rowSelectedBorder(incident)
                            : 'border-transparent hover:border-[#2a2a34] hover:bg-[#191921]',
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className={cn(
                              'grid h-8 w-8 shrink-0 place-items-center rounded-full border',
                              meta.badgeClass,
                            )}
                          >
                            <SourceIcon className="h-3.5 w-3.5" />
                          </span>
                          <div className="min-w-0">
                            <div className="truncate font-medium text-zinc-100">
                              {incident.title}
                            </div>
                            <div className="mt-0.5 truncate font-mono text-[0.73rem] text-zinc-400">
                              {incident.id}
                            </div>
                          </div>
                        </div>

                        <div className="truncate font-mono text-zinc-300">{incident.targetId}</div>

                        <div>
                          <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2 py-0.5 font-mono text-[0.72rem] uppercase text-zinc-300">
                            {incident.source}
                          </span>
                        </div>

                        <div
                          className={`text-[0.74rem] uppercase ${severityTextClass(incident.severity)}`}
                        >
                          {incident.severity ?? '—'}
                        </div>

                        <div>
                          <StatusPill status={incident.status} />
                        </div>

                        <div className="text-left text-[0.72rem] text-zinc-400 tabular-nums md:text-right">
                          {new Date(incident.updatedAt).toLocaleDateString()}
                        </div>

                        <div className="hidden justify-end md:flex">
                          <ArrowUpRight className="h-3.5 w-3.5 text-zinc-400" />
                        </div>
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Capsule Pagination Bar */}
              {totalPages > 1 && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-dashed border-[var(--border-subtle-strong)] pt-4">
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Back
                  </Button>

                  <div className="flex items-center gap-1">
                    {Array.from({ length: totalPages }, (_, idx) => idx + 1)
                      .slice(Math.max(0, safePage - 3), Math.min(totalPages, safePage + 2))
                      .map((num) => (
                        <button
                          key={num}
                          type="button"
                          onClick={() => setPage(num)}
                          className={cn(
                            'grid h-7 w-7 place-items-center rounded-full text-xs font-medium tabular-nums transition-colors',
                            num === safePage
                              ? 'bg-zinc-100 font-semibold text-zinc-950'
                              : 'text-zinc-400 hover:bg-[#1e1e26] hover:text-zinc-100',
                          )}
                        >
                          {num}
                        </button>
                      ))}
                  </div>

                  <Button
                    variant="secondary"
                    size="xs"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}
            </>
          )}
        </section>

        {/* Right Inspector Island: Queue Telemetry & Preview */}
        <aside className="af-island flex flex-col gap-5 p-5 sm:p-6">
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
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div className="af-subcard p-3.5">
              <SegmentedMeter
                value={summary.cvePct}
                segments={20}
                tone="amber"
                icon={<Radar className="h-3.5 w-3.5 text-amber-400" />}
                label="CVE Advisories"
                valueLabel={summary.cveCount}
                caption="OSV watchdog intake"
              />
            </div>

            <div className="af-subcard p-3.5">
              <SegmentedMeter
                value={summary.auditPct}
                segments={20}
                tone="sky"
                icon={<FileSearch className="h-3.5 w-3.5 text-sky-400" />}
                label="Code Audits"
                valueLabel={summary.auditCount}
                caption="Recon hypotheses"
              />
            </div>

            <div className="af-subcard p-3.5">
              <SegmentedMeter
                value={summary.runtimePct}
                segments={20}
                tone="emerald"
                icon={<Activity className="h-3.5 w-3.5 text-emerald-400" />}
                label="Runtime Signals"
                valueLabel={summary.runtimeCount}
                caption="Shield anomaly triage"
              />
            </div>

            <div className="af-subcard p-3.5">
              <SegmentedMeter
                value={summary.resolvedPct}
                segments={20}
                tone="emerald"
                icon={<Sparkles className="h-3.5 w-3.5 text-emerald-400" />}
                label="Closed / Safe"
                valueLabel={summary.resolvedCount}
                caption="Resolved or disproved"
              />
            </div>
          </div>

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
            {previewIncident
              ? `${previewIncident.title} is currently ${formatStatusLabel(previewIncident.status).toLowerCase()} on ${previewIncident.targetId}.`
              : 'Queue is empty. Import an OSV advisory or run a targeted code audit to open incidents.'}
          </InsightCard>
        </aside>
      </div>
    </div>
  );
}
