import { type InspectorSelection } from '@/features/fleet/components/GraphInspectorRail';
import {
  TARGETS_UPDATED_EVENT,
  type TargetsUpdatedDetail
} from '@/features/repositories/repositories.utils';
import {
  fleetCoordinationApi,
  type FleetIncident
} from '@/shared/api/fleetCoordinationApi';
import {
  fleetGraphApi,
  type FleetKnowledgeGraph,
  type SecurityGraphLens,
  type TargetCodeGraphResponse
} from '@/shared/api/fleetGraphApi';
import type { Dispatch, SetStateAction } from 'react';
import { useEffect } from 'react';

interface UseGraphSyncProps {
  setFleet: Dispatch<SetStateAction<FleetKnowledgeGraph | null>>;
  setIncidents: Dispatch<SetStateAction<FleetIncident[]>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setFleetLoading: Dispatch<SetStateAction<boolean>>;
  selectedTargetId: string | null;
  setLevel: Dispatch<SetStateAction<"fleet" | "service">>;
  setSelectedTargetId: Dispatch<SetStateAction<string | null>>;
  setL2Graph: Dispatch<SetStateAction<TargetCodeGraphResponse | null>>;
  setSelection: Dispatch<SetStateAction<InspectorSelection | null>>;
  loadFleet: (forceRefresh?: boolean) => Promise<void>;
  level: "fleet" | "service";
  lens: SecurityGraphLens;
  incidentOverlayId: string | null;
  appliedCve: { pkg: string; syms: string; };
  includeGuarded: boolean;
  setL2Loading: Dispatch<SetStateAction<boolean>>;
}

export function useGraphSync({
  setFleet,
  setIncidents,
  setError,
  setFleetLoading,
  selectedTargetId,
  setLevel,
  setSelectedTargetId,
  setL2Graph,
  setSelection,
  loadFleet,
  level,
  lens,
  incidentOverlayId,
  appliedCve,
  includeGuarded,
  setL2Loading,
}: UseGraphSyncProps) {
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fleetGraphApi.getFleetGraph(false),
      fleetCoordinationApi.listIncidents(),
    ])
      .then(([res, incRes]) => {
        if(!cancelled) {
          setFleet(res.fleet);
          setIncidents(incRes.incidents);
        }
      })
      .catch((err: unknown) => {
        if(!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load fleet knowledge graph');
        }
      })
      .finally(() => {
        if(!cancelled) setFleetLoading(false);
      });
    return () => {
      cancelled = true;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Owning component supplies stable setters/refs; retain the original dependencies.
  }, []);

  useEffect(() => {
    const onTargetsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<TargetsUpdatedDetail>).detail;
      if(
        detail?.action === 'deleted' &&
        selectedTargetId &&
        detail.targetId === selectedTargetId
      ) {
        setLevel('fleet');
        setSelectedTargetId(null);
        setL2Graph(null);
        setSelection(null);
      }
      void loadFleet(true);
    };
    window.addEventListener(TARGETS_UPDATED_EVENT, onTargetsUpdated);
    return () => {
      window.removeEventListener(TARGETS_UPDATED_EVENT, onTargetsUpdated);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Owning component supplies stable setters/refs; retain the original dependencies.
  }, [selectedTargetId, loadFleet]);

  useEffect(() => {
    if(level !== 'service' || !selectedTargetId) return;
    let cancelled = false;
    fleetGraphApi
      .getTargetCodeGraph(selectedTargetId, {
        lens,
        ...(incidentOverlayId ? { incidentId: incidentOverlayId } : {}),
        ...(appliedCve.pkg ? { package: appliedCve.pkg } : {}),
        ...(appliedCve.syms ? { symbols: appliedCve.syms } : {}),
        includeGuarded,
      })
      .then((res) => {
        if(!cancelled) {
          setL2Graph(res);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if(!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load service knowledge graph');
        }
      })
      .finally(() => {
        if(!cancelled) setL2Loading(false);
      });
    return () => {
      cancelled = true;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Owning component supplies stable setters/refs; retain the original dependencies.
  }, [level, selectedTargetId, lens, incidentOverlayId, appliedCve, includeGuarded]);

  return {};
}
