import { type InspectorSelection } from '@/features/fleet/components/GraphInspectorRail';
import { useNegotiationReply } from '@/features/fleet/coordination/useNegotiationReply';
import {
  type IncidentReplyDraft
} from '@/features/fleet/coordinationDrafts';
import { useDispatchActions } from '@/features/fleet/hooks/useDispatchActions';
import { useFleetLoader } from '@/features/fleet/hooks/useFleetLoader';
import { useGraphNavigation } from '@/features/fleet/hooks/useGraphNavigation';
import { useGraphSync } from '@/features/fleet/hooks/useGraphSync';
import {
  type FleetIncident
} from '@/shared/api/fleetCoordinationApi';
import {
  type FleetDispatchPlanResponse,
  type FleetKnowledgeGraph,
  type SecurityGraphLens,
  type TargetCodeGraphResponse
} from '@/shared/api/fleetGraphApi';
import type { Dispatch, SetStateAction } from 'react';

interface UseFleetGraphActionsProps {
  setRefreshing: Dispatch<SetStateAction<boolean>>;
  setFleetLoading: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setFleet: Dispatch<SetStateAction<FleetKnowledgeGraph | null>>;
  setIncidents: Dispatch<SetStateAction<FleetIncident[]>>;
  selectedTargetId: string | null;
  setLevel: Dispatch<SetStateAction<"fleet" | "service">>;
  setSelectedTargetId: Dispatch<SetStateAction<string | null>>;
  setL2Graph: Dispatch<SetStateAction<TargetCodeGraphResponse | null>>;
  setSelection: Dispatch<SetStateAction<InspectorSelection | null>>;
  level: "fleet" | "service";
  lens: SecurityGraphLens;
  incidentOverlayId: string | null;
  appliedCve: { pkg: string; syms: string; };
  includeGuarded: boolean;
  setL2Loading: Dispatch<SetStateAction<boolean>>;
  setLens: Dispatch<SetStateAction<SecurityGraphLens>>;
  pkgQuery: string;
  symbolQuery: string;
  setDispatchPlan: Dispatch<SetStateAction<FleetDispatchPlanResponse | null>>;
  setAppliedCve: Dispatch<SetStateAction<{ pkg: string; syms: string; }>>;
  setQueryBusy: Dispatch<SetStateAction<boolean>>;
  setDispatchBusy: Dispatch<SetStateAction<boolean>>;
  replyDrafts: Record<string, IncidentReplyDraft>;
  setReplyDrafts: Dispatch<SetStateAction<Record<string, IncidentReplyDraft>>>;
}

export function useFleetGraphActions({
  setRefreshing,
  setFleetLoading,
  setError,
  setFleet,
  setIncidents,
  selectedTargetId,
  setLevel,
  setSelectedTargetId,
  setL2Graph,
  setSelection,
  level,
  lens,
  incidentOverlayId,
  appliedCve,
  includeGuarded,
  setL2Loading,
  setLens,
  pkgQuery,
  symbolQuery,
  setDispatchPlan,
  setAppliedCve,
  setQueryBusy,
  setDispatchBusy,
  replyDrafts,
  setReplyDrafts,
}: UseFleetGraphActionsProps) {
  const { loadFleet } = useFleetLoader({
    setRefreshing,
    setFleetLoading,
    setError,
    setFleet,
    setIncidents,
  });
  useGraphSync({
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
  });
  const { drillIntoService, handleRefresh } = useGraphNavigation({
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
  });
  const { handleDispatchLookup, handleDispatchIncident } = useDispatchActions({
    pkgQuery,
    symbolQuery,
    setDispatchPlan,
    setAppliedCve,
    setQueryBusy,
    setError,
    appliedCve,
    setDispatchBusy,
    setIncidents,
  });
  const { handleNegotiateReply } = useNegotiationReply({
    replyDrafts,
    setReplyDrafts,
    setError,
    setIncidents,
  });
  return { drillIntoService, handleRefresh, handleDispatchLookup, handleDispatchIncident, handleNegotiateReply };
}
