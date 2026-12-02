import { FleetGraphView } from '@/features/fleet/components/FleetGraphView';
import { useFleetGraphActions } from '@/features/fleet/hooks/useFleetGraphActions';
import { useGraphHover } from '@/features/fleet/hooks/useGraphHover';
import { useGraphViewNavigation } from '@/features/fleet/hooks/useGraphViewNavigation';
import { useGraphProjection } from '@/features/fleet/projection/useGraphProjection';
import {
  type FleetIncident
} from '@/shared/api/fleetCoordinationApi';
import {
  type FleetDispatchPlanResponse,
  type FleetKnowledgeGraph,
  type TargetCodeGraphResponse
} from '@/shared/api/fleetGraphApi';
import { useEffect, useRef, useState } from 'react';
import { type InspectorSelection } from './components/GraphInspectorRail';
import {
  type IncidentReplyDraft
} from './coordinationDrafts';

export function FleetGraphPage() {
  const {
    setSelectedTargetId,
    graphNavIntent,
    clearGraphNavIntent,
    setRoute,
    isOrgAdmin,
    level,
    setLevel,
    selectedTargetId,
    lens,
    setLens,
    incidentOverlayId,
    setIncidentOverlayId,
    includeGuarded,
    setIncludeGuarded,
   } = useGraphViewNavigation();
  const [fleet, setFleet] = useState<FleetKnowledgeGraph | null>(null);
  const [showL1EdgeLabels, setShowL1EdgeLabels] = useState(false);
  const [hoveredL1NodeId, setHoveredL1NodeId] = useState<string | null>(null);
  const [hoveredL1EdgeId, setHoveredL1EdgeId] = useState<string | null>(null);
  const [hoveredL2NodeId, setHoveredL2NodeId] = useState<string | null>(null);
  const [hoveredL2EdgeId, setHoveredL2EdgeId] = useState<string | null>(null);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { scheduleHoverFocus, clearHoverFocus } = useGraphHover({
    hoverTimerRef,
    setHoveredL1NodeId,
    setHoveredL1EdgeId,
    setHoveredL2NodeId,
    setHoveredL2EdgeId,
  });
  const [fleetLoading, setFleetLoading] = useState(true);
  const [l2Graph, setL2Graph] = useState<TargetCodeGraphResponse | null>(null);
  const [l2Loading, setL2Loading] = useState(
    () => graphNavIntent?.level === 'service' && Boolean(graphNavIntent.targetId),
  );

  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [pkgQuery, setPkgQuery] = useState(() => graphNavIntent?.cvePackage ?? '');
  const [symbolQuery, setSymbolQuery] = useState(() => graphNavIntent?.cveSymbol ?? '');
  const [appliedCve, setAppliedCve] = useState<{ pkg: string; syms: string }>(() => ({
    pkg: graphNavIntent?.cvePackage ?? '',
    syms: graphNavIntent?.cveSymbol ?? '',
  }));
  const [dispatchPlan, setDispatchPlan] = useState<FleetDispatchPlanResponse | null>(null);
  const [queryBusy, setQueryBusy] = useState(false);
  const [selection, setSelection] = useState<InspectorSelection | null>(null);

  const [incidents, setIncidents] = useState<FleetIncident[]>([]);
  const [dispatchBusy, setDispatchBusy] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, IncidentReplyDraft>>({});
  const [cveDrawerOpen, setCveDrawerOpen] = useState(() =>
    Boolean(graphNavIntent?.cvePackage || graphNavIntent?.cveSymbol),
  );

  useEffect(() => {
    if(graphNavIntent) {
      clearGraphNavIntent();
    }
  }, [graphNavIntent, clearGraphNavIntent]);

  const { drillIntoService, handleRefresh, handleDispatchLookup, handleDispatchIncident, handleNegotiateReply } = useFleetGraphActions({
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
  });
  const { l1Nodes, l1Edges, l2Nodes, l2Edges } = useGraphProjection({
    dispatchPlan,
    fleet,
    selection,
    hoveredL1NodeId,
    hoveredL1EdgeId,
    drillIntoService,
    showL1EdgeLabels,
    l2Graph,
    hoveredL2NodeId,
    hoveredL2EdgeId,
    lens,
    includeGuarded,
  });
  return (
    <FleetGraphView
      level={level}
      selectedTargetId={selectedTargetId}
      setLevel={setLevel}
      setSelection={setSelection}
      setRoute={setRoute}
      refreshing={refreshing}
      fleetLoading={fleetLoading}
      l2Loading={l2Loading}
      handleRefresh={handleRefresh}
      isOrgAdmin={isOrgAdmin}
      incidentOverlayId={incidentOverlayId}
      setIncidentOverlayId={setIncidentOverlayId}
      error={error}
      appliedCve={appliedCve}
      setCveDrawerOpen={setCveDrawerOpen}
      cveDrawerOpen={cveDrawerOpen}
      handleDispatchLookup={handleDispatchLookup}
      pkgQuery={pkgQuery}
      setPkgQuery={setPkgQuery}
      symbolQuery={symbolQuery}
      setSymbolQuery={setSymbolQuery}
      queryBusy={queryBusy}
      dispatchPlan={dispatchPlan}
      setAppliedCve={setAppliedCve}
      setDispatchPlan={setDispatchPlan}
      drillIntoService={drillIntoService}
      dispatchBusy={dispatchBusy}
      handleDispatchIncident={handleDispatchIncident}
      fleet={fleet}
      showL1EdgeLabels={showL1EdgeLabels}
      setShowL1EdgeLabels={setShowL1EdgeLabels}
      l1Nodes={l1Nodes}
      l1Edges={l1Edges}
      scheduleHoverFocus={scheduleHoverFocus}
      setHoveredL1EdgeId={setHoveredL1EdgeId}
      setHoveredL1NodeId={setHoveredL1NodeId}
      clearHoverFocus={clearHoverFocus}
      selection={selection}
      incidents={incidents}
      replyDrafts={replyDrafts}
      handleNegotiateReply={handleNegotiateReply}
      setReplyDrafts={setReplyDrafts}
      lens={lens}
      setL2Loading={setL2Loading}
      setLens={setLens}
      includeGuarded={includeGuarded}
      setIncludeGuarded={setIncludeGuarded}
      l2Graph={l2Graph}
      l2Nodes={l2Nodes}
      l2Edges={l2Edges}
      setHoveredL2EdgeId={setHoveredL2EdgeId}
      setHoveredL2NodeId={setHoveredL2NodeId}
    />
  );
}
