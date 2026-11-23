import { useEffect } from 'react';
import { AlertTriangle, RefreshCw, ShieldAlert } from 'lucide-react';
import type { IncidentSource, IncidentStatus } from '@contracts/index';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { useWorkforceStore } from '@/store/useWorkforceStore';

const STATUS_OPTIONS: IncidentStatus[] = [
  'received',
  'triaging',
  'not_affected',
  'not_reachable',
  'unsupported_runtime',
  'exploiting',
  'not_exploitable',
  'contained_remediating',
  'awaiting_approval',
  'pr_opened',
  'escalated',
  'resolved',
  'failed',
  'cancelled',
];

const SOURCE_OPTIONS: IncidentSource[] = ['cve', 'audit', 'runtime'];

function statusBadgeClass(status: IncidentStatus): string {
  switch (status) {
    case 'resolved':
    case 'pr_opened':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
    case 'escalated':
    case 'failed':
      return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
    case 'awaiting_approval':
    case 'exploiting':
    case 'contained_remediating':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
    case 'not_affected':
    case 'not_reachable':
    case 'not_exploitable':
    case 'cancelled':
      return 'bg-slate-500/15 text-slate-300 border-slate-500/30';
    default:
      return 'bg-sky-500/15 text-sky-300 border-sky-500/30';
  }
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
    <div className="mx-auto flex max-w-6xl flex-col gap-5 p-6 text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold text-white">
            <ShieldAlert className="h-5 w-5 text-sky-400" />
            Security Incidents
          </h1>
          <p className="text-xs text-slate-400">
            24/7 response queue across Signal Sources (CVE advisories), Code Audit, and Runtime Monitoring.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadList()}
            disabled={loadingList}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setRoute('watchdog')}
            className="rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-medium text-slate-950 hover:bg-sky-400"
          >
            Import Advisory (OSV)
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 rounded-xl border border-white/10 bg-[#0d1526] p-4 sm:grid-cols-4">
        <label className="flex flex-col gap-1 text-xs text-slate-400">
          Status
          <select
            value={filter.status ?? ''}
            onChange={(e) => {
              const next = (e.target.value || undefined) as IncidentStatus | undefined;
              setFilter({ status: next });
              void loadList({ ...filter, status: next });
            }}
            className="rounded-lg border border-white/10 bg-[#080e1a] px-2.5 py-1.5 text-xs text-slate-100"
          >
            <option value="">All statuses</option>
            {STATUS_OPTIONS.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs text-slate-400">
          Source
          <select
            value={filter.source ?? ''}
            onChange={(e) => {
              const next = (e.target.value || undefined) as IncidentSource | undefined;
              setFilter({ source: next });
              void loadList({ ...filter, source: next });
            }}
            className="rounded-lg border border-white/10 bg-[#080e1a] px-2.5 py-1.5 text-xs text-slate-100"
          >
            <option value="">All sources</option>
            {SOURCE_OPTIONS.map((source) => (
              <option key={source} value={source}>
                {source}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs text-slate-400 sm:col-span-2">
          Target ID
          <div className="flex gap-2">
            <input
              type="text"
              value={filter.targetId ?? ''}
              onChange={(e) => setFilter({ targetId: e.target.value || undefined })}
              placeholder="e.g. minibank-mobile"
              className="w-full rounded-lg border border-white/10 bg-[#080e1a] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500"
            />
            <button
              type="button"
              onClick={() => void loadList()}
              className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/10"
            >
              Filter
            </button>
          </div>
        </label>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-white/10 bg-[#0d1526]">
        {loadingList && incidents.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">Loading incidents…</div>
        ) : incidents.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No incidents match the current filter. Import an OSV advisory from Signal Sources to start.
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 bg-white/[0.02] text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-3">Incident</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Target</th>
                <th className="px-4 py-3">Severity</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {incidents.map((incident) => (
                <tr
                  key={incident.id}
                  onClick={() => handleOpenIncident(incident.id)}
                  className="cursor-pointer transition-colors hover:bg-white/[0.04]"
                >
                  <td className="px-4 py-3">
                    <div className="font-medium text-white">{incident.title}</div>
                    <div className="font-mono text-[11px] text-slate-400">{incident.id}</div>
                  </td>
                  <td className="px-4 py-3 uppercase text-slate-300">{incident.source}</td>
                  <td className="px-4 py-3 font-mono text-slate-200">{incident.targetId}</td>
                  <td className="px-4 py-3 text-slate-300">{incident.severity ?? '—'}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(incident.status)}`}
                    >
                      {incident.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-400">
                    {new Date(incident.updatedAt).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
