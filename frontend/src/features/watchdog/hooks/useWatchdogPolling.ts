import {
  securityApi,
  type AuditScheduleMode,
  type WatchdogTickDto
} from '@/shared/api/securityApi';
import type { Dispatch, SetStateAction } from 'react';

interface UseWatchdogPollingProps {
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
}

export function useWatchdogPolling({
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
}: UseWatchdogPollingProps) {
  const handlePollWatchdog = async () => {
    setPollingWatchdog(true);
    setPollError(null);
    try {
      const { tick } = await securityApi.pollWatchdog();
      setLastTick(tick);
      await Promise.all([loadAdvisories(), loadCoverageAndHistory()]);
      showToast(
        `OSV Watchdog polled ${tick.packagesQueried} package(s): ${tick.incidentsOpened} opened, ${tick.queuedCount ?? 0} queued, ${tick.skippedKnown} known.`,
      );
    } catch(err) {
      setPollError(err instanceof Error ? err.message : 'Failed to poll OSV');
    } finally {
      setPollingWatchdog(false);
    }
  };

  const handleScanTarget = async (targetId: string) => {
    setScanningTargetId(targetId);
    setPollError(null);
    try {
      const { tick } = await securityApi.pollWatchdog([targetId]);
      setLastTick(tick);
      await Promise.all([loadAdvisories(), loadCoverageAndHistory()]);
      showToast(
        `Scanned ${targetId}: ${tick.packagesQueried} pkg(s), ${tick.incidentsOpened} opened, ${tick.queuedCount ?? 0} queued.`,
      );
    } catch(err) {
      setPollError(err instanceof Error ? err.message : `Failed to poll OSV for ${targetId}`);
    } finally {
      setScanningTargetId(null);
    }
  };

  const handleScheduleChange = async (targetId: string, nextMode: AuditScheduleMode) => {
    setSavingScheduleFor(targetId);
    setScheduleError(null);
    const prevMode = schedules[targetId] ?? 'off';
    setSchedules((prev) => ({ ...prev, [targetId]: nextMode }));
    try {
      const updated = await securityApi.updateTargetAuditSchedule(targetId, nextMode);
      setSchedules((prev) => ({ ...prev, [targetId]: updated.auditSchedule }));
      showToast(`Audit schedule for ${targetId} set to ${updated.auditSchedule}.`);
    } catch(err) {
      setSchedules((prev) => ({ ...prev, [targetId]: prevMode }));
      setScheduleError(err instanceof Error ? err.message : 'Failed to update audit schedule');
    } finally {
      setSavingScheduleFor(null);
    }
  };

  return { handlePollWatchdog, handleScanTarget, handleScheduleChange };
}
