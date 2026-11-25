import { Activity, Box, Radar, Shield } from 'lucide-react';
import type { TelemetryDashboardResponse } from '@/shared/api/telemetryApi';
import { formatDurationMs } from './telemetryFormatters';

interface SubsystemHealthStripProps {
  subsystems: TelemetryDashboardResponse['subsystems'] | null;
  loading: boolean;
}

export function SubsystemHealthStrip({ subsystems, loading }: SubsystemHealthStripProps) {
  const gateway = subsystems?.gateway;
  const watchdog = subsystems?.watchdog;
  const anomaly = subsystems?.anomalyDetector;
  const sandbox = subsystems?.sandbox;

  const gatewayUp = Boolean(gateway && gateway.servingTargetsCount > 0);
  const watchdogUp = Boolean(watchdog?.enabled);
  const anomalyUp = Boolean(anomaly?.enabled);
  const sandboxActive = Boolean(sandbox && sandbox.runsInWindow > 0);

  return (
    <section
      aria-label="Subsystem health"
      className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4"
    >
      {/* Shield Gateway */}
      <div className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-[#111114] px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${
              gatewayUp ? 'bg-emerald-400' : 'bg-zinc-500'
            }`}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
              <Shield className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              <span className="truncate">Shield Gateway</span>
            </div>
            <div className="truncate text-[0.75rem] text-zinc-500 tabular-nums">
              {gateway
                ? `${gateway.servingTargetsCount} serving · ${gateway.activeBlockRulesCount} rules${
                    gateway.canaryActiveCount > 0 ? ` · ${gateway.canaryActiveCount} canary` : ''
                  }`
                : loading
                  ? 'Checking gateway…'
                  : 'Unavailable'}
            </div>
          </div>
        </div>
        <span className="shrink-0 font-mono text-xs font-medium text-zinc-200 tabular-nums">
          {gateway ? `${gateway.currentRps.toFixed(1)} rps` : '—'}
        </span>
      </div>

      {/* OSV Watchdog */}
      <div className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-[#111114] px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${
              watchdogUp ? 'bg-emerald-400' : 'bg-zinc-500'
            }`}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
              <Radar className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              <span className="truncate">OSV Watchdog</span>
            </div>
            <div className="truncate text-[0.75rem] text-zinc-500 tabular-nums">
              {watchdog
                ? watchdog.enabled
                  ? `${watchdog.trackedAdvisoriesCount} tracked advisories`
                  : 'Feed polling paused'
                : loading
                  ? 'Checking watchdog…'
                  : 'Unavailable'}
            </div>
          </div>
        </div>
        <span
          className={`shrink-0 text-[0.75rem] font-medium ${
            watchdogUp ? 'text-emerald-400' : 'text-zinc-500'
          }`}
        >
          {watchdog ? (watchdog.enabled ? 'Online' : 'Off') : '—'}
        </span>
      </div>

      {/* Anomaly Detector */}
      <div className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-[#111114] px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${
              anomaly && anomaly.openClustersCount > 0
                ? 'bg-amber-400'
                : anomalyUp
                  ? 'bg-emerald-400'
                  : 'bg-zinc-500'
            }`}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
              <Activity className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              <span className="truncate">Anomaly Detector</span>
            </div>
            <div className="truncate text-[0.75rem] text-zinc-500 tabular-nums">
              {anomaly
                ? `${anomaly.openClustersCount} open cluster${anomaly.openClustersCount === 1 ? '' : 's'}`
                : loading
                  ? 'Checking detector…'
                  : 'Unavailable'}
            </div>
          </div>
        </div>
        <span
          className={`shrink-0 text-[0.75rem] font-medium tabular-nums ${
            anomaly && anomaly.openClustersCount > 0
              ? 'text-amber-400'
              : anomalyUp
                ? 'text-emerald-400'
                : 'text-zinc-500'
          }`}
        >
          {anomaly ? (anomaly.enabled ? 'Active' : 'Off') : '—'}
        </span>
      </div>

      {/* Docker Sandbox */}
      <div className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-[#111114] px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${
              sandboxActive ? 'bg-emerald-400' : 'bg-zinc-500'
            }`}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
              <Box className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              <span className="truncate">Docker Sandbox</span>
            </div>
            <div className="truncate text-[0.75rem] text-zinc-500 tabular-nums">
              {sandbox
                ? `${sandbox.runsInWindow} run${sandbox.runsInWindow === 1 ? '' : 's'} · ${formatDurationMs(
                    sandbox.totalDurationMsInWindow,
                  )}`
                : loading
                  ? 'Checking sandbox…'
                  : 'Unavailable'}
            </div>
          </div>
        </div>
        <span className="shrink-0 font-mono text-[0.75rem] text-zinc-400 tabular-nums">
          {sandbox ? `max ${sandbox.maxConcurrent}` : '—'}
        </span>
      </div>
    </section>
  );
}
