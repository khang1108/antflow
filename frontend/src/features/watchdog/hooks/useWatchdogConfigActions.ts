import {
  securityApi,
  type ThreatBulletinDto,
  type UpdateWatchdogConfigInputDto,
  type WatchdogConfigDto,
  type WatchdogTickDto
} from '@/shared/api/securityApi';
import type { Dispatch, SetStateAction } from 'react';

interface UseWatchdogConfigActionsProps {
  setSavingConfig: Dispatch<SetStateAction<boolean>>;
  setWatchdogConfig: Dispatch<SetStateAction<WatchdogConfigDto | null>>;
  showToast: (message: string) => void;
  setPollError: Dispatch<SetStateAction<string | null>>;
  setRunningWatchdogNow: Dispatch<SetStateAction<boolean>>;
  setLastTick: Dispatch<SetStateAction<WatchdogTickDto | null>>;
  setBulletins: Dispatch<SetStateAction<ThreatBulletinDto[]>>;
  loadAdvisories: () => Promise<void>;
  loadCoverageAndHistory: () => Promise<void>;
}

export function useWatchdogConfigActions({
  setSavingConfig,
  setWatchdogConfig,
  showToast,
  setPollError,
  setRunningWatchdogNow,
  setLastTick,
  setBulletins,
  loadAdvisories,
  loadCoverageAndHistory,
}: UseWatchdogConfigActionsProps) {
  const handleUpdateWatchdogConfig = async (patch: UpdateWatchdogConfigInputDto) => {
    setSavingConfig(true);
    try {
      const res = await securityApi.updateWatchdogConfig(patch);
      setWatchdogConfig(res.config);
      showToast('Auto-Watchdog configuration updated.');
    } catch(err) {
      setPollError(err instanceof Error ? err.message : 'Failed to update watchdog config');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleRunWatchdogNow = async () => {
    setRunningWatchdogNow(true);
    setPollError(null);
    try {
      const res = await securityApi.runWatchdogNow();
      if(res.osvTick) setLastTick(res.osvTick);
      const [cfgRes, bulRes] = await Promise.all([
        securityApi.getWatchdogConfig(),
        securityApi.listWatchdogBulletins(),
      ]);
      setWatchdogConfig(cfgRes.config);
      setBulletins(bulRes.bulletins);
      await Promise.all([loadAdvisories(), loadCoverageAndHistory()]);
      showToast(
        `Dual-Radar Watchdog completed: ${res.bulletinsProcessed} bulletin(s) hunted, ${res.campaignsStarted} focused campaign(s) started. Incidents open only for judge-confirmed exploits.`,
      );
    } catch(err) {
      setPollError(err instanceof Error ? err.message : 'Failed to run watchdog');
    } finally {
      setRunningWatchdogNow(false);
    }
  };

  return { handleUpdateWatchdogConfig, handleRunWatchdogNow };
}
