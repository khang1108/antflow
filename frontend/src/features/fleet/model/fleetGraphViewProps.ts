import { type InspectorSelection } from '@/features/fleet/components/GraphInspectorRail';
import {
  type IncidentReplyDraft
} from '@/features/fleet/coordinationDrafts';
import {
  type FleetIncident
} from '@/shared/api/fleetCoordinationApi';
import {
  type FleetDispatchPlanResponse,
  type FleetKnowledgeGraph,
  type SecurityGraphLens,
  type TargetCodeGraphResponse
} from '@/shared/api/fleetGraphApi';
import type { AppRoute } from '@/store/useAppStore';
import type { Edge, Node } from '@xyflow/react';
import type { Dispatch, SetStateAction } from 'react';

export interface FleetGraphViewProps {
  level: "fleet" | "service";
  selectedTargetId: string | null;
  setLevel: Dispatch<SetStateAction<"fleet" | "service">>;
  setSelection: Dispatch<SetStateAction<InspectorSelection | null>>;
  setRoute: (route: AppRoute) => void;
  refreshing: boolean;
  fleetLoading: boolean;
  l2Loading: boolean;
  handleRefresh: () => Promise<void>;
  isOrgAdmin: boolean;
  incidentOverlayId: string | null;
  setIncidentOverlayId: Dispatch<SetStateAction<string | null>>;
  error: string | null;
  appliedCve: { pkg: string; syms: string; };
  setCveDrawerOpen: Dispatch<SetStateAction<boolean>>;
  cveDrawerOpen: boolean;
  handleDispatchLookup: (e: React.FormEvent) => Promise<void>;
  pkgQuery: string;
  setPkgQuery: Dispatch<SetStateAction<string>>;
  symbolQuery: string;
  setSymbolQuery: Dispatch<SetStateAction<string>>;
  queryBusy: boolean;
  dispatchPlan: FleetDispatchPlanResponse | null;
  setAppliedCve: Dispatch<SetStateAction<{ pkg: string; syms: string; }>>;
  setDispatchPlan: Dispatch<SetStateAction<FleetDispatchPlanResponse | null>>;
  drillIntoService: (targetId: string, nextLens?: SecurityGraphLens) => void;
  dispatchBusy: boolean;
  handleDispatchIncident: () => Promise<void>;
  fleet: FleetKnowledgeGraph | null;
  showL1EdgeLabels: boolean;
  setShowL1EdgeLabels: Dispatch<SetStateAction<boolean>>;
  l1Nodes: Node[];
  l1Edges: Edge[];
  scheduleHoverFocus: (apply: () => void) => void;
  setHoveredL1EdgeId: Dispatch<SetStateAction<string | null>>;
  setHoveredL1NodeId: Dispatch<SetStateAction<string | null>>;
  clearHoverFocus: () => void;
  selection: InspectorSelection | null;
  incidents: FleetIncident[];
  replyDrafts: Record<string, IncidentReplyDraft>;
  handleNegotiateReply: (incident: FleetIncident) => Promise<void>;
  setReplyDrafts: Dispatch<SetStateAction<Record<string, IncidentReplyDraft>>>;
  lens: SecurityGraphLens;
  setL2Loading: Dispatch<SetStateAction<boolean>>;
  setLens: Dispatch<SetStateAction<SecurityGraphLens>>;
  includeGuarded: boolean;
  setIncludeGuarded: Dispatch<SetStateAction<boolean>>;
  l2Graph: TargetCodeGraphResponse | null;
  l2Nodes: Node[];
  l2Edges: Edge[];
  setHoveredL2EdgeId: Dispatch<SetStateAction<string | null>>;
  setHoveredL2NodeId: Dispatch<SetStateAction<string | null>>;
}
