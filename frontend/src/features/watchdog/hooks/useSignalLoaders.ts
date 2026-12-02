import type { AdvisoryRecordSummary } from '@/shared/api/incidentsApi';
import {
  incidentsApi
} from '@/shared/api/incidentsApi';
import { policiesApi } from '@/shared/api/policiesApi';
import {
  securityApi,
  type AuditScheduleMode,
  type WatchdogCoverageDto,
  type WatchdogPollRunDto
} from '@/shared/api/securityApi';
import type { Dispatch, SetStateAction } from 'react';
import { useCallback } from 'react';

interface UseSignalLoadersProps {
  setAdvisories: Dispatch<SetStateAction<AdvisoryRecordSummary[]>>;
  setCoverage: Dispatch<SetStateAction<WatchdogCoverageDto | null>>;
  setPollHistory: Dispatch<SetStateAction<WatchdogPollRunDto[]>>;
  setCoverageError: Dispatch<SetStateAction<string | null>>;
  setCoverageLoading: Dispatch<SetStateAction<boolean>>;
}

export function useSignalLoaders({
  setAdvisories,
  setCoverage,
  setPollHistory,
  setCoverageError,
  setCoverageLoading,
}: UseSignalLoadersProps) {
  const loadAdvisories = useCallback(async () => {
    try {
      const list = await incidentsApi.listAdvisories();
      setAdvisories(list);
    } catch {
      // Keep existing list on transient error
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Owning component supplies stable setters/refs; retain the original dependencies.
  }, []);

  const loadCoverageAndHistory = useCallback(async () => {
    try {
      const [covRes, histRes] = await Promise.all([
        securityApi.getWatchdogCoverage(),
        securityApi.getWatchdogHistory(15),
      ]);
      setCoverage(covRes);
      setPollHistory(histRes.pollRuns);
      setCoverageError(null);
    } catch(err) {
      setCoverageError(err instanceof Error ? err.message : 'Unable to load watchdog coverage');
    } finally {
      setCoverageLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Owning component supplies stable setters/refs; retain the original dependencies.
  }, []);

  const fetchTargetsAndSchedules = useCallback(async () => {
    const list = await policiesApi.listTargets();
    const entries = await Promise.all(
      list.map(async (t) => {
        try {
          const res = await securityApi.getTargetAuditSchedule(t.targetId);
          return [t.targetId, res.auditSchedule] as const;
        } catch {
          return [t.targetId, 'off' as const] as const;
        }
      }),
    );
    return {
      list,
      schedules: Object.fromEntries(entries) as Record<string, AuditScheduleMode>,
    };
  }, []);

  return { loadAdvisories, loadCoverageAndHistory, fetchTargetsAndSchedules };
}
