import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  telemetryApi,
  type TelemetryDashboardResponse,
  type TelemetryWindow,
} from '@/shared/api/telemetryApi';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { HeroKpiStrip } from './HeroKpiStrip';
import { GatewayTrafficChart } from './GatewayTrafficChart';
import { PriorityActionQueue } from './PriorityActionQueue';
import { RecentOperationsTable } from './RecentOperationsTable';
import { GatewayRuntimeTab } from './GatewayRuntimeTab';
import { PipelineFunnelPanel } from './PipelineFunnelPanel';
import { WorkforceCostPanel } from './WorkforceCostPanel';
import { LiveTelemetryFeed } from './LiveTelemetryFeed';
import { ReviewOverviewPanel } from '@/features/security-review/components/ReviewOverviewPanel';

type OverviewTab = 'dashboard' | 'gateway' | 'workforce';

const TABS: ReadonlyArray<{ id: OverviewTab; label: string }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'gateway', label: 'Gateway & Canary' },
  { id: 'workforce', label: 'Workforce & Trust' },
];

const POLL_INTERVAL_MS = 5000;

export function OverviewPage() {
  const workers = useWorkforceStore((s) => s.workers);
  const authSession = useWorkforceStore((s) => s.authSession);
  const setRoute = useWorkforceStore((s) => s.setRoute);
  const selectWorker = useWorkforceStore((s) => s.selectWorker);
  const selectIncident = useIncidentsStore((s) => s.selectIncident);

  const isAdmin = (authSession?.principal.roles ?? []).includes('org_admin');

  const [windowDuration, setWindowDuration] = useState<TelemetryWindow>('24h');
  const [selectedTargetId, setSelectedTargetId] = useState('');
  const [activeTab, setActiveTab] = useState<OverviewTab>('dashboard');
  const [dashboard, setDashboard] = useState<TelemetryDashboardResponse | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [pollingPaused, setPollingPaused] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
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
        setLastUpdatedAt(new Date().toLocaleTimeString([], { hour12: false }));
        setError(null);
      } catch (err) {
        if (signal?.aborted || reqId !== requestSeqRef.current) return;
        setError(
          err instanceof Error ? err.message : 'Unable to load telemetry dashboard',
        );
      } finally {
        if (reqId === requestSeqRef.current) {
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
    const timer = pollingPaused
      ? null
      : window.setInterval(() => {
          void fetchDashboard(controller.signal);
        }, POLL_INTERVAL_MS);
    return () => {
      controller.abort();
      if (timer !== null) window.clearInterval(timer);
    };
  }, [authSession, fetchDashboard, pollingPaused]);

  const handleOpenIncident = (incidentId: string) => {
    selectIncident(incidentId);
    setRoute('incident-command');
  };

  return (
    <div className="space-y-4">
      <ReviewOverviewPanel />

      {/* Floating Capsule Control & View Switcher Strip */}
      <div className="af-island flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        <div
          role="tablist"
          aria-label="Telemetry command sections"
          className="af-pill-tabs"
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
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  selected
                    ? 'bg-zinc-100 font-semibold text-zinc-950 shadow-sm'
                    : 'text-zinc-400 hover:bg-[#1e1e26] hover:text-zinc-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2">
            <label htmlFor="telemetry-target-select" className="text-[0.72rem] text-zinc-400">
              Target
            </label>
            <select
              id="telemetry-target-select"
              aria-label="Filter telemetry by target"
              value={selectedTargetId}
              onChange={(e) => setSelectedTargetId(e.target.value)}
              className="af-capsule-select max-w-[210px]"
            >
              <option value="">All targets</option>
              {(dashboard?.targets ?? []).map((t) => (
                <option key={t.id} value={t.targetId}>
                  {t.displayName} ({t.targetId})
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setPollingPaused((prev) => !prev)}
            aria-pressed={pollingPaused}
            aria-label={pollingPaused ? 'Resume live telemetry polling' : 'Pause live telemetry polling'}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
              pollingPaused
                ? 'border-[var(--border-primary)] bg-[var(--bg-elevated)] text-zinc-400 hover:text-zinc-200'
                : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/15'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${pollingPaused ? 'bg-zinc-400' : 'bg-emerald-400'}`}
              aria-hidden="true"
            />
            {pollingPaused ? 'Paused' : 'Live'}
            {lastUpdatedAt ? ` · ${lastUpdatedAt}` : ''}
          </button>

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

      {/* Row 2: Unified Floating Metric Island */}
      <HeroKpiStrip
        kpis={dashboard?.kpis ?? null}
        buckets={dashboard?.trafficSeries.buckets ?? []}
        kpiSeries={dashboard?.kpiSeries ?? null}
      />

      {/* View Switcher Panels */}
      <div
        id={`telemetry-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`telemetry-tab-${activeTab}`}
      >
        {activeTab === 'dashboard' && (
          <div className="space-y-4">
            {/* Row 3: Spline Area Chart Island + Priority Action Queue Island */}
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.68fr_1fr]">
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
                onNavigate={setRoute}
                onOpenIncident={handleOpenIncident}
              />
            </div>

            {/* Row 4: Recent Security Operations Island + Security Intake & Triage Funnel Island */}
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.68fr_1fr]">
              <RecentOperationsTable
                operations={dashboard?.recentOperations ?? []}
                workers={workers}
                workforceTelemetry={dashboard?.workforceTelemetry ?? []}
                onNavigate={setRoute}
                onOpenIncident={handleOpenIncident}
              />
              <PipelineFunnelPanel
                funnel={dashboard?.pipelineFunnel ?? null}
                onNavigate={setRoute}
              />
            </div>
          </div>
        )}

        {activeTab === 'gateway' && (
          <GatewayRuntimeTab
            dashboard={dashboard}
            windowDuration={windowDuration}
            selectedTargetId={selectedTargetId}
            onWindowChange={setWindowDuration}
            onNavigate={setRoute}
            onOpenIncident={handleOpenIncident}
          />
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
