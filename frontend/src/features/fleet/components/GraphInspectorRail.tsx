import { useEffect, useState } from 'react';
import { ArrowRight, Code2, Lock, X } from 'lucide-react';
import {
  fleetGraphApi,
  type CrossServiceLink,
  type FleetServiceSummary,
  type ProjectedGraphEdge,
  type ProjectedGraphNode,
  type TargetCodeSnippetResponse,
} from '@/shared/api/fleetGraphApi';
import { Button } from '@/shared/ui/Button';

export type InspectorSelection =
  | { kind: 'fleet_service'; service: FleetServiceSummary; relatedLinks: CrossServiceLink[] }
  | { kind: 'l2_node'; targetId: string; node: ProjectedGraphNode }
  | { kind: 'l2_edge'; targetId: string; edge: ProjectedGraphEdge };

interface GraphInspectorRailProps {
  selection: InspectorSelection | null;
  onClose: () => void;
  onInspectL2?: (targetId: string) => void;
  onJumpToPeer?: (peerId: string) => void;
}

function parseLocation(loc?: string): { relativePath: string; line: number } | null {
  if (!loc) return null;
  const idx = loc.lastIndexOf(':');
  if (idx <= 0) return null;
  const relativePath = loc.slice(0, idx);
  const line = Number(loc.slice(idx + 1));
  if (!relativePath || !Number.isFinite(line) || line < 1) return null;
  return { relativePath, line };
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

  const snippetRequest = (() => {
    if (!selection) return null;
    if (selection.kind === 'l2_node' && selection.node.line > 0 && selection.node.sourceFile) {
      return {
        key: `${selection.targetId}:${selection.node.sourceFile}:${selection.node.line}`,
        targetId: selection.targetId,
        relativePath: selection.node.sourceFile,
        line: selection.node.line,
      };
    }
    if (selection.kind === 'l2_edge') {
      const loc = parseLocation(selection.edge.location);
      if (loc) {
        return {
          key: `${selection.targetId}:${loc.relativePath}:${loc.line}`,
          targetId: selection.targetId,
          relativePath: loc.relativePath,
          line: loc.line,
        };
      }
    }
    return null;
  })();

  useEffect(() => {
    if (!snippetRequest) return;
    let cancelled = false;
    fleetGraphApi
      .getTargetCodeSnippet(snippetRequest.targetId, {
        relativePath: snippetRequest.relativePath,
        line: snippetRequest.line,
        contextLines: 8,
      })
      .then((snippet) => {
        if (!cancelled) {
          setSnippetState({ key: snippetRequest.key, snippet, error: null });
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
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

  if (!selection) return null;

  const activeSnippet =
    snippetRequest && snippetState?.key === snippetRequest.key ? snippetState.snippet : null;
  const activeSnippetError =
    snippetRequest && snippetState?.key === snippetRequest.key ? snippetState.error : null;
  const loadingSnippet =
    Boolean(snippetRequest) && snippetState?.key !== snippetRequest?.key;

  return (
    <aside
      data-testid="graph-inspector-rail"
      className="flex h-full w-full shrink-0 flex-col border-t border-zinc-800 bg-[#111114] lg:w-[360px] lg:border-t-0 lg:border-l"
    >
      <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
        <div className="min-w-0">
          <div className="font-mono text-[10px] font-semibold tracking-wider text-zinc-500 uppercase">
            {selection.kind === 'fleet_service'
              ? 'Service Node (L1)'
              : selection.kind === 'l2_node'
                ? `${selection.node.kind} (L2)`
                : `Edge · ${selection.edge.relation}`}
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
          className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
        {selection.kind === 'fleet_service' && (
          <>
            <dl className="grid grid-cols-2 gap-2 rounded border border-zinc-800 bg-[#09090b] p-3 font-mono text-[11px]">
              <div>
                <dt className="text-zinc-500">Files</dt>
                <dd className="text-zinc-100 tabular-nums">{selection.service.files}</dd>
              </div>
              <div>
                <dt className="text-zinc-500">Entrypoints</dt>
                <dd className="text-zinc-100 tabular-nums">{selection.service.entrypoints}</dd>
              </div>
              <div>
                <dt className="text-zinc-500">Sinks</dt>
                <dd className="text-zinc-100 tabular-nums">{selection.service.sinks}</dd>
              </div>
              <div>
                <dt className="text-zinc-500">External Calls</dt>
                <dd className="text-zinc-100 tabular-nums">{selection.service.externalCalls}</dd>
              </div>
            </dl>

            {onInspectL2 && (
              <Button
                variant="primary"
                className="w-full"
                onClick={() => onInspectL2(selection.service.targetId)}
              >
                Inspect Service Graph (L2)
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            )}

            <div className="space-y-2">
              <div className="font-mono text-[10px] font-semibold tracking-wider text-zinc-500 uppercase">
                Connected Peer Channels ({selection.relatedLinks.length})
              </div>
              {selection.relatedLinks.length === 0 ? (
                <p className="text-zinc-500">No cross-service channels stitched for this target.</p>
              ) : (
                <ul className="space-y-1.5 font-mono text-[11px]">
                  {selection.relatedLinks.map((l, idx) => (
                    <li
                      key={`${l.producerServiceId}-${l.consumerServiceId}-${idx}`}
                      className="rounded border border-zinc-800 bg-[#09090b] px-2.5 py-1.5 text-zinc-300"
                    >
                      <div>
                        {l.producerServiceId} → {l.consumerServiceId}
                      </div>
                      <div className="text-[10px] text-[#fb923c]">
                        {l.protocol}:{l.channelName} ({l.source})
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}

        {selection.kind === 'l2_node' && (
          <>
            <dl className="space-y-2 rounded border border-zinc-800 bg-[#09090b] p-3 font-mono text-[11px]">
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Location</dt>
                <dd className="truncate text-zinc-200">
                  {selection.node.sourceFile}:{selection.node.line}
                </dd>
              </div>
              {selection.node.metadata?.sinkCategory && (
                <div className="flex justify-between gap-2">
                  <dt className="text-zinc-500">Sink Category</dt>
                  <dd className="text-rose-400">{selection.node.metadata.sinkCategory}</dd>
                </div>
              )}
              {selection.node.guarded !== undefined && (
                <div className="flex justify-between gap-2">
                  <dt className="text-zinc-500">Code Guard</dt>
                  <dd className={selection.node.guarded ? 'text-emerald-400' : 'text-amber-400'}>
                    {selection.node.guarded ? 'GUARDED_BY present' : 'Unguarded'}
                  </dd>
                </div>
              )}
              {selection.node.shieldStatus && selection.node.shieldStatus !== 'none' && (
                <div className="flex justify-between gap-2">
                  <dt className="text-zinc-500">Shield Gateway</dt>
                  <dd className="text-emerald-400">{selection.node.shieldStatus}</dd>
                </div>
              )}
              {selection.node.inDiffBlastRadius && (
                <div className="flex justify-between gap-2">
                  <dt className="text-zinc-500">Blast Radius</dt>
                  <dd className="text-amber-400">Impacted by patch/finding</dd>
                </div>
              )}
            </dl>

            {selection.node.peerServiceId && onJumpToPeer && (
              <Button
                variant="secondary"
                className="w-full"
                onClick={() => onJumpToPeer(selection.node.peerServiceId!)}
              >
                Jump to {selection.node.peerServiceId}
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            )}
          </>
        )}

        {selection.kind === 'l2_edge' && (
          <dl className="space-y-2 rounded border border-zinc-800 bg-[#09090b] p-3 font-mono text-[11px]">
            <div className="flex justify-between gap-2">
              <dt className="text-zinc-500">Relation</dt>
              <dd className="text-zinc-100">{selection.edge.relation}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-zinc-500">Confidence</dt>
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
                <dt className="text-zinc-500">Call Site</dt>
                <dd className="truncate text-zinc-200">{selection.edge.location}</dd>
              </div>
            )}
          </dl>
        )}

        {snippetRequest && (
          <div className="space-y-2" data-testid="redacted-code-peek">
            <div className="flex items-center justify-between font-mono text-[10px] font-semibold tracking-wider text-zinc-500 uppercase">
              <span className="inline-flex items-center gap-1">
                <Code2 className="h-3.5 w-3.5" />
                Redacted Read-Only Peek
              </span>
              <span className="inline-flex items-center gap-1 text-zinc-500">
                <Lock className="h-3 w-3" />
                ≤ 25 lines
              </span>
            </div>

            {loadingSnippet ? (
              <div className="rounded border border-zinc-800 bg-[#09090b] p-3 font-mono text-[11px] text-zinc-500">
                Loading contained source slice…
              </div>
            ) : activeSnippetError ? (
              <div className="rounded border border-rose-500/30 bg-rose-500/10 p-3 text-[11px] text-rose-300">
                {activeSnippetError}
              </div>
            ) : activeSnippet ? (
              <div className="overflow-x-auto rounded border border-zinc-800 bg-[#09090b] py-2 font-mono text-[11px]">
                {activeSnippet.lines.map((ln) => {
                  const isFocus = ln.lineNumber === activeSnippet.focusLine;
                  return (
                    <div
                      key={ln.lineNumber}
                      className={`flex gap-3 px-3 py-0.5 leading-5 ${
                        isFocus ? 'bg-[#fb923c]/15 text-zinc-100' : 'text-zinc-400'
                      }`}
                    >
                      <span className="w-8 shrink-0 text-right text-zinc-600 select-none tabular-nums">
                        {ln.lineNumber}
                      </span>
                      <span className="whitespace-pre">{ln.text || ' '}</span>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        )}
      </div>
    </aside>
  );
}
