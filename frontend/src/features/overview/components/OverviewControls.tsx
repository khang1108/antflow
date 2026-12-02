import type {
  TelemetryDashboardResponse,
} from '@/shared/api/telemetryApi';
import { Button } from '@/shared/ui/Button';
import { Select } from '@/shared/ui/Select';
import { RefreshCw } from 'lucide-react';

export type OverviewTab = 'dashboard' | 'gateway' | 'workforce';

const TABS: ReadonlyArray<{ id: OverviewTab; label: string }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'gateway', label: 'Gateway & Canary' },
  { id: 'workforce', label: 'Agent Teams & Trust' },
];

export function OverviewControls({
  activeTab,
  setActiveTab,
  selectedTargetId,
  setSelectedTargetId,
  dashboard,
  pollingPaused,
  setPollingPaused,
  lastUpdatedAt,
  handleManualRefresh,
  refreshing,
  setRoute,
}: {
  activeTab: OverviewTab;
  setActiveTab: (tab: OverviewTab) => void;
  selectedTargetId: string;
  setSelectedTargetId: (id: string) => void;
  dashboard: TelemetryDashboardResponse | null;
  pollingPaused: boolean;
  setPollingPaused: React.Dispatch<React.SetStateAction<boolean>>;
  lastUpdatedAt: string | null;
  handleManualRefresh: () => void;
  refreshing: boolean;
  setRoute: (route: import('@/store/useAppStore').AppRoute) => void;
}) {
  return (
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
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${selected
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
          <Select
            ariaLabel="Filter telemetry by target"
            value={selectedTargetId}
            onChange={setSelectedTargetId}
            className="max-w-[210px]"
            options={[
              { value: '', label: 'All targets' },
              ...(dashboard?.targets ?? []).map((t) => ({
                value: t.targetId,
                label: `${t.displayName} (${t.targetId})`,
              })),
            ]}
          />
        </div>

        <button
          type="button"
          onClick={() => setPollingPaused((prev) => !prev)}
          aria-pressed={pollingPaused}
          aria-label={pollingPaused ? 'Resume live telemetry polling' : 'Pause live telemetry polling'}
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${pollingPaused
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
  );
}
