import { TARGETS_UPDATED_EVENT } from '@/features/repositories/repositories.utils';
import type { AdvisoryRecordSummary } from '@/shared/api/incidentsApi';
import {
  incidentsApi
} from '@/shared/api/incidentsApi';
import type { SecurityTargetSummary } from '@/shared/api/policiesApi';
import {
  securityApi,
  type AuditScheduleMode,
  type CuratedThreatPresetDto,
  type RuntimeStatusDto,
  type ThreatBulletinDto,
  type WatchdogConfigDto,
  type WatchdogCoverageDto,
  type WatchdogPollRunDto,
  type WatchdogTickDto
} from '@/shared/api/securityApi';
import type { Dispatch, SetStateAction } from 'react';
import { useEffect } from 'react';

interface UseSignalSourcesSyncProps {
  setAdvisories: Dispatch<SetStateAction<AdvisoryRecordSummary[]>>;
  setRuntimeStatus: Dispatch<SetStateAction<RuntimeStatusDto | null>>;
  setLastTick: Dispatch<SetStateAction<WatchdogTickDto | null>>;
  fetchTargetsAndSchedules: () => Promise<{ list: SecurityTargetSummary[]; schedules: Record<string, AuditScheduleMode>; }>;
  setTargets: Dispatch<SetStateAction<SecurityTargetSummary[]>>;
  setSchedules: Dispatch<SetStateAction<Record<string, AuditScheduleMode>>>;
  setWatchdogConfig: Dispatch<SetStateAction<WatchdogConfigDto | null>>;
  setBulletins: Dispatch<SetStateAction<ThreatBulletinDto[]>>;
  setCuratedPresets: Dispatch<SetStateAction<CuratedThreatPresetDto[]>>;
  setCoverage: Dispatch<SetStateAction<WatchdogCoverageDto | null>>;
  setPollHistory: Dispatch<SetStateAction<WatchdogPollRunDto[]>>;
  setCoverageError: Dispatch<SetStateAction<string | null>>;
  setCoverageLoading: Dispatch<SetStateAction<boolean>>;
  setSelectedTargetIds: Dispatch<SetStateAction<string[]>>;
  loadCoverageAndHistory: () => Promise<void>;
}

export function useSignalSourcesSync({
  setAdvisories,
  setRuntimeStatus,
  setLastTick,
  fetchTargetsAndSchedules,
  setTargets,
  setSchedules,
  setWatchdogConfig,
  setBulletins,
  setCuratedPresets,
  setCoverage,
  setPollHistory,
  setCoverageError,
  setCoverageLoading,
  setSelectedTargetIds,
  loadCoverageAndHistory,
}: UseSignalSourcesSyncProps) {
  useEffect(() => {
    let cancelled = false;
    void incidentsApi
      .listAdvisories()
      .then((list) => {
        if(!cancelled) setAdvisories(list);
      })
      .catch(() => undefined);
    void securityApi
      .getRuntimeStatus()
      .then((status) => {
        if(cancelled) return;
        setRuntimeStatus(status);
        setLastTick(status.watchdog.lastTick);
      })
      .catch(() => undefined);
    void fetchTargetsAndSchedules()
      .then(({ list, schedules: nextSchedules }) => {
        if(cancelled) return;
        setTargets(list);
        setSchedules(nextSchedules);
      })
      .catch(() => undefined);
    void securityApi
      .getWatchdogConfig()
      .then((res) => {
        if(!cancelled) setWatchdogConfig(res.config);
      })
      .catch(() => undefined);
    void securityApi
      .listWatchdogBulletins()
      .then((res) => {
        if(cancelled) return;
        setBulletins(res.bulletins);
        setCuratedPresets(res.curatedPresets);
      })
      .catch(() => undefined);
    void Promise.all([
      securityApi.getWatchdogCoverage(),
      securityApi.getWatchdogHistory(15),
    ])
      .then(([covRes, histRes]) => {
        if(cancelled) return;
        setCoverage(covRes);
        setPollHistory(histRes.pollRuns);
        setCoverageError(null);
      })
      .catch((err) => {
        if(!cancelled) {
          setCoverageError(err instanceof Error ? err.message : 'Unable to load watchdog coverage');
        }
      })
      .finally(() => {
        if(!cancelled) setCoverageLoading(false);
      });
    return () => {
      cancelled = true;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Owning component supplies stable setters/refs; retain the original dependencies.
  }, [fetchTargetsAndSchedules]);

  useEffect(() => {
    const onTargetsUpdated = () => {
      void fetchTargetsAndSchedules()
        .then(({ list, schedules: nextSchedules }) => {
          setTargets(list);
          setSchedules(nextSchedules);
          setSelectedTargetIds((prev) =>
            prev.filter((id) => list.some((t) => t.targetId === id)),
          );
        })
        .catch(() => undefined);
      void loadCoverageAndHistory();
    };
    window.addEventListener(TARGETS_UPDATED_EVENT, onTargetsUpdated);
    return () => {
      window.removeEventListener(TARGETS_UPDATED_EVENT, onTargetsUpdated);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Owning component supplies stable setters/refs; retain the original dependencies.
  }, [fetchTargetsAndSchedules, loadCoverageAndHistory]);

  return {};
}
