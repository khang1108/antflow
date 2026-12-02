import { WatchdogConfigFields } from '@/features/watchdog/components/WatchdogConfigFields';
import {
  type UpdateWatchdogConfigInputDto,
  type WatchdogConfigDto,
  type WatchdogTickDto
} from '@/shared/api/securityApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { StatusPill } from '@/shared/ui/StatusPill';
import {
  Radar,
  RefreshCw
} from 'lucide-react';

interface WatchdogControlCenterProps {
  watchdogConfig: WatchdogConfigDto | null;
  isOrgAdmin: boolean;
  savingConfig: boolean;
  handleUpdateWatchdogConfig: (patch: UpdateWatchdogConfigInputDto) => Promise<void>;
  pollingWatchdog: boolean;
  handlePollWatchdog: () => Promise<void>;
  runningWatchdogNow: boolean;
  handleRunWatchdogNow: () => Promise<void>;
  lastTick: WatchdogTickDto | null;
  pollError: string | null;
}

export function WatchdogControlCenter({
  watchdogConfig,
  isOrgAdmin,
  savingConfig,
  handleUpdateWatchdogConfig,
  pollingWatchdog,
  handlePollWatchdog,
  runningWatchdogNow,
  handleRunWatchdogNow,
  lastTick,
  pollError,
}: WatchdogControlCenterProps) {
  return (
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
        <WatchdogConfigFields
          watchdogConfig={watchdogConfig}
          isOrgAdmin={isOrgAdmin}
          savingConfig={savingConfig}
          handleUpdateWatchdogConfig={handleUpdateWatchdogConfig}
        />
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
  );
}
