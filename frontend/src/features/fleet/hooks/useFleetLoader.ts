import {
  fleetCoordinationApi,
  type FleetIncident
} from '@/shared/api/fleetCoordinationApi';
import {
  fleetGraphApi,
  type FleetKnowledgeGraph
} from '@/shared/api/fleetGraphApi';
import type { Dispatch, SetStateAction } from 'react';
import { useCallback } from 'react';

interface UseFleetLoaderProps {
  setRefreshing: Dispatch<SetStateAction<boolean>>;
  setFleetLoading: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setFleet: Dispatch<SetStateAction<FleetKnowledgeGraph | null>>;
  setIncidents: Dispatch<SetStateAction<FleetIncident[]>>;
}

export function useFleetLoader({
  setRefreshing,
  setFleetLoading,
  setError,
  setFleet,
  setIncidents,
}: UseFleetLoaderProps) {
  const loadFleet = useCallback(async (forceRefresh = false) => {
    if(forceRefresh) setRefreshing(true);
    else setFleetLoading(true);
    setError(null);
    try {
      const [res, incRes] = await Promise.all([
        fleetGraphApi.getFleetGraph(forceRefresh),
        fleetCoordinationApi.listIncidents(),
      ]);
      setFleet(res.fleet);
      setIncidents(incRes.incidents);
    } catch(err) {
      setError(err instanceof Error ? err.message : 'Failed to load fleet knowledge graph');
    } finally {
      setFleetLoading(false);
      setRefreshing(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Owning component supplies stable setters/refs; retain the original dependencies.
  }, []);

  return { loadFleet };
}
