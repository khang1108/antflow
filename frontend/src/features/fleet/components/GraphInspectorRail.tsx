import { FleetServiceDetails } from '@/features/fleet/inspector/FleetServiceDetails';
import { InspectorSelectionKind } from '@/features/fleet/inspector/InspectorSelectionKind';
import { RedactedCodePeek } from '@/features/fleet/inspector/RedactedCodePeek';
import { ServiceNodeDetails } from '@/features/fleet/inspector/ServiceNodeDetails';
import {
  fleetGraphApi,
  type TargetCodeSnippetResponse,
} from '@/shared/api/fleetGraphApi';
import { X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  deriveSnippetRequest,
  type InspectorSelection,
  type SnippetRequest,
} from './snippetRequest';

export type { InspectorSelection } from './snippetRequest';

interface GraphInspectorRailProps {
  selection: InspectorSelection | null;
  onClose: () => void;
  onInspectL2?: (targetId: string) => void;
  onJumpToPeer?: (peerId: string) => void;
}

export function GraphInspectorRail({
  selection,
  onClose,
  onInspectL2,
  onJumpToPeer,
}: GraphInspectorRailProps) {
  const [snippetState, setSnippetState] = useState<{
    key: string;
    snippet: TargetCodeSnippetResponse | null;
    error: string | null;
  } | null>(null);

  const rawSnippet = useMemo(() => deriveSnippetRequest(selection), [selection]);
  const reqKey = rawSnippet?.key ?? null;
  const reqTargetId = rawSnippet?.targetId ?? null;
  const reqRelativePath = rawSnippet?.relativePath ?? null;
  const reqLine = rawSnippet?.line ?? null;

  const snippetRequest = useMemo<SnippetRequest | null>(() => {
    if(!reqKey || !reqTargetId || !reqRelativePath || reqLine === null) return null;
    return {
      key: reqKey,
      targetId: reqTargetId,
      relativePath: reqRelativePath,
      line: reqLine,
    };
  }, [reqKey, reqTargetId, reqRelativePath, reqLine]);

  useEffect(() => {
    if(!snippetRequest) return;
    let cancelled = false;
    fleetGraphApi
      .getTargetCodeSnippet(snippetRequest.targetId, {
        relativePath: snippetRequest.relativePath,
        line: snippetRequest.line,
        contextLines: 8,
      })
      .then((snippet) => {
        if(!cancelled) {
          setSnippetState({ key: snippetRequest.key, snippet, error: null });
        }
      })
      .catch((err: unknown) => {
        if(!cancelled) {
          setSnippetState({
            key: snippetRequest.key,
            snippet: null,
            error: err instanceof Error ? err.message : 'Unable to load code peek',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [snippetRequest]);

  if(!selection) return null;

  const activeSnippet =
    snippetRequest && snippetState?.key === snippetRequest.key ? snippetState.snippet : null;
  const activeSnippetError =
    snippetRequest && snippetState?.key === snippetRequest.key ? snippetState.error : null;
  const loadingSnippet =
    Boolean(snippetRequest) && snippetState?.key !== snippetRequest?.key;

  return (
    <aside
      data-testid="graph-inspector-rail"
      className="flex h-full w-full shrink-0 flex-col border-t border-dashed border-[var(--border-subtle-strong)] bg-[#121217]/95 lg:w-[360px] lg:border-t-0 lg:border-l"
    >
      <div className="flex items-center justify-between border-b border-dashed border-[var(--border-subtle-strong)] px-4 py-3.5">
        <div className="min-w-0">
          <div className="font-mono text-[0.72rem] font-semibold tracking-wider text-zinc-400 uppercase">
            <InspectorSelectionKind
              selection={selection}
            />
          </div>
          <div className="mt-0.5 truncate font-mono text-xs font-semibold text-zinc-100">
            {selection.kind === 'fleet_service'
              ? selection.service.targetId
              : selection.kind === 'l2_node'
                ? selection.node.label
                : `${selection.edge.source} → ${selection.edge.target}`}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector"
          className="grid h-8 w-8 place-items-center rounded-full border border-[var(--border-input)] bg-[#18181f] text-zinc-400 transition-colors hover:border-zinc-600 hover:text-zinc-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
        <FleetServiceDetails
          selection={selection}
          onInspectL2={onInspectL2}
        />

        <ServiceNodeDetails
          selection={selection}
          onJumpToPeer={onJumpToPeer}
        />

        {selection.kind === 'l2_edge' && (
          <dl className="af-subcard space-y-2 p-3.5 font-mono text-[0.76rem]">
            <div className="flex justify-between gap-2">
              <dt className="text-zinc-400">Relation</dt>
              <dd className="text-zinc-100">{selection.edge.relation}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-zinc-400">Confidence</dt>
              <dd
                className={
                  selection.edge.confidence === 'EXTRACTED' ? 'text-emerald-400' : 'text-amber-400'
                }
              >
                {selection.edge.confidence}
              </dd>
            </div>
            {selection.edge.location && (
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-400">Call Site</dt>
                <dd className="truncate text-zinc-200">{selection.edge.location}</dd>
              </div>
            )}
          </dl>
        )}

        <RedactedCodePeek
          snippetRequest={snippetRequest}
          loadingSnippet={loadingSnippet}
          activeSnippetError={activeSnippetError}
          activeSnippet={activeSnippet}
        />
      </div>
    </aside>
  );
}
