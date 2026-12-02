import {
  type WatchdogConfigDto
} from '@/shared/api/securityApi';
import { useState } from 'react';

export function useWatchdogConfigState(initialWatchdogConfig: WatchdogConfigDto | null) {
  const [watchdogConfig, setWatchdogConfig] = useState<WatchdogConfigDto | null>(
    initialWatchdogConfig,
  );
  const [savingConfig, setSavingConfig] = useState(false);
  const [runningWatchdogNow, setRunningWatchdogNow] = useState(false);

  return {
    watchdogConfig,
    setWatchdogConfig,
    savingConfig,
    setSavingConfig,
    runningWatchdogNow,
    setRunningWatchdogNow,
  };
}
