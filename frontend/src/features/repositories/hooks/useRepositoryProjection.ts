import {
  type FleetDepartment
} from '@/shared/api/fleetCoordinationApi';
import {
  type RegisteredTargetDto
} from '@/shared/api/securityApi';
import { useMemo } from 'react';

interface UseRepositoryProjectionProps {
  departments: FleetDepartment[];
  searchQuery: string;
  targets: RegisteredTargetDto[];
  fleetCrossLinksCount: number | null;
}

export function useRepositoryProjection({
  departments,
  searchQuery,
  targets,
  fleetCrossLinksCount,
}: UseRepositoryProjectionProps) {
  const departmentByTargetId = useMemo(() => {
    const map = new Map<string, FleetDepartment>();
    for(const dept of departments) {
      if(dept.kind === 'repo_department' && dept.targetId) {
        map.set(dept.targetId, dept);
      }
    }
    return map;
  }, [departments]);

  const filteredTargets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if(!q) return targets;
    return targets.filter(
      (t) =>
        t.displayName.toLowerCase().includes(q) ||
        t.targetId.toLowerCase().includes(q) ||
        t.repoRef.toLowerCase().includes(q) ||
        t.language.toLowerCase().includes(q) ||
        (t.ecosystems ?? []).some((eco) => eco.toLowerCase().includes(q)) ||
        (t.source ?? '').toLowerCase().includes(q),
    );
  }, [targets, searchQuery]);

  const kpi = useMemo(() => {
    let entrypoints = 0;
    let sinks = 0;
    let perTargetCrossSum = 0;
    for(const t of targets) {
      entrypoints += t.graphStats?.entrypoints ?? 0;
      sinks += t.graphStats?.sinks ?? 0;
      perTargetCrossSum += t.graphStats?.crossServiceLinksCount ?? 0;
    }
    const crossLinks =
      fleetCrossLinksCount !== null
        ? fleetCrossLinksCount
        : Math.floor(perTargetCrossSum / 2);

    return {
      repoCount: targets.length,
      entrypoints,
      sinks,
      crossLinks,
    };
  }, [targets, fleetCrossLinksCount]);
  return { departmentByTargetId, filteredTargets, kpi };
}
