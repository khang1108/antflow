import { CrossServicePaths } from '@/features/fleet/components/CrossServicePaths';
import { FleetTopologyCanvas } from '@/features/fleet/components/FleetTopologyCanvas';
import { FleetTrustGaps } from '@/features/fleet/components/FleetTrustGaps';
import { type InspectorSelection } from '@/features/fleet/components/GraphInspectorRail';
import { FleetNegotiation } from '@/features/fleet/coordination/FleetNegotiation';
import {
  type IncidentReplyDraft
} from '@/features/fleet/coordinationDrafts';
import { CveLookupForm } from '@/features/fleet/dispatch/CveLookupForm';
import { CveLookupToggle } from '@/features/fleet/dispatch/CveLookupToggle';
import { DispatchPlan } from '@/features/fleet/dispatch/DispatchPlan';
import {
  openRepoOnboardingModal
} from '@/features/repositories/repositories.utils';
import {
  type FleetIncident
} from '@/shared/api/fleetCoordinationApi';
import {
  type FleetDispatchPlanResponse,
  type FleetKnowledgeGraph,
  type SecurityGraphLens
} from '@/shared/api/fleetGraphApi';
import { Button } from '@/shared/ui/Button';
import { EmptyState } from '@/shared/ui/EmptyState';
import type { Edge, Node } from '@xyflow/react';
import {
  Network,
  Plus
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

interface FleetTopologyPanelProps {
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
  fleetLoading: boolean;
  fleet: FleetKnowledgeGraph | null;
  isOrgAdmin: boolean;
  showL1EdgeLabels: boolean;
  setShowL1EdgeLabels: Dispatch<SetStateAction<boolean>>;
  l1Nodes: Node[];
  l1Edges: Edge[];
  setSelection: Dispatch<SetStateAction<InspectorSelection | null>>;
  scheduleHoverFocus: (apply: () => void) => void;
  setHoveredL1EdgeId: Dispatch<SetStateAction<string | null>>;
  setHoveredL1NodeId: Dispatch<SetStateAction<string | null>>;
  clearHoverFocus: () => void;
  selection: InspectorSelection | null;
  incidents: FleetIncident[];
  replyDrafts: Record<string, IncidentReplyDraft>;
  handleNegotiateReply: (incident: FleetIncident) => Promise<void>;
  setReplyDrafts: Dispatch<SetStateAction<Record<string, IncidentReplyDraft>>>;
}

export function FleetTopologyPanel({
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
  fleetLoading,
  fleet,
  isOrgAdmin,
  showL1EdgeLabels,
  setShowL1EdgeLabels,
  l1Nodes,
  l1Edges,
  setSelection,
  scheduleHoverFocus,
  setHoveredL1EdgeId,
  setHoveredL1NodeId,
  clearHoverFocus,
  selection,
  incidents,
  replyDrafts,
  handleNegotiateReply,
  setReplyDrafts,
}: FleetTopologyPanelProps) {
  return (
    <>
      <CveLookupToggle
        appliedCve={appliedCve}
        setCveDrawerOpen={setCveDrawerOpen}
        cveDrawerOpen={cveDrawerOpen}
      />
      <CveLookupForm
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
      />

      {dispatchPlan && (
        <DispatchPlan
          dispatchPlan={dispatchPlan}
          drillIntoService={drillIntoService}
          dispatchBusy={dispatchBusy}
          handleDispatchIncident={handleDispatchIncident}
        />
      )}

      {fleetLoading ? (
        <div className="af-island flex h-[420px] items-center justify-center text-xs text-zinc-400">
          Scanning org-registered repositories deterministically (0 LLM tokens)…
        </div>
      ) : !fleet || fleet.services.length === 0 ? (
        <EmptyState
          icon={<Network className="h-5 w-5" />}
          title="No registered services found"
          description="Onboard your Git repositories via CI/CD pipeline.yaml to stitch the cross-service APIGraph & Universal CPG."
          action={
            <Button
              variant="primary"
              disabled={!isOrgAdmin}
              title={isOrgAdmin ? 'Onboard a repository' : 'org_admin required'}
              onClick={openRepoOnboardingModal}
            >
              <Plus className="h-3.5 w-3.5" />
              Add Repository
            </Button>
          }
        />
      ) : (
        <>
          <FleetTopologyCanvas
            showL1EdgeLabels={showL1EdgeLabels}
            setShowL1EdgeLabels={setShowL1EdgeLabels}
            l1Nodes={l1Nodes}
            l1Edges={l1Edges}
            fleet={fleet}
            setSelection={setSelection}
            scheduleHoverFocus={scheduleHoverFocus}
            setHoveredL1EdgeId={setHoveredL1EdgeId}
            setHoveredL1NodeId={setHoveredL1NodeId}
            clearHoverFocus={clearHoverFocus}
            drillIntoService={drillIntoService}
            selection={selection}
          />

          {(fleet.trustGaps?.length ?? 0) > 0 && (
            <FleetTrustGaps
              fleet={fleet}
            />
          )}

          <CrossServicePaths
            fleet={fleet}
          />

          {incidents.length > 0 && (
            <FleetNegotiation
              incidents={incidents}
              replyDrafts={replyDrafts}
              handleNegotiateReply={handleNegotiateReply}
              setReplyDrafts={setReplyDrafts}
            />
          )}
        </>
      )}
    </>
  );
}
