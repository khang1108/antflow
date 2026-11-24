import { useEffect } from 'react';
import { RefreshCw, Search, ShieldAlert } from 'lucide-react';
import type { IncidentSource, IncidentStatus } from '@contracts/index';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { PageHeader } from '@/shared/ui/PageHeader';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { StatusPill } from '@/shared/ui/StatusPill';
import { formatStatusLabel } from '@/shared/ui/statusLabels';
import { EmptyState } from '@/shared/ui/EmptyState';

const STATUS_OPTIONS: IncidentStatus[] = [
  'received',
  'triaging',
  'not_affected',
  'not_reachable',
  'unsupported_runtime',
  'exploiting',
  'not_exploitable',
  'contained_remediating',
  'rolling_out',
  'provisional_fix',
  'awaiting_approval',
  'pr_opened',
  'escalated',
  'resolved',
  'failed',
  'cancelled',
];

const SOURCE_OPTIONS: IncidentSource[] = ['cve', 'audit', 'runtime'];

function severityTextClass(severity: string | null | undefined): string {
  const s = (severity ?? '').toUpperCase();
  if (s === 'CRITICAL') return 'font-medium text-rose-400';
  if (s === 'HIGH') return 'font-medium text-amber-400';
  if (s === 'MEDIUM') return 'text-zinc-300';
  return 'text-zinc-500';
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

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const handleOpenIncident = (id: string) => {
    selectIncident(id);
    setRoute('incident-command');
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Incidents"
        subtitle="Active response queue across CVE advisories, code audits, and runtime signals."
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() => void loadList()}
              disabled={loadingList}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            <Button variant="primary" onClick={() => setRoute('watchdog')}>
              Import Advisory
            </Button>
          </>
        }
      />

      {/* Single-line filter bar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <select
          aria-label="Filter by status"
          value={filter.status ?? ''}
          onChange={(e) => {
            const next = (e.target.value || undefined) as IncidentStatus | undefined;
            setFilter({ status: next });
            void loadList({ ...filter, status: next });
          }}
          className="h-8 rounded-md border border-zinc-800 bg-[#111114] px-2.5 text-xs text-zinc-200 outline-none focus:border-zinc-600"
        >
          <option value="">All statuses</option>
          {STATUS_OPTIONS.map((status) => (
            <option key={status} value={status}>
              {formatStatusLabel(status)}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by source"
          value={filter.source ?? ''}
          onChange={(e) => {
            const next = (e.target.value || undefined) as IncidentSource | undefined;
            setFilter({ source: next });
            void loadList({ ...filter, source: next });
          }}
          className="h-8 rounded-md border border-zinc-800 bg-[#111114] px-2.5 text-xs text-zinc-200 outline-none focus:border-zinc-600"
        >
          <option value="">All sources</option>
          {SOURCE_OPTIONS.map((source) => (
            <option key={source} value={source}>
              {source.toUpperCase()}
            </option>
          ))}
        </select>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadList();
          }}
          className="flex flex-1 items-center gap-2 sm:max-w-xs"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              aria-label="Filter by target ID"
              value={filter.targetId ?? ''}
              onChange={(e) => setFilter({ targetId: e.target.value || undefined })}
              placeholder="Target ID (e.g. minibank-mobile)"
              className="h-8 w-full rounded-md border border-zinc-800 bg-[#111114] pr-2.5 pl-8 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-zinc-600"
            />
          </div>
          <Button type="submit" variant="secondary" size="sm">
            Apply
          </Button>
        </form>
      </div>

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      <div className="overflow-hidden rounded-lg border border-zinc-800 bg-[#111114]">
        {loadingList && incidents.length === 0 ? (
          <div className="p-8 text-center text-xs text-zinc-500">Loading incidents…</div>
        ) : incidents.length === 0 ? (
          <div className="p-4">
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
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800/80 bg-[#0c0c0e] text-[0.75rem] font-medium text-zinc-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Incident</th>
                  <th className="px-4 py-2.5 font-medium">Target</th>
                  <th className="px-4 py-2.5 font-medium">Source</th>
                  <th className="px-4 py-2.5 font-medium">Severity</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 text-right font-medium">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {incidents.map((incident) => (
                  <tr
                    key={incident.id}
                    onClick={() => handleOpenIncident(incident.id)}
                    className="cursor-pointer transition-colors hover:bg-zinc-800/35"
                  >
                    <td className="px-4 py-3">
                      <div className="font-medium text-zinc-100">{incident.title}</div>
                      <div className="mt-0.5 font-mono text-[0.75rem] text-zinc-500">
                        {incident.id}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-zinc-300">{incident.targetId}</td>
                    <td className="px-4 py-3 font-mono text-[0.75rem] uppercase text-zinc-400">
                      {incident.source}
                    </td>
                    <td className={`px-4 py-3 text-[0.75rem] uppercase ${severityTextClass(incident.severity)}`}>
                      {incident.severity ?? '—'}
                    </td>
                    <td className="px-4 py-3">
                      <StatusPill status={incident.status} />
                    </td>
                    <td className="px-4 py-3 text-right text-[0.75rem] text-zinc-500 tabular-nums">
                      {new Date(incident.updatedAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
