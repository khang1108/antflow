import { PollHistory } from '@/features/watchdog/lockfiles/PollHistory';
import { SignalStreams } from '@/features/watchdog/lockfiles/SignalStreams';
import { TargetLockfileCoverage } from '@/features/watchdog/lockfiles/TargetLockfileCoverage';
import type {
  RuntimeStatusDto,
  WatchdogConfigDto,
  WatchdogCoverageDto,
  WatchdogPollRunDto,
} from '@/shared/api/securityApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import {
  ChevronDown,
  ChevronRight,
  History,
  Package
} from 'lucide-react';
import { useState } from 'react';

export interface WatchdogCoverageStripProps {
  coverage: WatchdogCoverageDto | null;
  history: WatchdogPollRunDto[];
  runtimeStatus: RuntimeStatusDto | null;
  watchdogConfig: WatchdogConfigDto | null;
  scheduledTargetsCount?: number;
  isOrgAdmin: boolean;
  scanningTargetId?: string | null;
  loading?: boolean;
  error?: string | null;
  onScanTarget: (targetId: string) => void;
  initialHistoryOpen?: boolean;
}

export function WatchdogCoverageStrip({
  coverage,
  history,
  runtimeStatus,
  watchdogConfig,
  scheduledTargetsCount = 0,
  isOrgAdmin,
  scanningTargetId = null,
  loading = false,
  error = null,
  onScanTarget,
  initialHistoryOpen = false,
}: WatchdogCoverageStripProps) {
  const [historyOpen, setHistoryOpen] = useState(initialHistoryOpen);

  const watchdogStreamStatus = watchdogConfig?.paused
    ? 'paused'
    : watchdogConfig?.enabled || runtimeStatus?.watchdog.enabled
      ? 'active'
      : 'off';

  const auditStreamStatus = runtimeStatus?.auditScheduler.enabled ? 'active' : 'off';

  const shieldStreamStatus = runtimeStatus?.gateway.listening
    ? 'active'
    : runtimeStatus?.anomaly.enabled
      ? 'connected'
      : 'off';

  const intervalMinutes =
    watchdogConfig?.intervalMinutes ??
    Math.max(1, Math.round((runtimeStatus?.watchdog.intervalMs ?? 900_000) / 60_000));

  const unhealthyTargets = (coverage?.targets ?? []).filter(
    (target) =>
      !target.healthy ||
      target.lockfiles.length === 0 ||
      target.lockfiles.some((lf) => !lf.readable || Boolean(lf.error)),
  );

  return (
    <section
      data-testid="watchdog-coverage-strip"
      className="af-island space-y-4 p-5"
    >
      <SignalStreams
        watchdogConfig={watchdogConfig}
        intervalMinutes={intervalMinutes}
        watchdogStreamStatus={watchdogStreamStatus}
        scheduledTargetsCount={scheduledTargetsCount}
        runtimeStatus={runtimeStatus}
        auditStreamStatus={auditStreamStatus}
        shieldStreamStatus={shieldStreamStatus}
      />

      {error && <InlineAlert tone="warning">{error}</InlineAlert>}

      {loading && !coverage ? (
        <div className="af-subcard px-4 py-3 text-xs text-zinc-400">
          Loading lockfile coverage and recent poll telemetry…
        </div>
      ) : coverage ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-dashed border-[var(--border-subtle-strong)] pt-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2b2b34] bg-[#18181f] px-3 py-1 font-mono text-[0.72rem] text-zinc-200 tabular-nums">
                <Package className="h-3 w-3 text-zinc-400" />
                {coverage.totals.healthyTargetsCount}/{coverage.totals.targetsCount} targets healthy
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-3 py-1 font-mono text-[0.72rem] text-emerald-300 tabular-nums">
                {coverage.totals.prodPackagesCount} prod pkg(s)
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700/70 bg-zinc-800/70 px-3 py-1 font-mono text-[0.72rem] text-zinc-300 tabular-nums">
                {coverage.totals.devPackagesCount} dev-only pkg(s)
              </span>
              <span
                data-testid="queued-assessments-badge"
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[0.72rem] tabular-nums ${coverage.totals.queuedAssessmentsCount > 0
                  ? 'border-amber-400/30 bg-amber-400/10 text-amber-300'
                  : 'border-[#2b2b34] bg-[#18181f] text-zinc-400'
                  }`}
              >
                {coverage.totals.queuedAssessmentsCount} queued by impact
              </span>
            </div>

            <Button
              variant="secondary"
              size="xs"
              aria-expanded={historyOpen}
              onClick={() => setHistoryOpen((prev) => !prev)}
            >
              <History className="h-3 w-3" />
              Recent Poll History ({history.length})
              {historyOpen ? (
                <ChevronDown className="h-3 w-3" />
              ) : (
                <ChevronRight className="h-3 w-3" />
              )}
            </Button>
          </div>

          {unhealthyTargets.length > 0 && (
            <InlineAlert tone="warning" title="Lockfile coverage warning">
              <div className="space-y-1">
                {unhealthyTargets.map((target) => {
                  const badFiles = target.lockfiles.filter((lf) => !lf.readable || Boolean(lf.error));
                  const detail =
                    target.lockfiles.length === 0
                      ? 'no lockfiles found'
                      : badFiles
                        .map((lf) => `${lf.path} (${lf.error ?? 'unreadable'})`)
                        .join(', ') || 'lockfile health check failed';
                  return (
                    <div key={target.targetId} className="font-mono text-[0.72rem]">
                      <span className="font-semibold text-amber-200">{target.targetId}</span>:{' '}
                      {detail}
                    </div>
                  );
                })}
              </div>
            </InlineAlert>
          )}

          {coverage.targets.length > 0 && (
            <TargetLockfileCoverage
              coverage={coverage}
              scanningTargetId={scanningTargetId}
              isOrgAdmin={isOrgAdmin}
              onScanTarget={onScanTarget}
            />
          )}
        </>
      ) : null}

      {historyOpen && (
        <PollHistory
          history={history}
        />
      )}
    </section>
  );
}
