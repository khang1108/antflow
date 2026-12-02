import { useCallback, useEffect, useState } from 'react';
import { VexStatementsPanel } from './VexStatementsPanel';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FileWarning,
  Radar,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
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
  type UpdateWatchdogConfigInputDto,
  type WatchdogConfigDto,
  type WatchdogCoverageDto,
  type WatchdogPollRunDto,
  type WatchdogTickDto,
} from '@/shared/api/securityApi';
import { TARGETS_UPDATED_EVENT } from '@/features/repositories/repositories.utils';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { PageHeader } from '@/shared/ui/PageHeader';
import { VexPanel } from '@/features/security-review/components/VexPanel';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { StatusPill } from '@/shared/ui/StatusPill';
import { AdvisoryExplorerPanel } from './AdvisoryExplorerPanel';
import { AuditRunPanel } from './AuditRunPanel';
import { GatewayMonitorPanel } from './GatewayMonitorPanel';
import { NewSecurityAuditModal } from './NewSecurityAuditModal';
import { WatchdogCoverageStrip } from './WatchdogCoverageStrip';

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

const QUICK_ADVISORY_SAMPLES: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'GHSA-jf85-cpcp-j695', label: 'GHSA-jf85-cpcp-j695 · lodash' },
  { id: 'GHSA-35jh-r3h4-6jhm', label: 'GHSA-35jh-r3h4-6jhm · lodash' },
  { id: 'CVE-2024-29041', label: 'CVE-2024-29041 · express' },
];

const TEXTAREA_CLASS =
  'w-full rounded-2xl border border-[var(--border-input)] bg-[var(--bg-input)] p-3.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300/45 focus-visible:border-zinc-400';

type SignalSourcesTab = 'watchdog' | 'advisories' | 'runtime';

const SIGNAL_TABS: ReadonlyArray<{ id: SignalSourcesTab; label: string }> = [
  { id: 'watchdog', label: 'Watchdog & Coverage' },
  { id: 'advisories', label: 'Advisories & VEX' },
  { id: 'runtime', label: 'Gateway & Audits' },
];

export interface AdvisoryImportPageProps {
  initialCoverage?: WatchdogCoverageDto | null;
  initialHistory?: WatchdogPollRunDto[];
  initialTargets?: SecurityTargetSummary[];
  initialAdvisories?: AdvisoryRecordSummary[];
  initialRuntimeStatus?: RuntimeStatusDto | null;
  initialWatchdogConfig?: WatchdogConfigDto | null;
  initialRawDisclosureOpen?: boolean;
  initialSelectedTargetIds?: string[];
  initialLookupAdvisoryId?: string;
}

