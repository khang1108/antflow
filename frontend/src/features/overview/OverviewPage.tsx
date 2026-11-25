import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, RefreshCw } from 'lucide-react';
import {
  telemetryApi,
  type TelemetryDashboardResponse,
  type TelemetryWindow,
} from '@/shared/api/telemetryApi';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { PageHeader } from '@/shared/ui/PageHeader';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import {
  formatAuditSummary,
  summarizeAuditVerifications,
} from '@/features/watchdog/auditSummary';
import { SubsystemHealthStrip } from './SubsystemHealthStrip';
import { HeroKpiStrip } from './HeroKpiStrip';
import { CommandOverviewTab } from './CommandOverviewTab';
import { GatewayRuntimeTab } from './GatewayRuntimeTab';
import { WorkforceCostPanel } from './WorkforceCostPanel';
import { LiveTelemetryFeed } from './LiveTelemetryFeed';
import { TrustBenchPanel } from './TrustBenchPanel';

type OverviewTab = 'command' | 'gateway' | 'workforce';

const WINDOWS: readonly TelemetryWindow[] = ['15m', '1h', '24h', '7d', '30d'];

const TABS: ReadonlyArray<{ id: OverviewTab; label: string }> = [
  { id: 'command', label: 'Command Overview' },
  { id: 'gateway', label: 'Gateway & Runtime' },
  { id: 'workforce', label: 'Workforce, Trust & Cost' },
];

const POLL_INTERVAL_MS = 5000;

