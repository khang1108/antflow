import type {
  TelemetryDashboardResponse,
  TelemetryWindow,
} from '@/shared/api/telemetryApi';
import { GatewayRuntimeTab } from '../GatewayRuntimeTab';
import { GatewayTrafficChart } from '../GatewayTrafficChart';
import { LiveTelemetryFeed } from '../LiveTelemetryFeed';
import { PipelineFunnelPanel } from '../PipelineFunnelPanel';
import { PriorityActionQueue } from '../PriorityActionQueue';
import { RecentOperationsTable } from '../RecentOperationsTable';
import { WorkforceCostPanel } from '../WorkforceCostPanel';
import type { OverviewTab } from './OverviewControls';

export function OverviewPanels({
  activeTab,
  dashboard,
  windowDuration,
  selectedTargetId,
  setWindowDuration,
  setRoute,
  handleOpenIncident,
}: {
  activeTab: OverviewTab;
  dashboard: TelemetryDashboardResponse | null;
  windowDuration: TelemetryWindow;
  selectedTargetId: string;
  setWindowDuration: (window: TelemetryWindow) => void;
  setRoute: (route: import('@/store/useAppStore').AppRoute) => void;
  handleOpenIncident: (id: string) => void;
}) {
  return (
    <div
      id={`telemetry-panel-${activeTab}`}
      role="tabpanel"
      aria-labelledby={`telemetry-tab-${activeTab}`}
    >
      {activeTab === 'dashboard' && (
        <div className="space-y-4">
          {/* Row 3: Spline Area Chart Island + Priority Action Queue Island */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.68fr)_minmax(0,1fr)]">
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
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.68fr)_minmax(0,1fr)]">
            <RecentOperationsTable
              operations={dashboard?.recentOperations ?? []}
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
            teamTelemetry={dashboard?.teamTelemetry ?? []}
            m7m8={dashboard?.kpis.m7m8Operations ?? null}
            m4m5={dashboard?.kpis.m4m5Trust ?? null}
            onOpenIncident={handleOpenIncident}
          />
          <LiveTelemetryFeed
            items={dashboard?.liveFeed ?? []}
            onOpenIncident={handleOpenIncident}
          />
        </div>
      )}
    </div>
  );
}
