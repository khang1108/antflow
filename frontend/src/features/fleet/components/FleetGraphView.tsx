import { FleetGraphHeader } from '@/features/fleet/components/FleetGraphHeader';
import { FleetTopologyPanel } from '@/features/fleet/components/FleetTopologyPanel';
import { GraphHierarchy } from '@/features/fleet/components/GraphHierarchy';
import { ServiceGraphPanel } from '@/features/fleet/components/ServiceGraphPanel';
import { FleetGraphViewProps } from '@/features/fleet/model/fleetGraphViewProps';
import { InlineAlert } from '@/shared/ui/InlineAlert';

export function FleetGraphView({
  level,
  selectedTargetId,
  setLevel,
  setSelection,
  setRoute,
  refreshing,
  fleetLoading,
  l2Loading,
  handleRefresh,
  isOrgAdmin,
  incidentOverlayId,
  setIncidentOverlayId,
  error,
  appliedCve,
  setCveDrawerOpen,
  cveDrawerOpen,
  handleDispatchLookup,
  pkgQuery,
  setPkgQuery,
  symbolQuery,
  setSymbolQuery,
  queryBusy,
  dispatchPlan,
  setAppliedCve,
  setDispatchPlan,
  drillIntoService,
  dispatchBusy,
  handleDispatchIncident,
  fleet,
  showL1EdgeLabels,
  setShowL1EdgeLabels,
  l1Nodes,
  l1Edges,
  scheduleHoverFocus,
  setHoveredL1EdgeId,
  setHoveredL1NodeId,
  clearHoverFocus,
  selection,
  incidents,
  replyDrafts,
  handleNegotiateReply,
  setReplyDrafts,
  lens,
  setL2Loading,
  setLens,
  includeGuarded,
  setIncludeGuarded,
  l2Graph,
  l2Nodes,
  l2Edges,
  setHoveredL2EdgeId,
  setHoveredL2NodeId,
}: FleetGraphViewProps) {
  return (
    <div className="space-y-4">
      <FleetGraphHeader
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
      />

      {/* Breadcrumb + Incident Overlay Banner */}
      <GraphHierarchy
        setLevel={setLevel}
        setSelection={setSelection}
        level={level}
        selectedTargetId={selectedTargetId}
        incidentOverlayId={incidentOverlayId}
        setRoute={setRoute}
        setIncidentOverlayId={setIncidentOverlayId}
      />

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      {level === 'fleet' ? (
        <FleetTopologyPanel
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
          fleetLoading={fleetLoading}
          fleet={fleet}
          isOrgAdmin={isOrgAdmin}
          showL1EdgeLabels={showL1EdgeLabels}
          setShowL1EdgeLabels={setShowL1EdgeLabels}
          l1Nodes={l1Nodes}
          l1Edges={l1Edges}
          setSelection={setSelection}
          scheduleHoverFocus={scheduleHoverFocus}
          setHoveredL1EdgeId={setHoveredL1EdgeId}
          setHoveredL1NodeId={setHoveredL1NodeId}
          clearHoverFocus={clearHoverFocus}
          selection={selection}
          incidents={incidents}
          replyDrafts={replyDrafts}
          handleNegotiateReply={handleNegotiateReply}
          setReplyDrafts={setReplyDrafts}
        />
      ) : (
        <ServiceGraphPanel
          lens={lens}
          setSelection={setSelection}
          setL2Loading={setL2Loading}
          setLens={setLens}
          includeGuarded={includeGuarded}
          setIncludeGuarded={setIncludeGuarded}
          pkgQuery={pkgQuery}
          symbolQuery={symbolQuery}
          setPkgQuery={setPkgQuery}
          setSymbolQuery={setSymbolQuery}
          setAppliedCve={setAppliedCve}
          l2Graph={l2Graph}
          l2Loading={l2Loading}
          selectedTargetId={selectedTargetId}
          appliedCve={appliedCve}
          l2Nodes={l2Nodes}
          l2Edges={l2Edges}
          scheduleHoverFocus={scheduleHoverFocus}
          setHoveredL2EdgeId={setHoveredL2EdgeId}
          setHoveredL2NodeId={setHoveredL2NodeId}
          clearHoverFocus={clearHoverFocus}
          selection={selection}
          drillIntoService={drillIntoService}
        />
      )}
    </div>
  );
}
