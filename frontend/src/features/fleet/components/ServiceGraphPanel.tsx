import { type InspectorSelection } from '@/features/fleet/components/GraphInspectorRail';
import { LensToolbar } from '@/features/fleet/components/LensToolbar';
import { ServiceGraphCanvas } from '@/features/fleet/components/ServiceGraphCanvas';
import {
  type SecurityGraphLens,
  type TargetCodeGraphResponse
} from '@/shared/api/fleetGraphApi';
import { EmptyState } from '@/shared/ui/EmptyState';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import type { Edge, Node } from '@xyflow/react';
import {
  AlertTriangle,
  Network
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

interface ServiceGraphPanelProps {
  lens: SecurityGraphLens;
  setSelection: Dispatch<SetStateAction<InspectorSelection | null>>;
  setL2Loading: Dispatch<SetStateAction<boolean>>;
  setLens: Dispatch<SetStateAction<SecurityGraphLens>>;
  includeGuarded: boolean;
  setIncludeGuarded: Dispatch<SetStateAction<boolean>>;
  pkgQuery: string;
  symbolQuery: string;
  setPkgQuery: Dispatch<SetStateAction<string>>;
  setSymbolQuery: Dispatch<SetStateAction<string>>;
  setAppliedCve: Dispatch<SetStateAction<{ pkg: string; syms: string; }>>;
  l2Graph: TargetCodeGraphResponse | null;
  l2Loading: boolean;
  selectedTargetId: string | null;
  appliedCve: { pkg: string; syms: string; };
  l2Nodes: Node[];
  l2Edges: Edge[];
  scheduleHoverFocus: (apply: () => void) => void;
  setHoveredL2EdgeId: Dispatch<SetStateAction<string | null>>;
  setHoveredL2NodeId: Dispatch<SetStateAction<string | null>>;
  clearHoverFocus: () => void;
  selection: InspectorSelection | null;
  drillIntoService: (targetId: string, nextLens?: SecurityGraphLens) => void;
}

export function ServiceGraphPanel({
  lens,
  setSelection,
  setL2Loading,
  setLens,
  includeGuarded,
  setIncludeGuarded,
  pkgQuery,
  symbolQuery,
  setPkgQuery,
  setSymbolQuery,
  setAppliedCve,
  l2Graph,
  l2Loading,
  selectedTargetId,
  appliedCve,
  l2Nodes,
  l2Edges,
  scheduleHoverFocus,
  setHoveredL2EdgeId,
  setHoveredL2NodeId,
  clearHoverFocus,
  selection,
  drillIntoService,
}: ServiceGraphPanelProps) {
  return (
    <>
      <LensToolbar
        lens={lens}
        onChangeLens={(next) => {
          setSelection(null);
          setL2Loading(true);
          setLens(next);
        }}
        includeGuarded={includeGuarded}
        onToggleIncludeGuarded={() => {
          setL2Loading(true);
          setIncludeGuarded((v) => !v);
        }}
        pkgFilter={pkgQuery}
        symbolFilter={symbolQuery}
        onPkgFilterChange={setPkgQuery}
        onSymbolFilterChange={setSymbolQuery}
        onApplyCveFilter={() => {
          setL2Loading(true);
          setAppliedCve({ pkg: pkgQuery.trim(), syms: symbolQuery.trim() });
        }}
        graphStats={l2Graph?.stats ?? null}
      />

      {/* Honest State Banners */}
      {l2Graph?.truncated && (
        <InlineAlert tone="warning">
          Showing top {l2Graph.stats.shownNodes} of {l2Graph.stats.totalNodesInRepo} security-relevant
          nodes to keep the graph legible.
        </InlineAlert>
      )}
      {l2Graph?.language === 'other' && l2Graph.nodes.length === 0 && (
        <InlineAlert tone="info">
          UNSUPPORTED_RUNTIME: Deep AST graph extraction supports Node.js/TypeScript and Python targets.
        </InlineAlert>
      )}
      {l2Graph?.reachabilitySummary && (
        <div className="af-island flex flex-wrap items-center gap-2 px-4 py-2.5 font-mono text-xs text-zinc-300">
          <span>
            Package <strong className="text-zinc-100">{l2Graph.reachabilitySummary.package}</strong>:{' '}
            {l2Graph.reachabilitySummary.pathCount} reachable entrypoint path(s)
          </span>
          {l2Graph.reachabilitySummary.conservativeFallbackUsed && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-[0.76rem] text-amber-300">
              <AlertTriangle className="h-3 w-3" />
              Conservative Fallback · Ambiguous/Dynamic call handed off to Red Team AI
            </span>
          )}
        </div>
      )}

      {l2Loading && !l2Graph ? (
        <div className="af-island flex h-[500px] items-center justify-center text-xs text-zinc-400">
          Projecting {selectedTargetId} security graph ({lens})…
        </div>
      ) : l2Graph && l2Graph.nodes.length === 0 ? (
        <EmptyState
          icon={<Network className="h-5 w-5" />}
          title={`No matching nodes in '${lens}' lens`}
          description={
            lens === 'cve_reachability' && appliedCve.pkg
              ? `0 reachable paths detected for package '${appliedCve.pkg}'. Try switching to Attack Surface or clearing the symbol filter.`
              : 'No matching security entities exist in this lens for the selected target.'
          }
        />
      ) : (
        <ServiceGraphCanvas
          l2Nodes={l2Nodes}
          l2Edges={l2Edges}
          l2Graph={l2Graph}
          setSelection={setSelection}
          scheduleHoverFocus={scheduleHoverFocus}
          setHoveredL2EdgeId={setHoveredL2EdgeId}
          setHoveredL2NodeId={setHoveredL2NodeId}
          clearHoverFocus={clearHoverFocus}
          selection={selection}
          drillIntoService={drillIntoService}
        />
      )}
    </>
  );
}
