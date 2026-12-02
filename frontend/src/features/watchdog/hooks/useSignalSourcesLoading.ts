import type { useAdvisoryDraft } from '@/features/watchdog/hooks/useAdvisoryDraft';
import { useSignalLoaders } from '@/features/watchdog/hooks/useSignalLoaders';
import { useSignalSourcesSync } from '@/features/watchdog/hooks/useSignalSourcesSync';
import type { AdvisoryRecordSummary } from '@/shared/api/incidentsApi';
import type { SecurityTargetSummary } from '@/shared/api/policiesApi';
import {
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

interface UseSignalSourcesLoadingProps {
  setAdvisories: Dispatch<SetStateAction<AdvisoryRecordSummary[]>>;
  setCoverage: Dispatch<SetStateAction<WatchdogCoverageDto | null>>;
  setPollHistory: Dispatch<SetStateAction<WatchdogPollRunDto[]>>;
  setCoverageError: Dispatch<SetStateAction<string | null>>;
  setCoverageLoading: Dispatch<SetStateAction<boolean>>;
  setRuntimeStatus: Dispatch<SetStateAction<RuntimeStatusDto | null>>;
  setLastTick: Dispatch<SetStateAction<WatchdogTickDto | null>>;
  setTargets: Dispatch<SetStateAction<SecurityTargetSummary[]>>;
  setSchedules: Dispatch<SetStateAction<Record<string, AuditScheduleMode>>>;
  setWatchdogConfig: Dispatch<SetStateAction<WatchdogConfigDto | null>>;
  setBulletins: Dispatch<SetStateAction<ThreatBulletinDto[]>>;
  setCuratedPresets: Dispatch<SetStateAction<CuratedThreatPresetDto[]>>;
  advisoryDraft: ReturnType<typeof useAdvisoryDraft>;
}

export function useSignalSourcesLoading({
  setAdvisories,
  setCoverage,
  setPollHistory,
  setCoverageError,
  setCoverageLoading,
  setRuntimeStatus,
  setLastTick,
  setTargets,
  setSchedules,
  setWatchdogConfig,
  setBulletins,
  setCuratedPresets,
  advisoryDraft,
}: UseSignalSourcesLoadingProps) {
  const { loadAdvisories, loadCoverageAndHistory, fetchTargetsAndSchedules } = useSignalLoaders({
    setAdvisories,
    setCoverage,
    setPollHistory,
    setCoverageError,
    setCoverageLoading,
  });
  useSignalSourcesSync({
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
    setSelectedTargetIds: advisoryDraft.setSelectedTargetIds,
    loadCoverageAndHistory,
  });
  return { loadAdvisories, loadCoverageAndHistory };
}
