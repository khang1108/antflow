import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileWarning,
  Radar,
  ShieldCheck,
} from 'lucide-react';
import {
  incidentsApi,
  type AdvisoryRecordSummary,
  type ImportAdvisoryResponse,
} from '@/shared/api/incidentsApi';
import { securityApi, useSecuritySessionEvents } from '@/shared/api/securityApi';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { NewSecurityAuditModal } from './NewSecurityAuditModal';
import { formatAuditSummary, summarizeAuditVerifications } from './auditSummary';

const SAMPLE_OSV_JSON = JSON.stringify(
  {
    id: 'GHSA-jf85-cpcp-j695',
    aliases: ['CVE-2019-10744'],
    summary: 'Prototype Pollution in lodash',
    published: '2019-07-10T19:45:23Z',
    database_specific: { severity: 'CRITICAL' },
    affected: [
      {
        package: { name: 'lodash', ecosystem: 'npm' },
        ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '4.17.12' }] }],
      },
    ],
  },
  null,
  2,
);

export function AdvisoryImportPage() {
  const [rawJson, setRawJson] = useState('');
  const [targetIdsText, setTargetIdsText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportAdvisoryResponse | null>(null);
  const [advisories, setAdvisories] = useState<AdvisoryRecordSummary[]>([]);
  const [auditModalOpen, setAuditModalOpen] = useState(false);

  const selectIncident = useIncidentsStore((s) => s.selectIncident);
  const setRoute = useWorkforceStore((s) => s.setRoute);
  const security = useWorkforceStore((s) => s.security);
  const hydrateSecuritySession = useWorkforceStore((s) => s.hydrateSecuritySession);
  const ingestSecurityEvent = useWorkforceStore((s) => s.ingestSecurityEvent);
  const setSecuritySseStatus = useWorkforceStore((s) => s.setSecuritySseStatus);

  // Keep the active code-audit session (started from the Audit button) hydrated and streaming.
  useEffect(() => {
    if (!security.activeSessionId) return;
    let cancelled = false;
    void securityApi
      .getSessionDetail(security.activeSessionId)
      .then((detail) => {
        if (!cancelled) hydrateSecuritySession(detail);
      })
      .catch(() => {
        // Ignore when offline
      });
    return () => {
      cancelled = true;
    };
  }, [hydrateSecuritySession, security.activeSessionId]);

  useSecuritySessionEvents(security.activeSessionId, {
    initialCursor: security.lastEventCursor,
    onEvent: ingestSecurityEvent,
    onStatusChange: setSecuritySseStatus,
  });

  const loadAdvisories = async () => {
    try {
      const list = await incidentsApi.listAdvisories();
      setAdvisories(list);
    } catch {
      // Keep existing list on transient error
    }
  };

  useEffect(() => {
    let cancelled = false;
    void incidentsApi
      .listAdvisories()
      .then((list) => {
        if (!cancelled) setAdvisories(list);
      })
      .catch(() => {
        // Keep existing list on transient error
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResult(null);

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      setError('Invalid JSON format. Paste a valid OSV advisory JSON object.');
      return;
    }

    const targetIds = targetIdsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    setSubmitting(true);
    try {
      const response = await incidentsApi.importAdvisory(
        parsed,
        targetIds.length > 0 ? targetIds : undefined,
      );
      setResult(response);
      await loadAdvisories();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import advisory');
    } finally {
      setSubmitting(false);
    }
  };

  const openIncident = (incidentId: string) => {
    selectIncident(incidentId);
    setRoute('incident-command');
  };

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6 p-6 text-slate-100">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold text-white">
            <Radar className="h-5 w-5 text-sky-400" />
            Signal Sources · Advisory Import
          </h1>
          <p className="text-xs text-slate-400">
            Paste an OSV JSON advisory to assess lockfile exposure across registered targets.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setAuditModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#4d84ff] bg-[#1b2e4f] px-3 py-1.5 text-xs font-semibold text-[#edf3ff] hover:bg-[#243c66]"
          >
            <ShieldCheck className="h-4 w-4 text-[#5a8dee]" />
            Audit
          </button>
          <button
            type="button"
            onClick={() => setRawJson(SAMPLE_OSV_JSON)}
            className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/10"
          >
            Load Sample OSV
          </button>
        </div>
      </div>

      <NewSecurityAuditModal
        open={auditModalOpen}
        onClose={() => setAuditModalOpen(false)}
      />

      {security.activeSessionId && (
        <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-white/10 bg-[#0d1526] px-4 py-3 text-xs text-slate-300">
          <ShieldCheck className="h-4 w-4 text-[#5a8dee]" />
          <span className="font-semibold text-white">Code audit</span>
          <span className="font-mono text-slate-400">{security.activeSessionId}</span>
          <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-[11px]">
            {security.sessionStatus ?? 'running'}
          </span>
          <span className="font-semibold text-slate-100">
            {formatAuditSummary(summarizeAuditVerifications(security.verifications))}
          </span>
        </div>
      )}

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="flex flex-col gap-4 rounded-xl border border-white/10 bg-[#0d1526] p-5"
      >
        <label className="flex flex-col gap-1.5 text-xs text-slate-300">
          OSV Advisory JSON
          <textarea
            rows={10}
            value={rawJson}
            onChange={(e) => setRawJson(e.target.value)}
            placeholder='{"id":"GHSA-...","affected":[...]}'
            className="rounded-lg border border-white/10 bg-[#080e1a] p-3 font-mono text-xs text-slate-100 placeholder:text-slate-600"
          />
        </label>

        <label className="flex flex-col gap-1.5 text-xs text-slate-300">
          Target IDs (optional, comma-separated)
          <input
            type="text"
            value={targetIdsText}
            onChange={(e) => setTargetIdsText(e.target.value)}
            placeholder="minibank-mobile"
            className="rounded-lg border border-white/10 bg-[#080e1a] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600"
          />
        </label>

        {error && (
          <div className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting || !rawJson.trim()}
            className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-medium text-slate-950 hover:bg-sky-400 disabled:opacity-50"
          >
            {submitting ? 'Assessing Exposure…' : 'Import & Assess'}
          </button>
        </div>
      </form>

      {result && (
        <div className="flex flex-col gap-3 rounded-xl border border-white/10 bg-[#0d1526] p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">
              Assessment Results · {result.advisory.advisoryId} ({result.advisory.packageName})
            </h2>
            <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-[11px] text-slate-300">
              {result.advisory.severity}
            </span>
          </div>

          <div className="flex flex-col gap-2">
            {result.results.map((item) => (
              <div
                key={item.targetId}
                className="flex items-center justify-between rounded-lg border border-white/10 bg-[#080e1a] px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2.5">
                  {item.outcome === 'not_affected' ? (
                    <CheckCircle2 className="h-4 w-4 text-slate-400" />
                  ) : (
                    <FileWarning className="h-4 w-4 text-amber-400" />
                  )}
                  <span className="font-mono text-white">{item.targetId}</span>
                  <span className="rounded bg-white/5 px-2 py-0.5 text-[11px] text-slate-300">
                    {item.outcome}
                  </span>
                  {'reason' in item && <span className="text-slate-400">{item.reason}</span>}
                </div>

                {(item.outcome === 'incident_opened' || item.outcome === 'already_open') && (
                  <button
                    type="button"
                    onClick={() => openIncident(item.incidentId)}
                    className="inline-flex items-center gap-1 rounded-md bg-sky-500/20 px-2.5 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-500/30"
                  >
                    Open Incident
                    <ArrowRight className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-xl border border-white/10 bg-[#0d1526] p-5">
        <h2 className="mb-3 text-sm font-semibold text-white">Received Advisories</h2>
        {advisories.length === 0 ? (
          <p className="text-xs text-slate-400">No advisories imported yet.</p>
        ) : (
          <div className="divide-y divide-white/5 text-xs">
            {advisories.map((adv) => (
              <div key={adv.id} className="flex items-center justify-between py-2.5">
                <div className="flex items-center gap-3">
                  <span className="font-mono font-medium text-white">{adv.advisoryId}</span>
                  <span className="text-slate-300">
                    {adv.ecosystem}/{adv.packageName}
                  </span>
                </div>
                <span className="text-slate-400">{adv.severity}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
