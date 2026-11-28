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
  type CuratedThreatPresetDto,
  type RuntimeStatusDto,
  type ThreatBulletinDto,
  type WatchdogConfigDto,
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
  const [watchdogConfig, setWatchdogConfig] = useState<WatchdogConfigDto | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const [runningWatchdogNow, setRunningWatchdogNow] = useState(false);
  const [bulletins, setBulletins] = useState<ThreatBulletinDto[]>([]);
  const [curatedPresets, setCuratedPresets] = useState<CuratedThreatPresetDto[]>([]);
  const [manualTab, setManualTab] = useState<'osv' | 'threat'>('osv');
  const [bulletinKey, setBulletinKey] = useState('');
  const [bulletinTitle, setBulletinTitle] = useState('');
  const [bulletinSeverity, setBulletinSeverity] = useState<'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW'>('HIGH');
  const [bulletinCwe, setBulletinCwe] = useState('CWE-287');
  const [bulletinSummary, setBulletinSummary] = useState('');
  const [submittingBulletin, setSubmittingBulletin] = useState(false);
  const [bulletinError, setBulletinError] = useState<string | null>(null);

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
    void securityApi
      .getWatchdogConfig()
      .then((res) => {
        if (!cancelled) setWatchdogConfig(res.config);
      })
      .catch(() => undefined);
    void securityApi
      .listWatchdogBulletins()
      .then((res) => {
        if (cancelled) return;
        setBulletins(res.bulletins);
        setCuratedPresets(res.curatedPresets);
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

  const handleUpdateWatchdogConfig = async (patch: Partial<WatchdogConfigDto>) => {
    setSavingConfig(true);
    try {
      const res = await securityApi.updateWatchdogConfig(patch);
      setWatchdogConfig(res.config);
      showToast('Auto-Watchdog configuration updated.');
    } catch (err) {
      setPollError(err instanceof Error ? err.message : 'Failed to update watchdog config');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleRunWatchdogNow = async () => {
    setRunningWatchdogNow(true);
    setPollError(null);
    try {
      const res = await securityApi.runWatchdogNow();
      if (res.osvTick) setLastTick(res.osvTick);
      const [cfgRes, bulRes] = await Promise.all([
        securityApi.getWatchdogConfig(),
        securityApi.listWatchdogBulletins(),
      ]);
      setWatchdogConfig(cfgRes.config);
      setBulletins(bulRes.bulletins);
      await loadAdvisories();
      showToast(
        `Dual-Radar Watchdog completed: ${res.bulletinsProcessed} bulletin(s) hunted, ${res.incidentsOpened} incident(s) opened.`,
      );
    } catch (err) {
      setPollError(err instanceof Error ? err.message : 'Failed to run watchdog');
    } finally {
      setRunningWatchdogNow(false);
    }
  };

  const handleSubmitBulletin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBulletinError(null);
    setSubmittingBulletin(true);
    try {
      const res = await securityApi.submitWatchdogBulletin({
        bulletinKey: bulletinKey.trim() || undefined,
        title: bulletinTitle.trim() || undefined,
        severity: bulletinSeverity,
        cweId: bulletinCwe.trim() || undefined,
        summary: bulletinSummary.trim() || undefined,
      });
      const bulRes = await securityApi.listWatchdogBulletins();
      setBulletins(bulRes.bulletins);
      const opened = res.huntRuns.filter((r) => r.outcome === 'incident_opened').length;
      showToast(`Hunted ${res.bulletin.bulletinKey}: ${opened} incident(s) opened.`);
      setBulletinKey('');
      setBulletinTitle('');
      setBulletinSummary('');
    } catch (err) {
      setBulletinError(err instanceof Error ? err.message : 'Failed to submit threat bulletin');
    } finally {
      setSubmittingBulletin(false);
    }
  };

  const handleRunPreset = async (presetKey: string) => {
    setBulletinError(null);
    setSubmittingBulletin(true);
    try {
      const res = await securityApi.submitWatchdogBulletin({ presetKey });
      const bulRes = await securityApi.listWatchdogBulletins();
      setBulletins(bulRes.bulletins);
      const opened = res.huntRuns.filter((r) => r.outcome === 'incident_opened').length;
      showToast(`Hunted ${res.bulletin.bulletinKey}: ${opened} incident(s) opened.`);
    } catch (err) {
      setBulletinError(err instanceof Error ? err.message : 'Failed to run preset');
    } finally {
      setSubmittingBulletin(false);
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

      <AuditRunPanel
        auditRunId={auditRunId}
        onOpenIncident={openIncident}
        onViewAuditIncidents={viewAuditIncidents}
      />

      <section
        data-testid="auto-watchdog-control-center"
        className="space-y-4 rounded-lg border border-zinc-800 bg-[#111114] p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
          <div className="flex items-center gap-2.5">
            <Radar className="h-4 w-4 text-sky-400" />
            <div>
              <h2 className="text-xs font-semibold text-zinc-100">
                Dual-Radar Autonomous Watchdog
              </h2>
              <p className="text-[0.75rem] text-zinc-500">
                Track 1: OSV Lockfile Matching · Track 2: Threat Pattern &amp; Emerging Research Hunting
              </p>
            </div>
            <StatusPill
              status={
                watchdogConfig?.paused
                  ? 'paused'
                  : watchdogConfig?.enabled
                    ? 'active'
                    : 'off'
              }
              subtle
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={watchdogConfig?.enabled ? 'secondary' : 'primary'}
              size="xs"
              disabled={!isOrgAdmin || savingConfig || !watchdogConfig}
              onClick={() =>
                void handleUpdateWatchdogConfig({ enabled: !watchdogConfig?.enabled })
              }
            >
              {watchdogConfig?.enabled ? 'Disable Auto-Watchdog' : 'Enable Auto-Watchdog'}
            </Button>
            {watchdogConfig?.enabled && (
              <Button
                variant="secondary"
                size="xs"
                disabled={!isOrgAdmin || savingConfig}
                onClick={() =>
                  void handleUpdateWatchdogConfig({ paused: !watchdogConfig.paused })
                }
              >
                {watchdogConfig.paused ? 'Resume' : 'Emergency Pause'}
              </Button>
            )}
            <Button
              variant="primary"
              size="xs"
              disabled={!isOrgAdmin || runningWatchdogNow}
              onClick={() => void handleRunWatchdogNow()}
            >
              <RefreshCw className={`h-3 w-3 ${runningWatchdogNow ? 'animate-spin' : ''}`} />
              {runningWatchdogNow ? 'Running Dual-Radar…' : 'Run Watchdog Now'}
            </Button>
          </div>
        </div>

        {watchdogConfig && (
          <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <label className="flex items-center justify-between rounded-md border border-zinc-800/80 bg-[#09090b] px-3 py-2">
              <span className="text-zinc-300">Track 1: OSV Lockfile</span>
              <input
                type="checkbox"
                checked={watchdogConfig.osvEnabled}
                disabled={!isOrgAdmin || savingConfig}
                onChange={(e) =>
                  void handleUpdateWatchdogConfig({ osvEnabled: e.target.checked })
                }
                className="accent-sky-400"
              />
            </label>
            <label className="flex items-center justify-between rounded-md border border-zinc-800/80 bg-[#09090b] px-3 py-2">
              <span className="text-zinc-300">Track 2: Threat Pattern Intel</span>
              <input
                type="checkbox"
                checked={watchdogConfig.threatIntelEnabled}
                disabled={!isOrgAdmin || savingConfig}
                onChange={(e) =>
                  void handleUpdateWatchdogConfig({ threatIntelEnabled: e.target.checked })
                }
                className="accent-sky-400"
              />
            </label>
            <label className="flex items-center justify-between gap-2 rounded-md border border-zinc-800/80 bg-[#09090b] px-3 py-2">
              <span className="text-zinc-400">Interval</span>
              <select
                aria-label="Watchdog interval"
                value={watchdogConfig.intervalMinutes}
                disabled={!isOrgAdmin || savingConfig}
                onChange={(e) =>
                  void handleUpdateWatchdogConfig({ intervalMinutes: Number(e.target.value) })
                }
                className="rounded border border-zinc-800 bg-[#111114] px-2 py-0.5 font-mono text-[0.75rem] text-zinc-200 outline-none"
              >
                <option value={15}>15m</option>
                <option value={60}>60m</option>
                <option value={360}>6h</option>
                <option value={1440}>24h</option>
              </select>
            </label>
            <label className="flex items-center justify-between gap-2 rounded-md border border-zinc-800/80 bg-[#09090b] px-3 py-2">
              <span className="text-zinc-400">Min Severity</span>
              <select
                aria-label="Watchdog minimum severity"
                value={watchdogConfig.minSeverity}
                disabled={!isOrgAdmin || savingConfig}
                onChange={(e) =>
                  void handleUpdateWatchdogConfig({
                    minSeverity: e.target.value as WatchdogConfigDto['minSeverity'],
                  })
                }
                className="rounded border border-zinc-800 bg-[#111114] px-2 py-0.5 font-mono text-[0.75rem] text-zinc-200 outline-none"
              >
                <option value="CRITICAL">CRITICAL</option>
                <option value="HIGH">HIGH</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="LOW">LOW</option>
              </select>
            </label>
          </div>
        )}
      </section>

      <section
        data-testid="signal-automation-panel"
        className="grid grid-cols-1 gap-4 lg:grid-cols-2"
      >
        <div className="space-y-3 rounded-lg border border-zinc-800 bg-[#111114] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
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
            <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[0.75rem] text-zinc-300 tabular-nums">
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

        <div className="space-y-3 rounded-lg border border-zinc-800 bg-[#111114] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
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
            <div className="divide-y divide-zinc-800/70">
              {targets.map((target) => {
                const mode = schedules[target.targetId] ?? 'off';
                return (
                  <div
                    key={target.targetId}
                    className="flex items-center justify-between gap-3 py-2 text-xs"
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
                      className="h-7 rounded-md border border-zinc-800 bg-[#09090b] px-2 font-mono text-[0.75rem] text-zinc-200 outline-none focus:border-zinc-600 disabled:opacity-60"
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

      <section
        data-testid="threat-bulletins-panel"
        className="space-y-3 rounded-lg border border-zinc-800 bg-[#111114] p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
          <div>
            <h2 className="text-xs font-semibold text-zinc-100">
              Threat Pattern Intelligence &amp; Hunt Campaigns ({bulletins.length})
            </h2>
            <p className="text-[0.75rem] text-zinc-500">
              Zero-token Knowledge Graph pre-filtering across registered targets before opening targeted incidents.
            </p>
          </div>
        </div>
        {bulletins.length === 0 ? (
          <p className="text-xs text-zinc-500">
            No threat pattern bulletins hunted yet. Enable Auto-Watchdog or run a preset below.
          </p>
        ) : (
          <div className="divide-y divide-zinc-800/70">
            {bulletins.map((b) => (
              <div key={b.id} className="space-y-2 py-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-zinc-100">{b.bulletinKey}</span>
                    <StatusPill status={b.severity} subtle />
                    <span className="font-mono text-[0.7rem] text-zinc-500">{b.cweId}</span>
                  </div>
                  <span className="text-[0.7rem] text-zinc-500">{b.sourceKind}</span>
                </div>
                <div className="font-medium text-zinc-200">{b.title}</div>
                <p className="text-[0.75rem] text-zinc-400">{b.patternCard.patternSummary}</p>
                {b.huntRuns && b.huntRuns.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {b.huntRuns.map((run) => (
                      <div
                        key={run.id}
                        className="flex items-center gap-2 rounded border border-zinc-800 bg-[#09090b] px-2.5 py-1 text-[0.7rem]"
                      >
                        <span className="font-mono text-zinc-300">{run.targetId}</span>
                        <StatusPill status={run.outcome} subtle />
                        {run.incidentId && (
                          <button
                            type="button"
                            onClick={() => openIncident(run.incidentId!)}
                            className="font-medium text-sky-400 hover:underline"
                          >
                            Open →
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.35fr_1fr]">
        <div className="space-y-4 rounded-lg border border-zinc-800 bg-[#111114] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
            <div>
              <h2 className="text-xs font-semibold text-zinc-100">Manual Signal Intake</h2>
              <p className="mt-0.5 text-[0.75rem] text-zinc-500">
                Submit an OSV advisory JSON or a Threat Bulletin / Emerging Research pattern manually.
              </p>
            </div>
            <div className="flex rounded-md border border-zinc-800 bg-[#09090b] p-0.5 text-[0.75rem]">
              <button
                type="button"
                onClick={() => setManualTab('osv')}
                className={`rounded px-2.5 py-1 font-medium transition ${
                  manualTab === 'osv' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                OSV Lockfile JSON
              </button>
              <button
                type="button"
                onClick={() => setManualTab('threat')}
                className={`rounded px-2.5 py-1 font-medium transition ${
                  manualTab === 'threat' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Threat Bulletin / Research
              </button>
            </div>
          </div>

          {manualTab === 'osv' ? (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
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
          ) : (
            <div className="space-y-4">
              {curatedPresets.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[0.75rem] font-medium text-zinc-400">
                    One-Click Emerging Threat Presets (2025–2026)
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {curatedPresets.map((preset) => (
                      <button
                        key={preset.presetKey}
                        type="button"
                        disabled={!isOrgAdmin || submittingBulletin}
                        onClick={() => void handleRunPreset(preset.presetKey)}
                        className="rounded-md border border-zinc-800 bg-[#09090b] p-2.5 text-left transition hover:border-zinc-600 disabled:opacity-60"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[0.75rem] font-semibold text-zinc-100">
                            {preset.bulletinKey}
                          </span>
                          <StatusPill status={preset.severity} subtle />
                        </div>
                        <div className="mt-1 line-clamp-1 text-[0.7rem] text-zinc-400">
                          {preset.title}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <form onSubmit={(e) => void handleSubmitBulletin(e)} className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <label className="block space-y-1">
                    <span className="text-[0.75rem] font-medium text-zinc-400">Bulletin Key</span>
                    <input
                      type="text"
                      value={bulletinKey}
                      onChange={(e) => setBulletinKey(e.target.value)}
                      placeholder="CVE-2025-29927"
                      className="h-8 w-full rounded-md border border-zinc-800 bg-[#09090b] px-2.5 text-xs text-zinc-100 outline-none focus:border-zinc-600"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[0.75rem] font-medium text-zinc-400">Severity</span>
                    <select
                      value={bulletinSeverity}
                      onChange={(e) =>
                        setBulletinSeverity(e.target.value as 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW')
                      }
                      className="h-8 w-full rounded-md border border-zinc-800 bg-[#09090b] px-2 text-xs text-zinc-100 outline-none"
                    >
                      <option value="CRITICAL">CRITICAL</option>
                      <option value="HIGH">HIGH</option>
                      <option value="MEDIUM">MEDIUM</option>
                      <option value="LOW">LOW</option>
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[0.75rem] font-medium text-zinc-400">CWE</span>
                    <input
                      type="text"
                      value={bulletinCwe}
                      onChange={(e) => setBulletinCwe(e.target.value)}
                      placeholder="CWE-287"
                      className="h-8 w-full rounded-md border border-zinc-800 bg-[#09090b] px-2.5 text-xs text-zinc-100 outline-none focus:border-zinc-600"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-[0.75rem] font-medium text-zinc-400">Title</span>
                  <input
                    type="text"
                    value={bulletinTitle}
                    onChange={(e) => setBulletinTitle(e.target.value)}
                    placeholder="Middleware Subrequest Header Auth Bypass"
                    className="h-8 w-full rounded-md border border-zinc-800 bg-[#09090b] px-3 text-xs text-zinc-100 outline-none focus:border-zinc-600"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[0.75rem] font-medium text-zinc-400">
                    Attack Mechanism / Research Summary
                  </span>
                  <textarea
                    rows={4}
                    value={bulletinSummary}
                    onChange={(e) => setBulletinSummary(e.target.value)}
                    placeholder="Describe the attack pattern, header/parser differential, or race condition..."
                    className="w-full rounded-md border border-zinc-800 bg-[#09090b] p-3 text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-600"
                  />
                </label>

                {bulletinError && <InlineAlert tone="danger">{bulletinError}</InlineAlert>}

                <div className="flex justify-end">
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={!isOrgAdmin || submittingBulletin || !bulletinSummary.trim()}
                  >
                    {submittingBulletin ? 'Hunting Targets…' : 'Distill & Hunt Targets'}
                  </Button>
                </div>
              </form>
            </div>
          )}
        </div>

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
