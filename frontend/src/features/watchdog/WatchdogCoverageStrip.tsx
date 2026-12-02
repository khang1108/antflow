import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  History,
  Package,
  Radar,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type {
  RuntimeStatusDto,
  WatchdogConfigDto,
  WatchdogCoverageDto,
  WatchdogPollRunDto,
} from '@/shared/api/securityApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { StatusPill } from '@/shared/ui/StatusPill';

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

function formatCompletedAt(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatTriggerLabel(trigger: WatchdogPollRunDto['trigger']): string {
  switch (trigger) {
    case 'scheduled':
      return 'Scheduled';
    case 'manual':
      return 'Manual';
    case 'onboard':
      return 'Onboard';
    case 'resync':
      return 'Resync';
    default:
      return trigger;
  }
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
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="af-subcard flex items-start justify-between gap-3 px-4 py-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
              <Radar className="h-3.5 w-3.5 shrink-0 text-sky-400" />
              <span className="truncate">Dual-Radar Watchdog</span>
            </div>
            <p className="font-mono text-[0.7rem] text-zinc-400">
              OSV {watchdogConfig?.osvEnabled ?? true ? 'On' : 'Off'} · Threat{' '}
              {watchdogConfig?.threatIntelEnabled ?? true ? 'On' : 'Off'} · {intervalMinutes}m
            </p>
          </div>
          <StatusPill status={watchdogStreamStatus} />
        </div>

        <div className="af-subcard flex items-start justify-between gap-3 px-4 py-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
              <Clock className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
              <span className="truncate">Scheduled Code Audits</span>
            </div>
            <p className="font-mono text-[0.7rem] text-zinc-400">
              {scheduledTargetsCount} scheduled ·{' '}
              {String(runtimeStatus?.auditScheduler.scheduledHour ?? 2).padStart(2, '0')}:00
            </p>
          </div>
          <StatusPill status={auditStreamStatus} />
        </div>

        <div className="af-subcard flex items-start justify-between gap-3 px-4 py-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span className="truncate">Runtime Shield</span>
            </div>
            <p className="font-mono text-[0.7rem] text-zinc-400">
              :{runtimeStatus?.gateway.port ?? 4330} ({runtimeStatus?.gateway.servingTargetsCount ?? 0}{' '}
              serving) ·{' '}
              {runtimeStatus?.anomaly.enabled
                ? `${runtimeStatus.anomaly.windowSeconds}s window`
                : 'anomaly off'}
            </p>
          </div>
          <StatusPill status={shieldStreamStatus} />
        </div>
      </div>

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
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[0.72rem] tabular-nums ${
                  coverage.totals.queuedAssessmentsCount > 0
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
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {coverage.targets.map((target) => {
                const isScanning = scanningTargetId === target.targetId;
                const hasIssue =
                  !target.healthy ||
                  target.lockfiles.length === 0 ||
                  target.lockfiles.some((lf) => !lf.readable || Boolean(lf.error));

                return (
                  <div
                    key={target.targetId}
                    data-testid={`coverage-target-${target.targetId}`}
                    className="af-subcard flex flex-col justify-between gap-2.5 p-3.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          {hasIssue ? (
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                          )}
                          <span className="truncate font-semibold text-zinc-100">
                            {target.displayName}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[0.6875rem] text-zinc-400">
                          <span className="truncate">{target.targetId}</span>
                          <span>·</span>
                          <span>{target.language}</span>
                        </div>
                      </div>

                      <Button
                        variant="secondary"
                        size="xs"
                        disabled={!isOrgAdmin || scanningTargetId !== null}
                        title={
                          isOrgAdmin
                            ? `Poll OSV advisories for ${target.targetId}`
                            : 'org_admin required'
                        }
                        onClick={() => onScanTarget(target.targetId)}
                      >
                        <RefreshCw className={`h-3 w-3 ${isScanning ? 'animate-spin' : ''}`} />
                        {isScanning ? 'Scanning…' : 'Scan Target'}
                      </Button>
                    </div>

                    {target.lockfiles.length === 0 ? (
                      <div className="rounded-xl border border-amber-400/25 bg-amber-400/5 px-2.5 py-1.5 font-mono text-[0.7rem] text-amber-300">
                        Missing lockfile — OSV lockfile watch inactive
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {target.lockfiles.map((lf) => (
                          <div
                            key={`${target.targetId}:${lf.path}`}
                            className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-[#25252d] bg-[#121217] px-2.5 py-1.5 font-mono text-[0.6875rem]"
                          >
                            <span className="truncate text-zinc-300">
                              {lf.path}{' '}
                              <span className="text-zinc-400">({lf.ecosystem})</span>
                            </span>
                            {lf.readable && !lf.error ? (
                              <span className="text-zinc-400 tabular-nums">
                                {lf.prodPackages} prod / {lf.devPackages} dev
                              </span>
                            ) : (
                              <span className="text-amber-300">{lf.error ?? 'unreadable'}</span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : null}

      {historyOpen && (
        <div
          data-testid="watchdog-history-drawer"
          className="af-subcard space-y-2.5 p-4 text-xs"
        >
          <div className="flex items-center justify-between border-b border-dashed border-[var(--border-subtle-strong)] pb-2">
            <span className="font-semibold text-zinc-200">Recent OSV Poll Runs</span>
            <span className="font-mono text-[0.6875rem] text-zinc-400">
              Latest {history.length} run(s)
            </span>
          </div>

          {history.length === 0 ? (
            <p className="text-zinc-400">No OSV poll runs recorded yet.</p>
          ) : (
            <div className="divide-y divide-dashed divide-[var(--border-subtle-strong)]">
              {history.map((run) => (
                <div
                  key={run.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="rounded-full border border-[#2b2b34] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-200">
                      {formatTriggerLabel(run.trigger)}
                    </span>
                    <span className="truncate font-mono text-[0.72rem] text-zinc-300">
                      {run.targetIds.length > 0 ? run.targetIds.join(', ') : 'All targets'}
                    </span>
                    {run.truncated && (
                      <span className="rounded-full border border-amber-400/25 bg-amber-400/10 px-2 py-0.5 font-mono text-[0.65rem] text-amber-300">
                        truncated
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 font-mono text-[0.7rem] text-zinc-400 tabular-nums">
                    <span>{run.packagesQueried} pkg</span>
                    <span>· {run.advisoriesFetched} fetched</span>
                    <span>· {run.actionableFound} actionable</span>
                    <span className="text-zinc-200">· {run.incidentsOpened} opened</span>
                    {run.queuedCount > 0 && (
                      <span className="text-amber-300">· {run.queuedCount} queued</span>
                    )}
                    <span>· {run.filteredDevOrUncalled} filtered</span>
                    <span>· {run.skippedKnown} known</span>
                    <span className="text-zinc-400">· {formatCompletedAt(run.completedAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
