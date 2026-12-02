import {
  telemetryApi,
  type TelemetryDashboardResponse,
  type TelemetryWindow,
} from '@/shared/api/telemetryApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { useAppStore } from '@/store/useAppStore';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { useCallback, useEffect, useRef, useState } from 'react';
import { OverviewControls, type OverviewTab } from './components/OverviewControls';
import { OverviewPanels } from './components/OverviewPanels';
import { HeroKpiStrip } from './HeroKpiStrip';

const POLL_INTERVAL_MS = 5000;

export function OverviewPage() {
  const authSession = useAppStore((s) => s.authSession);
  const setRoute = useAppStore((s) => s.setRoute);
  const selectIncident = useIncidentsStore((s) => s.selectIncident);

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
      {/* Floating Capsule Control & View Switcher Strip */}
      <OverviewControls
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        selectedTargetId={selectedTargetId}
        setSelectedTargetId={setSelectedTargetId}
        dashboard={dashboard}
        pollingPaused={pollingPaused}
        setPollingPaused={setPollingPaused}
        lastUpdatedAt={lastUpdatedAt}
        handleManualRefresh={handleManualRefresh}
        refreshing={refreshing}
        setRoute={setRoute}
      />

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
      <OverviewPanels
        activeTab={activeTab}
        dashboard={dashboard}
        windowDuration={windowDuration}
        selectedTargetId={selectedTargetId}
        setWindowDuration={setWindowDuration}
        setRoute={setRoute}
        handleOpenIncident={handleOpenIncident}
      />

    </div>
  );
}
