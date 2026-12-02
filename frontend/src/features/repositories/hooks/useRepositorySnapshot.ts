import {
  TARGETS_UPDATED_EVENT
} from '@/features/repositories/repositories.utils';
import {
  fleetCoordinationApi,
  type FleetDepartment,
} from '@/shared/api/fleetCoordinationApi';
import type { SkillPackDto } from '@/shared/api/securityApi';
import {
  securityApi,
  type AuditScheduleMode,
  type RegisteredTargetDto,
} from '@/shared/api/securityApi';
import type { Dispatch, SetStateAction } from 'react';
import { useCallback, useEffect } from 'react';

interface UseRepositorySnapshotProps {
  setRefreshing: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setTargets: Dispatch<SetStateAction<RegisteredTargetDto[]>>;
  setFleetCrossLinksCount: Dispatch<SetStateAction<number | null>>;
  setSecurityTargets: (targets: RegisteredTargetDto[], skillPacks: SkillPackDto[]) => void;
  setDepartments: Dispatch<SetStateAction<FleetDepartment[]>>;
  setSchedules: Dispatch<SetStateAction<Record<string, AuditScheduleMode>>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
}

export function useRepositorySnapshot({
  setRefreshing,
  setError,
  setTargets,
  setFleetCrossLinksCount,
  setSecurityTargets,
  setDepartments,
  setSchedules,
  setLoading,
}: UseRepositorySnapshotProps) {
  const fetchRepositorySnapshot = useCallback(async () => {
    const [targetsRes, deptRes] = await Promise.all([
      securityApi.listTargets(),
      fleetCoordinationApi
        .listDepartments()
        .catch(() => ({ departments: [] as FleetDepartment[] })),
    ]);

    const scheduleEntries = await Promise.all(
      targetsRes.targets.map(async (t) => {
        try {
          const res = await securityApi.getTargetAuditSchedule(t.targetId);
          return [t.targetId, res.auditSchedule] as const;
        } catch {
          return [t.targetId, 'off' as const] as const;
        }
      }),
    );

    return {
      targets: targetsRes.targets,
      fleetCrossServiceLinksCount: targetsRes.fleetCrossServiceLinksCount ?? null,
      skillPacks: targetsRes.skillPacks,
      departments: deptRes.departments,
      schedules: Object.fromEntries(scheduleEntries) as Record<string, AuditScheduleMode>,
    };
  }, []);

  const refreshData = useCallback(async () => {
    setRefreshing(true);
    setError(null);
    try {
      const snapshot = await fetchRepositorySnapshot();
      setTargets(snapshot.targets);
      setFleetCrossLinksCount(snapshot.fleetCrossServiceLinksCount);
      setSecurityTargets(snapshot.targets, snapshot.skillPacks);
      setDepartments(snapshot.departments);
      setSchedules(snapshot.schedules);
    } catch(err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load registered repositories.',
      );
    } finally {
      setRefreshing(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Owning component supplies stable setters/refs; retain the original dependencies.
  }, [fetchRepositorySnapshot, setSecurityTargets]);

  useEffect(() => {
    let cancelled = false;
    void fetchRepositorySnapshot()
      .then((snapshot) => {
        if(cancelled) return;
        setTargets(snapshot.targets);
        setFleetCrossLinksCount(snapshot.fleetCrossServiceLinksCount);
        setSecurityTargets(snapshot.targets, snapshot.skillPacks);
        setDepartments(snapshot.departments);
        setSchedules(snapshot.schedules);
        setError(null);
      })
      .catch((err: unknown) => {
        if(!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Failed to load registered repositories.',
          );
        }
      })
      .finally(() => {
        if(!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Owning component supplies stable setters/refs; retain the original dependencies.
  }, [fetchRepositorySnapshot, setSecurityTargets]);

  useEffect(() => {
    const onTargetsUpdated = () => {
      void refreshData();
    };
    window.addEventListener(TARGETS_UPDATED_EVENT, onTargetsUpdated);
    return () => {
      window.removeEventListener(TARGETS_UPDATED_EVENT, onTargetsUpdated);
    };
  }, [refreshData]);
  return { refreshData };
}