export function OverviewPage() {
  const workers = useWorkforceStore((s) => s.workers);
  const approvals = useWorkforceStore((s) => s.approvals);
  const findingApprovals = useWorkforceStore((s) => s.security.findingApprovals);
  const authSession = useWorkforceStore((s) => s.authSession);
  const setRoute = useWorkforceStore((s) => s.setRoute);
  const selectWorker = useWorkforceStore((s) => s.selectWorker);
  const security = useWorkforceStore((s) => s.security);
  const selectIncident = useIncidentsStore((s) => s.selectIncident);

  const isAdmin = (authSession?.principal.roles ?? []).includes('org_admin');

  const [windowDuration, setWindowDuration] = useState<TelemetryWindow>('24h');
  const [selectedTargetId, setSelectedTargetId] = useState('');
  const [activeTab, setActiveTab] = useState<OverviewTab>('command');
  const [dashboard, setDashboard] = useState<TelemetryDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestSeqRef = useRef(0);

  const fetchDashboard = useCallback(
    async (signal?: AbortSignal) => {
      const reqId = ++requestSeqRef.current;
      try {
        const res = await telemetryApi.getDashboard(
          {
            window: windowDuration,
            targetId: selectedTargetId || undefined,
          },
          { signal },
        );
        if (reqId !== requestSeqRef.current) return;
        setDashboard(res);
        setError(null);
      } catch (err) {
        if (signal?.aborted || reqId !== requestSeqRef.current) return;
        setError(
          err instanceof Error ? err.message : 'Unable to load telemetry dashboard',
        );
      } finally {
        if (reqId === requestSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [selectedTargetId, windowDuration],
  );

  const handleManualRefresh = () => {
    setRefreshing(true);
    void fetchDashboard();
  };

  useEffect(() => {
    if (!authSession) return;
    const controller = new AbortController();
    void (async () => {
      await fetchDashboard(controller.signal);
    })();
    const timer = window.setInterval(() => {
      void fetchDashboard(controller.signal);
    }, POLL_INTERVAL_MS);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [authSession, fetchDashboard]);

  const handleOpenIncident = (incidentId: string) => {
    selectIncident(incidentId);
    setRoute('incident-command');
  };

  const auditCounts = summarizeAuditVerifications(security.verifications);
  const showAuditResult =
    security.sessionStatus === 'completed' || security.verifications.length > 0;
  const auditAlertTone =
    security.sessionStatus === 'failed'
      ? 'danger'
      : auditCounts.confirmed > 0
        ? 'warning'
        : showAuditResult
          ? 'success'
          : 'info';

  const pendingApprovals = approvals.filter((a) => a.state === 'pending');
  const pendingFindingApprovals = findingApprovals.filter((a) => a.status === 'pending');

  const alerts = dashboard?.alerts;
  const hasPriorityActions = Boolean(
    alerts &&
      (alerts.pendingApprovalsCount > 0 ||
        alerts.pendingContainmentCount > 0 ||
        alerts.expiringContainmentCount > 0 ||
        alerts.escalatedIncidentsCount > 0 ||
        alerts.activeRolloutsCount > 0),
  );

  const priorityParts: string[] = [];
  if (alerts) {
    if (alerts.escalatedIncidentsCount > 0) {
      priorityParts.push(`${alerts.escalatedIncidentsCount} escalated incident(s)`);
    }
    if (alerts.pendingApprovalsCount > 0) {
      priorityParts.push(`${alerts.pendingApprovalsCount} pending PR approval(s)`);
    }
    if (alerts.pendingContainmentCount > 0) {
      priorityParts.push(`${alerts.pendingContainmentCount} pending containment rule(s)`);
    }
    if (alerts.expiringContainmentCount > 0) {
      priorityParts.push(`${alerts.expiringContainmentCount} expiring shield(s)`);
    }
    if (alerts.activeRolloutsCount > 0) {
      priorityParts.push(`${alerts.activeRolloutsCount} active canary rollout(s)`);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="SOC Command & Telemetry"
        subtitle="Live security posture across Shield Gateway, OSV Watchdog, Trust Gate, and AI workforce spend."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {/* Live 5s auto-refresh indicator + manual refresh */}
            <div className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-[#111114] px-2.5 py-1 text-[0.75rem] text-zinc-400">
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${
                  error ? 'bg-rose-400' : 'animate-pulse bg-emerald-400'
                }`}
              />
              <span className="tabular-nums">Live · 5s</span>
            </div>

            <Button
              variant="secondary"
              size="sm"
              onClick={handleManualRefresh}
              disabled={refreshing}
              aria-label="Refresh telemetry"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </Button>

            <Button variant="secondary" size="sm" onClick={() => setRoute('incidents')}>
              Incidents
            </Button>
            <Button variant="primary" size="sm" onClick={() => setRoute('watchdog')}>
              Signal Sources
            </Button>
          </div>
        }
      />

      {/* Global Filter Controls: Time Window Segmented Selector + Target Dropdown */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Telemetry time window"
          className="inline-flex flex-wrap items-center rounded-md border border-zinc-800 bg-[#111114] p-0.5"
        >
          {WINDOWS.map((win) => {
            const active = windowDuration === win;
            return (
              <button
                key={win}
                type="button"
                aria-pressed={active}
                onClick={() => setWindowDuration(win)}
                className={`rounded px-2.5 py-1 font-mono text-xs transition-colors ${
                  active
                    ? 'bg-[#1f1f24] font-semibold text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {win}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="telemetry-target-select" className="text-xs text-zinc-500">
            Target
          </label>
          <select
            id="telemetry-target-select"
            aria-label="Filter telemetry by target"
            value={selectedTargetId}
            onChange={(e) => setSelectedTargetId(e.target.value)}
            className="h-8 max-w-[220px] rounded-md border border-zinc-800 bg-[#111114] px-2.5 text-xs text-zinc-200 outline-none focus:border-zinc-600"
          >
            <option value="">All targets</option>
            {(dashboard?.targets ?? []).map((t) => (
              <option key={t.id} value={t.targetId}>
                {t.displayName} ({t.targetId})
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <InlineAlert
          tone="danger"
          title="Telemetry feed unavailable"
          actions={
            <Button variant="ghost" size="xs" onClick={handleManualRefresh}>
              Retry
            </Button>
          }
        >
          {error}
        </InlineAlert>
      )}

      {/* Subsystem Health Strip */}
      <SubsystemHealthStrip subsystems={dashboard?.subsystems ?? null} loading={loading} />

      {/* Priority Action Banner */}
      {hasPriorityActions && (
        <InlineAlert
          tone={alerts && alerts.escalatedIncidentsCount > 0 ? 'danger' : 'warning'}
          title="Priority SOC actions"
          actions={
            <div className="flex items-center gap-1.5">
              <Button variant="ghost" size="xs" onClick={() => setRoute('approvals')}>
                Approvals <ArrowRight className="h-3 w-3" />
              </Button>
              <Button variant="ghost" size="xs" onClick={() => setRoute('incidents')}>
                Incidents <ArrowRight className="h-3 w-3" />
              </Button>
            </div>
          }
        >
          {priorityParts.join(' · ')}
        </InlineAlert>
      )}

      {/* Preserved Active Code Audit Alert */}
      {(security.activeSessionId || security.sessionStatus) && (
        <InlineAlert
          tone={auditAlertTone}
          title={
            security.activeSessionId
              ? `Code Audit · ${security.activeSessionId}`
              : 'Code Audit'
          }
          actions={
            <Button variant="ghost" size="xs" onClick={() => setRoute('watchdog')}>
              Inspect audit <ArrowRight className="h-3 w-3" />
            </Button>
          }
        >
          <span>
            {security.sessionStatus === 'queued'
              ? `Queued · Sandbox slot #${security.queuePosition ?? 1}`
              : security.sessionStatus === 'failed'
                ? 'Audit failed'
                : showAuditResult
                  ? formatAuditSummary(auditCounts)
                  : `Status: ${security.sessionStatus ?? 'running'}`}
          </span>
        </InlineAlert>
      )}

      {/* Hero KPI Strip */}
      <HeroKpiStrip kpis={dashboard?.kpis ?? null} />

      {/* 3-Tab Navigation */}
      <div className="border-b border-zinc-800">
        <div
          role="tablist"
          aria-label="Telemetry command sections"
          className="flex flex-wrap gap-1 sm:gap-2"
        >
          {TABS.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                id={`telemetry-tab-${tab.id}`}
                role="tab"
                type="button"
                aria-selected={selected}
                aria-controls={`telemetry-panel-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`border-b-2 px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                  selected
                    ? 'border-zinc-100 text-zinc-100'
                    : 'border-transparent text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Panels */}
      <div
        id={`telemetry-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`telemetry-tab-${activeTab}`}
      >
        {activeTab === 'command' && (
          <CommandOverviewTab
            dashboard={dashboard}
            workers={workers}
            pendingApprovals={pendingApprovals}
            pendingFindingApprovals={pendingFindingApprovals}
            onNavigate={setRoute}
            onOpenIncident={handleOpenIncident}
            onSelectWorker={selectWorker}
          />
        )}

        {activeTab === 'gateway' && (
          <GatewayRuntimeTab
            dashboard={dashboard}
            windowDuration={windowDuration}
            selectedTargetId={selectedTargetId}
            onNavigate={setRoute}
            onOpenIncident={handleOpenIncident}
          />
        )}

        {activeTab === 'workforce' && (
          <div className="space-y-5">
            <WorkforceCostPanel
              workforceTelemetry={dashboard?.workforceTelemetry ?? []}
              workers={workers}
              m7m8={dashboard?.kpis.m7m8Operations ?? null}
              m4m5={dashboard?.kpis.m4m5Trust ?? null}
              onOpenIncident={handleOpenIncident}
              onSelectWorker={selectWorker}
            />
            <TrustBenchPanel authenticated={Boolean(authSession)} isAdmin={isAdmin} />
            <LiveTelemetryFeed
              items={dashboard?.liveFeed ?? []}
              onOpenIncident={handleOpenIncident}
            />
          </div>
        )}
      </div>
    </div>
  );
}
