import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, RefreshCw } from 'lucide-react';
import {
  telemetryApi,
  type TelemetryDashboardResponse,
  type TelemetryWindow,
} from '@/shared/api/telemetryApi';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import {
  formatAuditSummary,
  summarizeAuditVerifications,
} from '@/features/watchdog/auditSummary';
import { HeroWelcomeBanner } from './HeroWelcomeBanner';
import { HeroKpiStrip } from './HeroKpiStrip';
import { GatewayTrafficChart } from './GatewayTrafficChart';
import { PriorityActionQueue } from './PriorityActionQueue';
import { RecentOperationsTable } from './RecentOperationsTable';
import { SecurityCalendarCard } from './SecurityCalendarCard';
import { GatewayRuntimeTab } from './GatewayRuntimeTab';
import { PipelineFunnelPanel } from './PipelineFunnelPanel';
import { WorkforceCostPanel } from './WorkforceCostPanel';
import { LiveTelemetryFeed } from './LiveTelemetryFeed';
import { TrustBenchPanel } from './TrustBenchPanel';

type OverviewTab = 'dashboard' | 'gateway' | 'workforce';

const TABS: ReadonlyArray<{ id: OverviewTab; label: string }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'gateway', label: 'Gateway & Canary' },
  { id: 'workforce', label: 'Workforce & Trust' },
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
  const [activeTab, setActiveTab] = useState<OverviewTab>('dashboard');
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

  return (
    <div className="space-y-4">
      {/* Row 1: Luminous Bento Hero Welcome Banner */}
      <HeroWelcomeBanner
        displayName={authSession?.principal.displayName}
        subsystems={dashboard?.subsystems ?? null}
        loading={loading}
      />

      {/* Compact Filter & View Switcher Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.07] bg-[#12131d]/90 px-3.5 py-2.5">
        <div
          role="tablist"
          aria-label="Telemetry command sections"
          className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-[#0b0d14] p-1 ring-1 ring-white/[0.06]"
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
                className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-all ${
                  selected
                    ? 'bg-indigo-500/20 text-white shadow-[inset_0_0_0_1px_rgba(129,140,248,0.35)]'
                    : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <label htmlFor="telemetry-target-select" className="text-[0.72rem] text-slate-400">
              Target
            </label>
            <select
              id="telemetry-target-select"
              aria-label="Filter telemetry by target"
              value={selectedTargetId}
              onChange={(e) => setSelectedTargetId(e.target.value)}
              className="h-8 max-w-[200px] rounded-lg border border-white/10 bg-[#1a1c29] px-2.5 text-xs text-slate-200 outline-none focus:border-indigo-400"
            >
              <option value="">All targets</option>
              {(dashboard?.targets ?? []).map((t) => (
                <option key={t.id} value={t.targetId}>
                  {t.displayName} ({t.targetId})
                </option>
              ))}
            </select>
          </div>

          <div className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#1a1c29]/70 px-2.5 text-[0.72rem] text-slate-300">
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

      {/* Row 2: 4 Bento Sparkline KPI Cards */}
      <HeroKpiStrip
        kpis={dashboard?.kpis ?? null}
        buckets={dashboard?.trafficSeries.buckets ?? []}
      />

      {/* View Switcher Panels */}
      <div
        id={`telemetry-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`telemetry-tab-${activeTab}`}
      >
        {activeTab === 'dashboard' && (
          <div className="space-y-4">
            {/* Row 3: Spline Area Chart + Priority Action Queue */}
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.85fr_1fr]">
              <GatewayTrafficChart
                buckets={dashboard?.trafficSeries.buckets ?? []}
                markers={dashboard?.trafficSeries.markers ?? []}
                window={windowDuration}
                onWindowChange={setWindowDuration}
                onNavigate={setRoute}
                onOpenIncident={handleOpenIncident}
              />
              <PriorityActionQueue
                dashboard={dashboard}
                pendingApprovals={pendingApprovals}
                pendingFindingApprovals={pendingFindingApprovals}
                onNavigate={setRoute}
                onOpenIncident={handleOpenIncident}
              />
            </div>

            {/* Row 4: Recent Security Operations + Security Calendar */}
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.85fr_1fr]">
              <RecentOperationsTable
                operations={dashboard?.recentOperations ?? []}
                workers={workers}
                workforceTelemetry={dashboard?.workforceTelemetry ?? []}
                onNavigate={setRoute}
                onOpenIncident={handleOpenIncident}
              />
              <SecurityCalendarCard
                calendarDays={dashboard?.calendarDays ?? []}
                onNavigate={setRoute}
              />
            </div>
          </div>
        )}

        {activeTab === 'gateway' && (
          <div className="space-y-4">
            <GatewayRuntimeTab
              dashboard={dashboard}
              windowDuration={windowDuration}
              selectedTargetId={selectedTargetId}
              onWindowChange={setWindowDuration}
              onNavigate={setRoute}
              onOpenIncident={handleOpenIncident}
            />
            <PipelineFunnelPanel
              funnel={dashboard?.pipelineFunnel ?? null}
              onNavigate={setRoute}
            />
          </div>
        )}

        {activeTab === 'workforce' && (
          <div className="space-y-4">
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
