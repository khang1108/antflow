import { type InspectorSelection } from '@/features/fleet/components/GraphInspectorRail';
import {
  fleetGraphApi,
  type SecurityGraphLens,
  type TargetCodeGraphResponse
} from '@/shared/api/fleetGraphApi';
import type { Dispatch, SetStateAction } from 'react';
import { useCallback } from 'react';

interface UseGraphNavigationProps {
  setSelection: Dispatch<SetStateAction<InspectorSelection | null>>;
  setSelectedTargetId: Dispatch<SetStateAction<string | null>>;
  setL2Graph: Dispatch<SetStateAction<TargetCodeGraphResponse | null>>;
  setL2Loading: Dispatch<SetStateAction<boolean>>;
  setLens: Dispatch<SetStateAction<SecurityGraphLens>>;
  appliedCve: { pkg: string; syms: string; };
  setLevel: Dispatch<SetStateAction<"fleet" | "service">>;
  level: "fleet" | "service";
  selectedTargetId: string | null;
  setRefreshing: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  lens: SecurityGraphLens;
  incidentOverlayId: string | null;
  includeGuarded: boolean;
  loadFleet: (forceRefresh?: boolean) => Promise<void>;
}

export function useGraphNavigation({
  setSelection,
  setSelectedTargetId,
  setL2Graph,
  setL2Loading,
  setLens,
  appliedCve,
  setLevel,
  level,
  selectedTargetId,
  setRefreshing,
  setError,
  lens,
  incidentOverlayId,
  includeGuarded,
  loadFleet,
}: UseGraphNavigationProps) {
  const drillIntoService = useCallback(
    (targetId: string, nextLens?: SecurityGraphLens) => {
      setSelection(null);
      setSelectedTargetId(targetId);
      setL2Graph(null);
      setL2Loading(true);
      if(nextLens) {
        setLens(nextLens);
      } else if(appliedCve.pkg) {
        setLens('cve_reachability');
      }
      setLevel('service');
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Owning component supplies stable setters/refs; retain the original dependencies.
    [appliedCve.pkg],
  );

  const handleRefresh = useCallback(async () => {
    if(level === 'service' && selectedTargetId) {
      setRefreshing(true);
      setError(null);
      try {
        const res = await fleetGraphApi.getTargetCodeGraph(selectedTargetId, {
          lens,
          ...(incidentOverlayId ? { incidentId: incidentOverlayId } : {}),
          ...(appliedCve.pkg ? { package: appliedCve.pkg } : {}),
          ...(appliedCve.syms ? { symbols: appliedCve.syms } : {}),
          includeGuarded,
          refresh: true,
        });
        setL2Graph(res);
      } catch(err) {
        setError(err instanceof Error ? err.message : 'Failed to rescan service knowledge graph');
      } finally {
        setRefreshing(false);
      }
      return;
    }
    await loadFleet(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Owning component supplies stable setters/refs; retain the original dependencies.
  }, [level, selectedTargetId, lens, incidentOverlayId, appliedCve, includeGuarded, loadFleet]);

  return { drillIntoService, handleRefresh };
}