export function AdvisoryImportPage({
  initialCoverage = null,
  initialHistory = [],
  initialTargets = [],
  initialAdvisories = [],
  initialRuntimeStatus = null,
  initialWatchdogConfig = null,
  initialRawDisclosureOpen = false,
  initialSelectedTargetIds = [],
  initialLookupAdvisoryId = '',
}: AdvisoryImportPageProps) {
  const [activeTab, setActiveTab] = useState<SignalSourcesTab>(() =>
    initialRawDisclosureOpen || initialLookupAdvisoryId ? 'advisories' : 'watchdog',
  );
  const [lookupAdvisoryId, setLookupAdvisoryId] = useState(initialLookupAdvisoryId);
  const [rawJson, setRawJson] = useState('');
  const [showRawOsvDisclosure, setShowRawOsvDisclosure] = useState(initialRawDisclosureOpen);
  const [selectedTargetIds, setSelectedTargetIds] = useState<string[]>(initialSelectedTargetIds);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportAdvisoryResponse | null>(null);
  const [advisories, setAdvisories] = useState<AdvisoryRecordSummary[]>(initialAdvisories);
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [auditRunId, setAuditRunId] = useState<string | null>(null);
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatusDto | null>(initialRuntimeStatus);
  const [lastTick, setLastTick] = useState<WatchdogTickDto | null>(
    initialRuntimeStatus?.watchdog.lastTick ?? null,
  );
  const [pollingWatchdog, setPollingWatchdog] = useState(false);
  const [scanningTargetId, setScanningTargetId] = useState<string | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);
  const [coverage, setCoverage] = useState<WatchdogCoverageDto | null>(initialCoverage);
  const [coverageLoading, setCoverageLoading] = useState(initialCoverage === null);
  const [coverageError, setCoverageError] = useState<string | null>(null);
  const [pollHistory, setPollHistory] = useState<WatchdogPollRunDto[]>(initialHistory);
  const [targets, setTargets] = useState<SecurityTargetSummary[]>(initialTargets);
  const [schedules, setSchedules] = useState<Record<string, AuditScheduleMode>>({});
  const [savingScheduleFor, setSavingScheduleFor] = useState<string | null>(null);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [watchdogConfig, setWatchdogConfig] = useState<WatchdogConfigDto | null>(
    initialWatchdogConfig,
  );
  const [savingConfig, setSavingConfig] = useState(false);
  const [runningWatchdogNow, setRunningWatchdogNow] = useState(false);
  const [bulletins, setBulletins] = useState<ThreatBulletinDto[]>([]);
  const [curatedPresets, setCuratedPresets] = useState<CuratedThreatPresetDto[]>([]);
  const [manualTab, setManualTab] = useState<'osv' | 'threat'>('osv');
  const [bulletinKey, setBulletinKey] = useState('');
  const [bulletinTitle, setBulletinTitle] = useState('');
  const [bulletinSeverity, setBulletinSeverity] = useState<
    'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW'
  >('HIGH');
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

  const loadCoverageAndHistory = useCallback(async () => {
    try {
      const [covRes, histRes] = await Promise.all([
        securityApi.getWatchdogCoverage(),
        securityApi.getWatchdogHistory(15),
      ]);
      setCoverage(covRes);
      setPollHistory(histRes.pollRuns);
      setCoverageError(null);
    } catch (err) {
      setCoverageError(err instanceof Error ? err.message : 'Unable to load watchdog coverage');
    } finally {
      setCoverageLoading(false);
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
    void Promise.all([
      securityApi.getWatchdogCoverage(),
      securityApi.getWatchdogHistory(15),
    ])
      .then(([covRes, histRes]) => {
        if (cancelled) return;
        setCoverage(covRes);
        setPollHistory(histRes.pollRuns);
        setCoverageError(null);
      })
      .catch((err) => {
        if (!cancelled) {
          setCoverageError(err instanceof Error ? err.message : 'Unable to load watchdog coverage');
        }
      })
      .finally(() => {
        if (!cancelled) setCoverageLoading(false);
      });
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
          setSelectedTargetIds((prev) =>
            prev.filter((id) => list.some((t) => t.targetId === id)),
          );
        })
        .catch(() => undefined);
      void loadCoverageAndHistory();
    };
    window.addEventListener(TARGETS_UPDATED_EVENT, onTargetsUpdated);
    return () => {
      window.removeEventListener(TARGETS_UPDATED_EVENT, onTargetsUpdated);
    };
  }, [fetchTargetsAndSchedules, loadCoverageAndHistory]);

  const handlePollWatchdog = async () => {
    setPollingWatchdog(true);
    setPollError(null);
    try {
      const { tick } = await securityApi.pollWatchdog();
      setLastTick(tick);
      await Promise.all([loadAdvisories(), loadCoverageAndHistory()]);
      showToast(
        `OSV Watchdog polled ${tick.packagesQueried} package(s): ${tick.incidentsOpened} opened, ${tick.queuedCount ?? 0} queued, ${tick.skippedKnown} known.`,
      );
    } catch (err) {
      setPollError(err instanceof Error ? err.message : 'Failed to poll OSV');
    } finally {
      setPollingWatchdog(false);
    }
  };

  const handleScanTarget = async (targetId: string) => {
    setScanningTargetId(targetId);
    setPollError(null);
    try {
      const { tick } = await securityApi.pollWatchdog([targetId]);
      setLastTick(tick);
      await Promise.all([loadAdvisories(), loadCoverageAndHistory()]);
      showToast(
        `Scanned ${targetId}: ${tick.packagesQueried} pkg(s), ${tick.incidentsOpened} opened, ${tick.queuedCount ?? 0} queued.`,
      );
    } catch (err) {
      setPollError(err instanceof Error ? err.message : `Failed to poll OSV for ${targetId}`);
    } finally {
      setScanningTargetId(null);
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

  const handleUpdateWatchdogConfig = async (patch: UpdateWatchdogConfigInputDto) => {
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
      await Promise.all([loadAdvisories(), loadCoverageAndHistory()]);
      showToast(
        `Dual-Radar Watchdog completed: ${res.bulletinsProcessed} bulletin(s) hunted, ${res.campaignsStarted} focused campaign(s) started. Incidents open only for judge-confirmed exploits.`,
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
      const label = res.bulletin?.bulletinKey ?? (bulletinKey.trim() || 'bulletin');
      showToast(`Hunted ${label}: ${opened} incident(s) opened.`);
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
      const label = res.bulletin?.bulletinKey ?? presetKey;
      showToast(`Hunted ${label}: ${opened} incident(s) opened.`);
    } catch (err) {
      setBulletinError(err instanceof Error ? err.message : 'Failed to run preset');
    } finally {
      setSubmittingBulletin(false);
    }
  };

  const toggleTargetSelection = (targetId: string) => {
    setSelectedTargetIds((prev) =>
      prev.includes(targetId) ? prev.filter((id) => id !== targetId) : [...prev, targetId],
    );
  };

  const handleLookupAdvisory = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = lookupAdvisoryId.trim();
    if (!trimmed) {
      setError('Enter a CVE or GHSA advisory ID (for example GHSA-jf85-cpcp-j695).');
      return;
    }
    setError(null);
    setResult(null);
    setSubmitting(true);
    try {
      const response = await incidentsApi.lookupAdvisory(
        trimmed,
        selectedTargetIds.length > 0 ? selectedTargetIds : undefined,
      );
      setResult(response);
      await Promise.all([loadAdvisories(), loadCoverageAndHistory()]);
      showToast(
        `Looked up ${response.advisory.advisoryId}: ${response.results.length} target(s) evaluated.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to look up advisory');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitRawOsv = async (e: React.FormEvent) => {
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

    setSubmitting(true);
    try {
      const response = await incidentsApi.importAdvisory(
        parsed,
        selectedTargetIds.length > 0 ? selectedTargetIds : undefined,
      );
      setResult(response);
      await Promise.all([loadAdvisories(), loadCoverageAndHistory()]);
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

  const scheduledTargetsCount = Object.values(schedules).filter((mode) => mode !== 'off').length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Signal Sources"
        subtitle="Contextual CVE lookup, autonomous lockfile watchdog, scheduled code audits, and live Shield Gateway monitoring."
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setManualTab('osv');
                setShowRawOsvDisclosure(true);
                setRawJson(SAMPLE_OSV_JSON);
              }}
            >
              Load Sample OSV
            </Button>
            <Button
              variant="primary"
              disabled={!isOrgAdmin}
              title={isOrgAdmin ? undefined : 'org_admin required'}
              onClick={() => setAuditModalOpen(true)}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              New Code Audit
            </Button>
          </>
        }
      />

      <NewSecurityAuditModal
        open={auditModalOpen}
        onClose={() => setAuditModalOpen(false)}
        onAuditCreated={(id) => {
          setAuditRunId(id);
          setActiveTab('runtime');
        }}
      />

      <div className="af-island flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        <div role="tablist" aria-label="Signal Sources sections" className="af-pill-tabs">
          {SIGNAL_TABS.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  selected
                    ? 'bg-zinc-100 font-semibold text-zinc-950 shadow-sm'
                    : 'text-zinc-400 hover:bg-[var(--bg-surface)] hover:text-zinc-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      <div role="tabpanel" hidden={activeTab !== 'advisories'} className={activeTab === 'advisories' ? 'space-y-5' : 'hidden'}>
        <VexPanel />
      </div>

      <div role="tabpanel" hidden={activeTab !== 'watchdog'} className={activeTab === 'watchdog' ? 'space-y-5' : 'hidden'}>
        <WatchdogCoverageStrip
          coverage={coverage}
          history={pollHistory}
          runtimeStatus={runtimeStatus}
          watchdogConfig={watchdogConfig}
          scheduledTargetsCount={scheduledTargetsCount}
          isOrgAdmin={isOrgAdmin}
          scanningTargetId={scanningTargetId}
          loading={coverageLoading}
          error={coverageError}
          onScanTarget={(id) => void handleScanTarget(id)}
        />
      </div>

      <div role="tabpanel" hidden={activeTab !== 'runtime'} className={activeTab === 'runtime' ? 'space-y-5' : 'hidden'}>
        <AuditRunPanel
          auditRunId={auditRunId}
          onOpenIncident={openIncident}
          onViewAuditIncidents={viewAuditIncidents}
        />
      </div>

      <div role="tabpanel" hidden={activeTab !== 'watchdog'} className={activeTab === 'watchdog' ? 'space-y-5' : 'hidden'}>
      <section
        data-testid="auto-watchdog-control-center"
        className="af-island space-y-4 p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <Radar className="h-4 w-4 text-sky-400" />
            <div>
              <h2 className="text-xs font-semibold text-zinc-100">
                Dual-Radar Autonomous Watchdog
              </h2>
              <p className="text-[0.75rem] text-zinc-400">
                Track 1: OSV Lockfile Matching · Track 2: Threat Pattern &amp; Emerging Research
                Hunting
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
              variant="secondary"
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
              variant="secondary"
              size="xs"
              disabled={!isOrgAdmin || pollingWatchdog}
              onClick={() => void handlePollWatchdog()}
              title={
                isOrgAdmin
                  ? 'Query api.osv.dev for locked target packages'
                  : 'org_admin required'
              }
            >
              <RefreshCw className={`h-3 w-3 ${pollingWatchdog ? 'animate-spin' : ''}`} />
              {pollingWatchdog ? 'Polling OSV…' : 'Poll OSV Only'}
            </Button>
            <Button
              variant="secondary"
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
          <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-5">
            <label className="af-subcard flex items-center justify-between px-3.5 py-2.5">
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
            <label className="af-subcard flex items-center justify-between px-3.5 py-2.5">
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
            <label className="af-subcard flex items-center justify-between px-3.5 py-2.5">
              <span className="text-zinc-300">Git Auto-Sync</span>
              <input
                type="checkbox"
                checked={watchdogConfig.gitSyncEnabled}
                disabled={!isOrgAdmin || savingConfig}
                onChange={(e) =>
                  void handleUpdateWatchdogConfig({ gitSyncEnabled: e.target.checked })
                }
                className="accent-sky-400"
              />
            </label>
            <label className="af-subcard flex items-center justify-between gap-2 px-3.5 py-2">
              <span className="text-zinc-400">Interval</span>
              <select
                aria-label="Watchdog interval"
                value={watchdogConfig.intervalMinutes}
                disabled={!isOrgAdmin || savingConfig}
                onChange={(e) =>
                  void handleUpdateWatchdogConfig({ intervalMinutes: Number(e.target.value) })
                }
                className="af-capsule-select h-7.5 font-mono text-[0.75rem]"
              >
                <option value={15}>15m</option>
                <option value={60}>60m</option>
                <option value={360}>6h</option>
                <option value={1440}>24h</option>
              </select>
            </label>
            <label className="af-subcard flex items-center justify-between gap-2 px-3.5 py-2">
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
                className="af-capsule-select h-7.5 font-mono text-[0.75rem]"
              >
                <option value="CRITICAL">CRITICAL</option>
                <option value="HIGH">HIGH</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="LOW">LOW</option>
              </select>
            </label>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-dashed border-[var(--border-subtle-strong)] pt-3 text-[0.75rem]">
          <span className="text-zinc-400">
            Last OSV Lockfile Poll (<code className="font-mono text-zinc-300">api.osv.dev</code>):
          </span>
          {lastTick ? (
            <div className="flex flex-wrap items-center gap-3 font-mono text-zinc-300 tabular-nums">
              <span>{lastTick.packagesQueried} pkg(s)</span>
              <span>· {lastTick.advisoriesFetched} fetched</span>
              <span>· {lastTick.incidentsOpened} opened</span>
              {typeof lastTick.queuedCount === 'number' && lastTick.queuedCount > 0 && (
                <span className="text-amber-300">· {lastTick.queuedCount} queued</span>
              )}
              {typeof lastTick.filteredCount === 'number' && (
                <span className="text-zinc-400">· {lastTick.filteredCount} filtered</span>
              )}
              <span>· {lastTick.skippedKnown} known</span>
            </div>
          ) : (
            <span className="text-zinc-400">No OSV poll recorded in this process yet.</span>
          )}
        </div>
        {pollError && <InlineAlert tone="danger">{pollError}</InlineAlert>}
      </section>

      <section data-testid="signal-automation-panel" className="af-island space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
          <div className="flex items-center gap-2">
            <Clock className="h-3.5 w-3.5 text-zinc-400" />
            <h2 className="text-xs font-semibold text-zinc-100">Scheduled Code Audits (Flow B)</h2>
          </div>
          <span className="font-mono text-[0.6875rem] text-zinc-400">
            Runs at 0{runtimeStatus?.auditScheduler.scheduledHour ?? 2}:00 server time
          </span>
        </div>
        {targets.length === 0 ? (
          <p className="text-xs text-zinc-400">No registered targets configured yet.</p>
        ) : (
          <div className="divide-y divide-dashed divide-[var(--border-subtle-strong)]">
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
      </section>
      </div>

      <div role="tabpanel" hidden={activeTab !== 'runtime'} className={activeTab === 'runtime' ? 'space-y-5' : 'hidden'}>
        <GatewayMonitorPanel onOpenIncident={openIncident} />
      </div>

      <div role="tabpanel" hidden={activeTab !== 'advisories'} className={activeTab === 'advisories' ? 'space-y-5' : 'hidden'}>
      <section
        data-testid="threat-bulletins-panel"
        className="af-island space-y-3 p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
          <div>
            <h2 className="text-xs font-semibold text-zinc-100">
              Threat Pattern Intelligence &amp; Hunt Campaigns ({bulletins.length})
            </h2>
            <p className="text-[0.75rem] text-zinc-400">
              Zero-token Knowledge Graph pre-filtering across registered targets before opening
              targeted incidents.
            </p>
          </div>
        </div>
        {bulletins.length === 0 ? (
          <p className="text-xs text-zinc-400">
            No threat pattern bulletins hunted yet. Enable Auto-Watchdog or run a preset below.
          </p>
        ) : (
          <div className="divide-y divide-dashed divide-[var(--border-subtle-strong)]">
            {bulletins.map((b) => (
              <div key={b.id} className="space-y-2 py-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-zinc-100">{b.bulletinKey}</span>
                    <StatusPill status={b.severity} subtle />
                    <span className="font-mono text-[0.7rem] text-zinc-400">{b.cweId}</span>
                  </div>
                  <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-400">
                    {b.sourceKind}
                  </span>
                </div>
                <div className="font-medium text-zinc-200">{b.title}</div>
                <p className="text-[0.75rem] text-zinc-400">{b.patternCard.patternSummary}</p>
                {b.huntRuns && b.huntRuns.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {b.huntRuns.map((run) => (
                      <div
                        key={run.id}
                        className="flex items-center gap-2 rounded-full border border-[var(--border-input)] bg-[#18181f] px-3 py-1 text-[0.7rem]"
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

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[1fr_1.35fr]">
        <div className="af-island space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
            <div>
              <h2 className="text-xs font-semibold text-zinc-100">Manual Signal Intake</h2>
              <p className="mt-0.5 text-[0.75rem] text-zinc-400">
                Look up a CVE / GHSA advisory by ID or hunt an emerging threat pattern.
              </p>
            </div>
            <div className="af-pill-tabs text-[0.75rem]">
              <button
                type="button"
                onClick={() => setManualTab('osv')}
                className={`rounded-full px-3 py-1 font-medium transition-colors ${
                  manualTab === 'osv'
                    ? 'bg-zinc-100 font-semibold text-zinc-950 shadow-sm'
                    : 'text-zinc-400 hover:bg-[#1e1e26] hover:text-zinc-200'
                }`}
              >
                OSV &amp; CVE Lookup
              </button>
              <button
                type="button"
                onClick={() => setManualTab('threat')}
                className={`rounded-full px-3 py-1 font-medium transition-colors ${
                  manualTab === 'threat'
                    ? 'bg-zinc-100 font-semibold text-zinc-950 shadow-sm'
                    : 'text-zinc-400 hover:bg-[#1e1e26] hover:text-zinc-200'
                }`}
              >
                Threat Pattern Hunting
              </button>
            </div>
          </div>

          {manualTab === 'osv' ? (
            <div className="space-y-4" data-testid="osv-cve-lookup-panel">
              <form onSubmit={(e) => void handleLookupAdvisory(e)} className="space-y-4">
                <label className="block space-y-1.5">
                  <span className="text-[0.75rem] font-medium text-zinc-400">
                    1-Click CVE / GHSA ID Lookup
                  </span>
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                    <input
                      type="text"
                      aria-label="CVE or GHSA advisory ID"
                      value={lookupAdvisoryId}
                      onChange={(e) => setLookupAdvisoryId(e.target.value)}
                      placeholder="GHSA-jf85-cpcp-j695 or CVE-2024-29041"
                      className="af-capsule-input w-full pl-9 font-mono"
                    />
                  </div>
                </label>

                <div className="space-y-1.5">
                  <span className="text-[0.72rem] text-zinc-400">Quick sample IDs:</span>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_ADVISORY_SAMPLES.map((sample) => (
                      <button
                        key={sample.id}
                        type="button"
                        onClick={() => {
                          setLookupAdvisoryId(sample.id);
                          setError(null);
                        }}
                        className="rounded-full border border-[var(--border-input)] bg-[#16161c] px-2.5 py-1 font-mono text-[0.6875rem] text-zinc-300 transition-colors hover:border-zinc-500 hover:text-zinc-100"
                      >
                        {sample.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5" data-testid="target-selector-pills">
                  <div className="flex items-center justify-between text-[0.75rem]">
                    <span className="font-medium text-zinc-400">Target Scope</span>
                    <span className="font-mono text-[0.6875rem] text-zinc-400">
                      {selectedTargetIds.length === 0
                        ? 'All registered targets'
                        : `${selectedTargetIds.length} target(s) selected`}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Target selector">
                    <button
                      type="button"
                      aria-pressed={selectedTargetIds.length === 0}
                      onClick={() => setSelectedTargetIds([])}
                      className={`rounded-full border px-3 py-1 text-[0.72rem] font-medium transition-colors ${
                        selectedTargetIds.length === 0
                          ? 'border-zinc-100 bg-zinc-100 font-semibold text-zinc-950'
                          : 'border-[var(--border-input)] bg-[#16161c] text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                      }`}
                    >
                      All targets
                    </button>
                    {targets.map((target) => {
                      const active = selectedTargetIds.includes(target.targetId);
                      return (
                        <button
                          key={target.targetId}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleTargetSelection(target.targetId)}
                          className={`rounded-full border px-3 py-1 font-mono text-[0.72rem] transition-colors ${
                            active
                              ? 'border-emerald-400/50 bg-emerald-400/15 font-medium text-emerald-200'
                              : 'border-[var(--border-input)] bg-[#16161c] text-zinc-300 hover:border-zinc-600 hover:text-zinc-100'
                          }`}
                        >
                          {target.targetId}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {error && <InlineAlert tone="danger">{error}</InlineAlert>}

                <div className="flex justify-end">
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={!isOrgAdmin || submitting || !lookupAdvisoryId.trim()}
                    title={isOrgAdmin ? undefined : 'org_admin required'}
                  >
                    {submitting ? 'Looking up OSV…' : 'Lookup & Assess'}
                  </Button>
                </div>
              </form>

              <div className="border-t border-dashed border-[var(--border-subtle-strong)] pt-3">
                <button
                  type="button"
                  aria-expanded={showRawOsvDisclosure}
                  onClick={() => setShowRawOsvDisclosure((prev) => !prev)}
                  className="flex w-full items-center justify-between gap-2 text-left text-xs font-medium text-zinc-400 transition-colors hover:text-zinc-200"
                >
                  <span>Advanced: Paste Raw OSV JSON</span>
                  {showRawOsvDisclosure ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>

                {showRawOsvDisclosure && (
                  <form
                    onSubmit={(e) => void handleSubmitRawOsv(e)}
                    data-testid="raw-osv-disclosure-form"
                    className="mt-3 space-y-3"
                  >
                    <label className="block space-y-1.5">
                      <span className="text-[0.75rem] font-medium text-zinc-400">
                        OSV Advisory JSON
                      </span>
                      <textarea
                        rows={10}
                        value={rawJson}
                        onChange={(e) => setRawJson(e.target.value)}
                        placeholder='{"id":"GHSA-...","affected":[...]}'
                        className={TEXTAREA_CLASS}
                      />
                    </label>

                    <div className="flex justify-end">
                      <Button
                        type="submit"
                        variant="secondary"
                        disabled={submitting || !rawJson.trim()}
                      >
                        {submitting ? 'Assessing Exposure…' : 'Import & Assess'}
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            </div>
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
                        className="af-subcard p-3 text-left transition hover:border-zinc-600 disabled:opacity-60"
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
                      className="af-capsule-input w-full font-mono"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[0.75rem] font-medium text-zinc-400">Severity</span>
                    <select
                      value={bulletinSeverity}
                      onChange={(e) =>
                        setBulletinSeverity(
                          e.target.value as 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW',
                        )
                      }
                      className="af-capsule-select w-full font-mono"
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
                      className="af-capsule-input w-full font-mono"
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
                    className="af-capsule-input w-full"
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
                    className="w-full rounded-2xl border border-[var(--border-input)] bg-[var(--bg-input)] p-3.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300/45 focus-visible:border-zinc-400"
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
            <section className="af-island space-y-3 p-5" data-testid="advisory-lookup-result">
              <div className="flex items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
                <h2 className="truncate text-xs font-semibold text-zinc-100">
                  {result.advisory.advisoryId} · {result.advisory.packageName}
                </h2>
                <span className="rounded-full border border-rose-400/25 bg-rose-400/10 px-2.5 py-0.5 font-mono text-[0.72rem] font-medium text-rose-300">
                  {result.advisory.severity}
                </span>
              </div>

              <div className="divide-y divide-dashed divide-[var(--border-subtle-strong)]">
                {result.results.map((item) => (
                  <div
                    key={item.targetId}
                    className="flex items-center justify-between gap-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        {item.outcome === 'not_affected' ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                        ) : (
                          <FileWarning className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                        )}
                        <span className="font-mono font-medium text-zinc-100">{item.targetId}</span>
                        <StatusPill status={item.outcome} subtle />
                      </div>
                      {'reason' in item && (
                        <div className="pl-5 text-[0.75rem] text-zinc-400">{item.reason}</div>
                      )}
                      {(item.outcome === 'campaign_started' || item.outcome === 'campaign_running') && (
                        <div className="pl-5 text-[0.75rem] text-zinc-500">
                          Advisory chain running (reachable? triggerable? exploitable?). The result lands in the VEX panel; an incident opens only if the Arbiter confirms an exploit.
                        </div>
                      )}
                    </div>

                    {item.outcome === 'already_open' && (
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

          <AdvisoryExplorerPanel
            advisories={advisories}
            targets={targets}
            onOpenIncident={openIncident}
          />

          <VexStatementsPanel onOpenIncident={openIncident} />
        </div>
      </div>
      </div>
    </div>
  );
}
