import { Button } from '@/shared/ui/Button';
import { EmptyState } from '@/shared/ui/EmptyState';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { useAppStore } from '@/store/useAppStore';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import {
  RefreshCw,
  ShieldAlert
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { IncidentListFilters } from "./list/IncidentListFilters";
import { IncidentListPagination } from "./list/IncidentListPagination";
import { IncidentQueueInspector } from "./list/IncidentQueueInspector";
import { IncidentTableRows } from "./list/IncidentTableRows";
import { ACTION_NEEDED_STATUSES, PAGE_SIZE, RESOLVED_STATUSES, rowSelectedBorder, severityTextClass, SOURCE_OPTIONS, sourceIconMeta, STATUS_OPTIONS } from "./list/incidentListPresentation";

export function IncidentsListPage() {
  const incidents = useIncidentsStore((s) => s.incidents);
  const filter = useIncidentsStore((s) => s.filter);
  const loadingList = useIncidentsStore((s) => s.loadingList);
  const error = useIncidentsStore((s) => s.error);
  const setFilter = useIncidentsStore((s) => s.setFilter);
  const loadList = useIncidentsStore((s) => s.loadList);
  const selectIncident = useIncidentsStore((s) => s.selectIncident);
  const setRoute = useAppStore((s) => s.setRoute);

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
          <Button variant="primary" size="sm" onClick={() => setRoute('watchdog')}>
            Import Advisory
          </Button>
        </div>
      </div>

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      {/* Master-Detail 2-Island Split */}
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        {/* Left Island: Incident Records Table + Inline Filters + Pagination */}
        <section className="af-island flex min-w-0 flex-col p-5 sm:p-6">
          {/* Capsule Filter Strip */}
          <IncidentListFilters
            setPage={setPage}
            loadList={loadList}
            filter={filter}
            setFilter={setFilter}
            STATUS_OPTIONS={STATUS_OPTIONS}
            ACTION_NEEDED_STATUSES={ACTION_NEEDED_STATUSES}
            RESOLVED_STATUSES={RESOLVED_STATUSES}
            SOURCE_OPTIONS={SOURCE_OPTIONS}
          />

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
              <div className="hidden grid-cols-[minmax(0,1fr)_76px_136px_84px_20px] items-center gap-3 border-b border-dashed border-[var(--border-subtle-strong)] px-3 py-2.5 text-[0.75rem] font-medium text-zinc-400 md:grid">
                <span>Incident</span>
                <span>Severity</span>
                <span>Status</span>
                <span className="text-right">Updated</span>
                <span className="sr-only">Open</span>
              </div>

              {/* Capsule Rows with Dashed Separators */}
              <IncidentTableRows
                pagedIncidents={pagedIncidents}
                sourceIconMeta={sourceIconMeta}
                previewIncident={previewIncident}
                setPreviewId={setPreviewId}
                handleOpenIncident={handleOpenIncident}
                rowSelectedBorder={rowSelectedBorder}
                severityTextClass={severityTextClass}
              />

              {/* Capsule Pagination Bar */}
              {totalPages > 1 && (
                <IncidentListPagination
                  safePage={safePage}
                  setPage={setPage}
                  totalPages={totalPages}
                />
              )}
            </>
          )}
        </section>

        {/* Right Inspector Island: Queue Telemetry & Preview */}
        <IncidentQueueInspector
          previewIncident={previewIncident}
          previewMeta={previewMeta}
          PreviewIcon={PreviewIcon}
          handleOpenIncident={handleOpenIncident}
          severityTextClass={severityTextClass}
          summary={summary}
          ACTION_NEEDED_STATUSES={ACTION_NEEDED_STATUSES}
        />
      </div>
    </div>
  );
}
