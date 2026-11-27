import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Clock, FileWarning, Radar, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  incidentsApi,
  type AdvisoryRecordSummary,
  type ImportAdvisoryResponse,
} from '@/shared/api/incidentsApi';
import { policiesApi, type SecurityTargetSummary } from '@/shared/api/policiesApi';
import {
  securityApi,
  type AuditScheduleMode,
  type RuntimeStatusDto,
  type WatchdogTickDto,
} from '@/shared/api/securityApi';
import { TARGETS_UPDATED_EVENT } from '@/features/repositories/repositories.utils';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { PageHeader } from '@/shared/ui/PageHeader';
import { GatewayMonitorPanel } from './GatewayMonitorPanel';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { StatusPill } from '@/shared/ui/StatusPill';
import { AuditRunPanel } from './AuditRunPanel';
import { NewSecurityAuditModal } from './NewSecurityAuditModal';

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
  const [auditRunId, setAuditRunId] = useState<string | null>(null);
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatusDto | null>(null);
  const [lastTick, setLastTick] = useState<WatchdogTickDto | null>(null);
  const [pollingWatchdog, setPollingWatchdog] = useState(false);
  const [pollError, setPollError] = useState<string | null>(null);
  const [targets, setTargets] = useState<SecurityTargetSummary[]>([]);
  const [schedules, setSchedules] = useState<Record<string, AuditScheduleMode>>({});
  const [savingScheduleFor, setSavingScheduleFor] = useState<string | null>(null);
  const [scheduleError, setScheduleError] = useState<string | null>(null);

  const selectIncident = useIncidentsStore((s) => s.selectIncident);
  const setIncidentFilter = useIncidentsStore((s) => s.setFilter);
  const setRoute = useWorkforceStore((s) => s.setRoute);
  const authSession = useWorkforceStore((s) => s.authSession);
  const showToast = useWorkforceStore((s) => s.showToast);
  const isOrgAdmin = (authSession?.principal.roles ?? []).includes('org_admin');

  const loadAdvisories = useCallback(async () => {
    try {
      const list = await incidentsApi.listAdvisories();
      setAdvisories(list);
    } catch {
      // Keep existing list on transient error
    }
  }, []);

  const fetchTargetsAndSchedules = useCallback(async () => {
    const list = await policiesApi.listTargets();
    const entries = await Promise.all(
      list.map(async (t) => {
        try {
          const res = await securityApi.getTargetAuditSchedule(t.targetId);
          return [t.targetId, res.auditSchedule] as const;
        } catch {
          return [t.targetId, 'off' as const] as const;
        }
      }),
    );
    return {
      list,
      schedules: Object.fromEntries(entries) as Record<string, AuditScheduleMode>,
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void incidentsApi
      .listAdvisories()
      .then((list) => {
        if (!cancelled) setAdvisories(list);
      })
      .catch(() => undefined);
    void securityApi
      .getRuntimeStatus()
      .then((status) => {
        if (cancelled) return;
        setRuntimeStatus(status);
        setLastTick(status.watchdog.lastTick);
      })
      .catch(() => undefined);
    void fetchTargetsAndSchedules()
      .then(({ list, schedules: nextSchedules }) => {
        if (cancelled) return;
        setTargets(list);
        setSchedules(nextSchedules);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [fetchTargetsAndSchedules]);

  useEffect(() => {
    const onTargetsUpdated = () => {
      void fetchTargetsAndSchedules()
        .then(({ list, schedules: nextSchedules }) => {
          setTargets(list);
          setSchedules(nextSchedules);
        })
        .catch(() => undefined);
    };
    window.addEventListener(TARGETS_UPDATED_EVENT, onTargetsUpdated);
    return () => {
      window.removeEventListener(TARGETS_UPDATED_EVENT, onTargetsUpdated);
    };
  }, [fetchTargetsAndSchedules]);

  const handlePollWatchdog = async () => {
    setPollingWatchdog(true);
    setPollError(null);
    try {
      const { tick } = await securityApi.pollWatchdog();
      setLastTick(tick);
      await loadAdvisories();
      showToast(
        `OSV Watchdog polled ${tick.packagesQueried} package(s): ${tick.incidentsOpened} opened, ${tick.skippedKnown} known.`,
      );
    } catch (err) {
      setPollError(err instanceof Error ? err.message : 'Failed to poll OSV');
    } finally {
      setPollingWatchdog(false);
    }
  };

  const handleScheduleChange = async (targetId: string, nextMode: AuditScheduleMode) => {
    setSavingScheduleFor(targetId);
    setScheduleError(null);
    const prevMode = schedules[targetId] ?? 'off';
    setSchedules((prev) => ({ ...prev, [targetId]: nextMode }));
    try {
      const updated = await securityApi.updateTargetAuditSchedule(targetId, nextMode);
      setSchedules((prev) => ({ ...prev, [targetId]: updated.auditSchedule }));
      showToast(`Audit schedule for ${targetId} set to ${updated.auditSchedule}.`);
    } catch (err) {
      setSchedules((prev) => ({ ...prev, [targetId]: prevMode }));
      setScheduleError(err instanceof Error ? err.message : 'Failed to update audit schedule');
    } finally {
      setSavingScheduleFor(null);
    }
  };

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

  const viewAuditIncidents = () => {
    setIncidentFilter({ source: 'audit' });
    setRoute('incidents');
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
        onAuditCreated={setAuditRunId}
      />

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[1.35fr_1fr]">
        <div className="space-y-5">
          <AuditRunPanel
            auditRunId={auditRunId}
            onOpenIncident={openIncident}
            onViewAuditIncidents={viewAuditIncidents}
          />

          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="af-island space-y-4 p-5"
          >
            <div className="border-b border-dashed border-[#26262f] pb-3">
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
                className="w-full rounded-2xl border border-[#282830] bg-[#14141a] p-3.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-400"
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
                className="af-capsule-input w-full"
              />
            </label>

            {error && <InlineAlert tone="danger">{error}</InlineAlert>}

            <div className="flex justify-end">
              <Button type="submit" variant="primary" disabled={submitting || !rawJson.trim()}>
                {submitting ? 'Assessing Exposure…' : 'Import & Assess'}
              </Button>
            </div>
          </form>

          {result && (
            <section className="af-island space-y-3 p-5">
              <div className="flex items-center justify-between gap-2 border-b border-dashed border-[#26262f] pb-3">
                <h2 className="truncate text-xs font-semibold text-zinc-100">
                  {result.advisory.advisoryId} · {result.advisory.packageName}
                </h2>
                <span className="rounded-full border border-rose-400/25 bg-rose-400/10 px-2.5 py-0.5 font-mono text-[0.72rem] font-medium text-rose-300">
                  {result.advisory.severity}
                </span>
              </div>

              <div className="divide-y divide-dashed divide-[#26262f]">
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

          <section className="af-island p-5">
            <h2 className="border-b border-dashed border-[#26262f] pb-3 text-xs font-semibold text-zinc-100">
              Received Advisories ({advisories.length})
            </h2>
            {advisories.length === 0 ? (
              <p className="pt-4 text-xs text-zinc-500">No advisories imported yet.</p>
            ) : (
              <div className="divide-y divide-dashed divide-[#26262f] text-xs">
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
                    <span className="shrink-0 rounded-full border border-[#282830] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.72rem] text-zinc-300">
                      {adv.severity}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="space-y-5">
          <section
            data-testid="signal-automation-panel"
            className="space-y-5"
          >
            <div className="af-island space-y-3 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[#26262f] pb-3">
                <div className="flex items-center gap-2">
                  <Radar className="h-3.5 w-3.5 text-sky-400" />
                  <h2 className="text-xs font-semibold text-zinc-100">OSV Watchdog (Flow A)</h2>
                  <StatusPill
                    status={runtimeStatus?.watchdog.enabled ? 'active' : 'off'}
                    subtle
                  />
                </div>
                <Button
                  variant="secondary"
                  size="xs"
                  disabled={!isOrgAdmin || pollingWatchdog}
                  onClick={() => void handlePollWatchdog()}
                  title={isOrgAdmin ? 'Query api.osv.dev for locked target packages' : 'org_admin required'}
                >
                  <RefreshCw className={`h-3 w-3 ${pollingWatchdog ? 'animate-spin' : ''}`} />
                  {pollingWatchdog ? 'Polling OSV…' : 'Poll OSV Now'}
                </Button>
              </div>
              <p className="text-[0.75rem] text-zinc-400">
                Polls <code className="font-mono text-zinc-300">api.osv.dev</code> every{' '}
                {Math.round((runtimeStatus?.watchdog.intervalMs ?? 900_000) / 60_000)} min for exact locked dependency matches across registered targets.
              </p>
              {lastTick ? (
                <div className="af-subcard grid grid-cols-2 gap-2 p-3 font-mono text-[0.75rem] text-zinc-300 tabular-nums sm:grid-cols-4">
                  <span>{lastTick.packagesQueried} pkg(s)</span>
                  <span>{lastTick.advisoriesFetched} fetched</span>
                  <span>{lastTick.incidentsOpened} opened</span>
                  <span>{lastTick.skippedKnown} known</span>
                </div>
              ) : (
                <p className="text-[0.75rem] text-zinc-500">No poll recorded in this process yet.</p>
              )}
              {pollError && <InlineAlert tone="danger">{pollError}</InlineAlert>}
            </div>

            <div className="af-island space-y-3 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[#26262f] pb-3">
                <div className="flex items-center gap-2">
                  <Clock className="h-3.5 w-3.5 text-zinc-400" />
                  <h2 className="text-xs font-semibold text-zinc-100">Scheduled Code Audits (Flow B)</h2>
                </div>
                <span className="font-mono text-[0.6875rem] text-zinc-500">
                  Runs at 0{runtimeStatus?.auditScheduler.scheduledHour ?? 2}:00 server time
                </span>
              </div>
              {targets.length === 0 ? (
                <p className="text-xs text-zinc-500">No registered targets configured yet.</p>
              ) : (
                <div className="divide-y divide-dashed divide-[#26262f]">
                  {targets.map((target) => {
                    const mode = schedules[target.targetId] ?? 'off';
                    return (
                      <div
                        key={target.targetId}
                        className="flex items-center justify-between gap-3 py-2.5 text-xs"
                      >
                        <span className="truncate font-mono text-zinc-200">{target.targetId}</span>
                        <select
                          aria-label={`Audit schedule for ${target.targetId}`}
                          value={mode}
                          disabled={!isOrgAdmin || savingScheduleFor === target.targetId}
                          onChange={(e) =>
                            void handleScheduleChange(
                              target.targetId,
                              e.target.value as AuditScheduleMode,
                            )
                          }
                          className="af-capsule-select h-7.5 font-mono text-[0.75rem]"
                        >
                          <option value="off">off</option>
                          <option value="nightly_diff">nightly_diff</option>
                          <option value="weekly_full">weekly_full</option>
                        </select>
                      </div>
                    );
                  })}
                </div>
              )}
              {scheduleError && <InlineAlert tone="danger">{scheduleError}</InlineAlert>}
            </div>
          </section>

          <GatewayMonitorPanel onOpenIncident={openIncident} />
        </div>
      </div>
    </div>
  );
}
