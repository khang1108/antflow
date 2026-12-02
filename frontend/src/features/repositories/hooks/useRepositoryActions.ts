import {
  dispatchTargetsUpdated
} from '@/features/repositories/repositories.utils';
import {
  securityApi,
  type AuditScheduleMode,
  type RegisteredTargetDto,
} from '@/shared/api/securityApi';
import type { Dispatch, SetStateAction } from 'react';

interface UseRepositoryActionsProps {
  setResyncingId: Dispatch<SetStateAction<string | null>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setTargets: Dispatch<SetStateAction<RegisteredTargetDto[]>>;
  showToast: (message: string) => void;
  schedules: Record<string, AuditScheduleMode>;
  setSavingScheduleId: Dispatch<SetStateAction<string | null>>;
  setSchedules: Dispatch<SetStateAction<Record<string, AuditScheduleMode>>>;
}

export function useRepositoryActions({
  setResyncingId,
  setError,
  setTargets,
  showToast,
  schedules,
  setSavingScheduleId,
  setSchedules,
}: UseRepositoryActionsProps) {
  async function handleResync(target: RegisteredTargetDto) {
    setResyncingId(target.targetId);
    setError(null);
    try {
      const res = await securityApi.resyncTarget(
        target.targetId,
        target.source === 'git_clone' ? { pullRemote: true } : undefined,
      );
      setTargets((prev) =>
        prev.map((item) => (item.targetId === res.target.targetId ? res.target : item)),
      );
      dispatchTargetsUpdated('resynced', res.target.targetId);
      const statsMsg = res.onboarding
        ? ` · ${res.onboarding.graphStats.entrypoints} entrypoints, ${res.onboarding.graphStats.sinks} sinks`
        : '';
      showToast(`Re-synced "${res.target.displayName}"${statsMsg}`);
    } catch(err) {
      setError(
        err instanceof Error ? err.message : `Failed to resync '${target.targetId}'.`,
      );
    } finally {
      setResyncingId(null);
    }
  }

  async function handleScheduleChange(targetId: string, nextMode: AuditScheduleMode) {
    const prevMode = schedules[targetId] ?? 'off';
    setSavingScheduleId(targetId);
    setSchedules((prev) => ({ ...prev, [targetId]: nextMode }));
    try {
      const updated = await securityApi.updateTargetAuditSchedule(targetId, nextMode);
      setSchedules((prev) => ({ ...prev, [targetId]: updated.auditSchedule }));
      showToast(`Audit schedule for ${targetId} set to ${updated.auditSchedule}.`);
    } catch(err) {
      setSchedules((prev) => ({ ...prev, [targetId]: prevMode }));
      setError(
        err instanceof Error ? err.message : `Failed to update schedule for '${targetId}'.`,
      );
    } finally {
      setSavingScheduleId(null);
    }
  }

  return { handleResync, handleScheduleChange };
}
