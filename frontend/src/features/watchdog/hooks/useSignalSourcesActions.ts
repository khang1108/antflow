import { useAdvisoryIntakeActions } from '@/features/watchdog/hooks/useAdvisoryIntakeActions';
import { useThreatIntakeActions } from '@/features/watchdog/hooks/useThreatIntakeActions';
import { useWatchdogConfigActions } from '@/features/watchdog/hooks/useWatchdogConfigActions';
import { useWatchdogPolling } from '@/features/watchdog/hooks/useWatchdogPolling';
import type { ImportAdvisoryResponse, IncidentListFilter } from '@/shared/api/incidentsApi';
import {
  type AuditScheduleMode,
  type ThreatBulletinDto,
  type WatchdogConfigDto,
  type WatchdogTickDto
} from '@/shared/api/securityApi';
import type { AppRoute } from '@/store/useAppStore';
import type { Dispatch, SetStateAction } from 'react';

interface UseSignalSourcesActionsProps {
  setPollingWatchdog: Dispatch<SetStateAction<boolean>>;
  setPollError: Dispatch<SetStateAction<string | null>>;
  setLastTick: Dispatch<SetStateAction<WatchdogTickDto | null>>;
  loadAdvisories: () => Promise<void>;
  loadCoverageAndHistory: () => Promise<void>;
  showToast: (message: string) => void;
  setScanningTargetId: Dispatch<SetStateAction<string | null>>;
  setSavingScheduleFor: Dispatch<SetStateAction<string | null>>;
  setScheduleError: Dispatch<SetStateAction<string | null>>;
  schedules: Record<string, AuditScheduleMode>;
  setSchedules: Dispatch<SetStateAction<Record<string, AuditScheduleMode>>>;
  setSavingConfig: Dispatch<SetStateAction<boolean>>;
  setWatchdogConfig: Dispatch<SetStateAction<WatchdogConfigDto | null>>;
  setRunningWatchdogNow: Dispatch<SetStateAction<boolean>>;
  setBulletins: Dispatch<SetStateAction<ThreatBulletinDto[]>>;
  setBulletinError: Dispatch<SetStateAction<string | null>>;
  setSubmittingBulletin: Dispatch<SetStateAction<boolean>>;
  bulletinKey: string;
  bulletinTitle: string;
  bulletinSeverity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  bulletinCwe: string;
  bulletinSummary: string;
  setBulletinKey: Dispatch<SetStateAction<string>>;
  setBulletinTitle: Dispatch<SetStateAction<string>>;
  setBulletinSummary: Dispatch<SetStateAction<string>>;
  setSelectedTargetIds: Dispatch<SetStateAction<string[]>>;
  lookupAdvisoryId: string;
  setError: Dispatch<SetStateAction<string | null>>;
  setResult: Dispatch<SetStateAction<ImportAdvisoryResponse | null>>;
  setSubmitting: Dispatch<SetStateAction<boolean>>;
  selectedTargetIds: string[];
  rawJson: string;
  selectIncident: (id: string | null) => void;
  setRoute: (route: AppRoute) => void;
  setIncidentFilter: (partial: Partial<IncidentListFilter>) => void;
}

export function useSignalSourcesActions({
  setPollingWatchdog,
  setPollError,
  setLastTick,
  loadAdvisories,
  loadCoverageAndHistory,
  showToast,
  setScanningTargetId,
  setSavingScheduleFor,
  setScheduleError,
  schedules,
  setSchedules,
  setSavingConfig,
  setWatchdogConfig,
  setRunningWatchdogNow,
  setBulletins,
  setBulletinError,
  setSubmittingBulletin,
  bulletinKey,
  bulletinTitle,
  bulletinSeverity,
  bulletinCwe,
  bulletinSummary,
  setBulletinKey,
  setBulletinTitle,
  setBulletinSummary,
  setSelectedTargetIds,
  lookupAdvisoryId,
  setError,
  setResult,
  setSubmitting,
  selectedTargetIds,
  rawJson,
  selectIncident,
  setRoute,
  setIncidentFilter,
}: UseSignalSourcesActionsProps) {
  const { handlePollWatchdog, handleScanTarget, handleScheduleChange } = useWatchdogPolling({
    setPollingWatchdog,
    setPollError,
    setLastTick,
    loadAdvisories,
    loadCoverageAndHistory,
    showToast,
    setScanningTargetId,
    setSavingScheduleFor,
    setScheduleError,
    schedules,
    setSchedules,
  });
  const { handleUpdateWatchdogConfig, handleRunWatchdogNow } = useWatchdogConfigActions({
    setSavingConfig,
    setWatchdogConfig,
    showToast,
    setPollError,
    setRunningWatchdogNow,
    setLastTick,
    setBulletins,
    loadAdvisories,
    loadCoverageAndHistory,
  });
  const { handleSubmitBulletin, handleRunPreset } = useThreatIntakeActions({
    setBulletinError,
    setSubmittingBulletin,
    bulletinKey,
    bulletinTitle,
    bulletinSeverity,
    bulletinCwe,
    bulletinSummary,
    setBulletins,
    showToast,
    setBulletinKey,
    setBulletinTitle,
    setBulletinSummary,
  });
  const { toggleTargetSelection, handleLookupAdvisory, handleSubmitRawOsv } = useAdvisoryIntakeActions({
    setSelectedTargetIds,
    lookupAdvisoryId,
    setError,
    setResult,
    setSubmitting,
    selectedTargetIds,
    loadAdvisories,
    loadCoverageAndHistory,
    showToast,
    rawJson,
  });
  const openIncident = (incidentId: string) => {
    selectIncident(incidentId);
    setRoute('incident-command');
  };

  const viewAuditIncidents = () => {
    setIncidentFilter({ source: 'audit' });
    setRoute('incidents');
  };

  return {
    handlePollWatchdog,
    handleScanTarget,
    handleScheduleChange,
    handleUpdateWatchdogConfig,
    handleRunWatchdogNow,
    handleSubmitBulletin,
    handleRunPreset,
    toggleTargetSelection,
    handleLookupAdvisory,
    handleSubmitRawOsv,
    openIncident,
    viewAuditIncidents,
  };
}
