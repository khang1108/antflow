import { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, FileWarning, ShieldCheck } from 'lucide-react';
import {
  incidentsApi,
  type AdvisoryRecordSummary,
  type ImportAdvisoryResponse,
} from '@/shared/api/incidentsApi';
import { securityApi, useSecuritySessionEvents } from '@/shared/api/securityApi';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { PageHeader } from '@/shared/ui/PageHeader';
import { GatewayMonitorPanel } from './GatewayMonitorPanel';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { StatusPill } from '@/shared/ui/StatusPill';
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
    <div className="space-y-6">
      <PageHeader
        title="Signal Sources"
        subtitle="Import OSV security advisories or launch a targeted code audit across registered product targets."
        actions={
          <>
            <Button variant="secondary" onClick={() => setRawJson(SAMPLE_OSV_JSON)}>
              Load Sample OSV
            </Button>
            <Button variant="primary" onClick={() => setAuditModalOpen(true)}>
              <ShieldCheck className="h-3.5 w-3.5" />
              New Code Audit
            </Button>
          </>
        }
      />

      <NewSecurityAuditModal
        open={auditModalOpen}
        onClose={() => setAuditModalOpen(false)}
      />

      <GatewayMonitorPanel onOpenIncident={openIncident} />

      {security.activeSessionId && (
        <InlineAlert
          tone={security.sessionStatus === 'failed' ? 'danger' : 'info'}
          title={`Active Code Audit · ${security.activeSessionId}`}
        >
          <div className="flex flex-wrap items-center gap-3">
            <StatusPill status={security.sessionStatus ?? 'running'} subtle />
            <span className="text-zinc-200">
              {formatAuditSummary(summarizeAuditVerifications(security.verifications))}
            </span>
          </div>
        </InlineAlert>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.35fr_1fr]">
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-4 rounded-lg border border-zinc-800 bg-[#111114] p-4"
        >
          <div className="border-b border-zinc-800/80 pb-3">
            <h2 className="text-xs font-semibold text-zinc-100">OSV Advisory Import</h2>
            <p className="mt-0.5 text-[0.75rem] text-zinc-500">
              Assess lockfile exposure across registered targets and open incidents for affected services.
            </p>
          </div>

          <label className="block space-y-1.5">
            <span className="text-[0.75rem] font-medium text-zinc-400">OSV Advisory JSON</span>
            <textarea
              rows={10}
              value={rawJson}
              onChange={(e) => setRawJson(e.target.value)}
              placeholder='{"id":"GHSA-...","affected":[...]}'
              className="w-full rounded-md border border-zinc-800 bg-[#09090b] p-3 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-600"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-[0.75rem] font-medium text-zinc-400">
              Target IDs (optional, comma-separated)
            </span>
            <input
              type="text"
              value={targetIdsText}
              onChange={(e) => setTargetIdsText(e.target.value)}
              placeholder="minibank-mobile"
              className="h-8 w-full rounded-md border border-zinc-800 bg-[#09090b] px-3 text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-600"
            />
          </label>

          {error && <InlineAlert tone="danger">{error}</InlineAlert>}

          <div className="flex justify-end">
            <Button type="submit" variant="primary" disabled={submitting || !rawJson.trim()}>
              {submitting ? 'Assessing Exposure…' : 'Import & Assess'}
            </Button>
          </div>
        </form>

        <div className="space-y-5">
          {result && (
            <section className="space-y-3 rounded-lg border border-zinc-800 bg-[#111114] p-4">
              <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
                <h2 className="truncate text-xs font-semibold text-zinc-100">
                  {result.advisory.advisoryId} · {result.advisory.packageName}
                </h2>
                <span className="font-mono text-[0.75rem] font-medium text-rose-400">
                  {result.advisory.severity}
                </span>
              </div>

              <div className="divide-y divide-zinc-800/70">
                {result.results.map((item) => (
                  <div
                    key={item.targetId}
                    className="flex items-center justify-between gap-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        {item.outcome === 'not_affected' ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                        ) : (
                          <FileWarning className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                        )}
                        <span className="font-mono font-medium text-zinc-100">{item.targetId}</span>
                        <StatusPill status={item.outcome} subtle />
                      </div>
                      {'reason' in item && (
                        <div className="pl-5 text-[0.75rem] text-zinc-500">{item.reason}</div>
                      )}
                    </div>

                    {(item.outcome === 'incident_opened' || item.outcome === 'already_open') && (
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => openIncident(item.incidentId)}
                      >
                        Open <ArrowRight className="h-3 w-3" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="rounded-lg border border-zinc-800 bg-[#111114] p-4">
            <h2 className="border-b border-zinc-800/80 pb-3 text-xs font-semibold text-zinc-100">
              Received Advisories ({advisories.length})
            </h2>
            {advisories.length === 0 ? (
              <p className="pt-4 text-xs text-zinc-500">No advisories imported yet.</p>
            ) : (
              <div className="divide-y divide-zinc-800/70 text-xs">
                {advisories.map((adv) => (
                  <div key={adv.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <div className="truncate font-mono font-medium text-zinc-100">
                        {adv.advisoryId}
                      </div>
                      <div className="truncate text-[0.75rem] text-zinc-500">
                        {adv.ecosystem}/{adv.packageName}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[0.75rem] text-zinc-400">
                      {adv.severity}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
