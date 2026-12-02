import {
  type UpdateWatchdogConfigInputDto,
  type WatchdogConfigDto
} from '@/shared/api/securityApi';

interface WatchdogConfigFieldsProps {
  watchdogConfig: WatchdogConfigDto;
  isOrgAdmin: boolean;
  savingConfig: boolean;
  handleUpdateWatchdogConfig: (patch: UpdateWatchdogConfigInputDto) => Promise<void>;
}

export function WatchdogConfigFields({
  watchdogConfig,
  isOrgAdmin,
  savingConfig,
  handleUpdateWatchdogConfig,
}: WatchdogConfigFieldsProps) {
  return (
    <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-5">
      <label className="af-subcard flex items-center justify-between px-3.5 py-2.5">
        <span className="text-zinc-300">Track 1: OSV Lockfile</span>
        <input
          type="checkbox"
          checked={watchdogConfig.osvEnabled}
          disabled={!isOrgAdmin || savingConfig}
          onChange={(e) =>
            void handleUpdateWatchdogConfig({ osvEnabled: e.target.checked })
          }
          className="accent-sky-400"
        />
      </label>
      <label className="af-subcard flex items-center justify-between px-3.5 py-2.5">
        <span className="text-zinc-300">Track 2: Threat Pattern Intel</span>
        <input
          type="checkbox"
          checked={watchdogConfig.threatIntelEnabled}
          disabled={!isOrgAdmin || savingConfig}
          onChange={(e) =>
            void handleUpdateWatchdogConfig({ threatIntelEnabled: e.target.checked })
          }
          className="accent-sky-400"
        />
      </label>
      <label className="af-subcard flex items-center justify-between px-3.5 py-2.5">
        <span className="text-zinc-300">Git Auto-Sync</span>
        <input
          type="checkbox"
          checked={watchdogConfig.gitSyncEnabled}
          disabled={!isOrgAdmin || savingConfig}
          onChange={(e) =>
            void handleUpdateWatchdogConfig({ gitSyncEnabled: e.target.checked })
          }
          className="accent-sky-400"
        />
      </label>
      <label className="af-subcard flex items-center justify-between gap-2 px-3.5 py-2">
        <span className="text-zinc-400">Interval</span>
        <select
          aria-label="Watchdog interval"
          value={watchdogConfig.intervalMinutes}
          disabled={!isOrgAdmin || savingConfig}
          onChange={(e) =>
            void handleUpdateWatchdogConfig({ intervalMinutes: Number(e.target.value) })
          }
          className="af-capsule-select h-7.5 font-mono text-[0.75rem]"
        >
          <option value={15}>15m</option>
          <option value={60}>60m</option>
          <option value={360}>6h</option>
          <option value={1440}>24h</option>
        </select>
      </label>
      <label className="af-subcard flex items-center justify-between gap-2 px-3.5 py-2">
        <span className="text-zinc-400">Min Severity</span>
        <select
          aria-label="Watchdog minimum severity"
          value={watchdogConfig.minSeverity}
          disabled={!isOrgAdmin || savingConfig}
          onChange={(e) =>
            void handleUpdateWatchdogConfig({
              minSeverity: e.target.value as WatchdogConfigDto['minSeverity'],
            })
          }
          className="af-capsule-select h-7.5 font-mono text-[0.75rem]"
        >
          <option value="CRITICAL">CRITICAL</option>
          <option value="HIGH">HIGH</option>
          <option value="MEDIUM">MEDIUM</option>
          <option value="LOW">LOW</option>
        </select>
      </label>
    </div>
  );
}
