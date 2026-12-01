import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Code2, Lock, X } from 'lucide-react';
import {
  fleetGraphApi,
  type TargetCodeSnippetResponse,
} from '@/shared/api/fleetGraphApi';
import { Button } from '@/shared/ui/Button';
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
    if (!reqKey || !reqTargetId || !reqRelativePath || reqLine === null) return null;
    return {
      key: reqKey,
      targetId: reqTargetId,
      relativePath: reqRelativePath,
      line: reqLine,
    };
  }, [reqKey, reqTargetId, reqRelativePath, reqLine]);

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
      className="flex h-full w-full shrink-0 flex-col border-t border-dashed border-[var(--border-subtle-strong)] bg-[#121217]/95 lg:w-[360px] lg:border-t-0 lg:border-l"
    >
      <div className="flex items-center justify-between border-b border-dashed border-[var(--border-subtle-strong)] px-4 py-3.5">
        <div className="min-w-0">
          <div className="font-mono text-[0.72rem] font-semibold tracking-wider text-zinc-400 uppercase">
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
          className="grid h-8 w-8 place-items-center rounded-full border border-[var(--border-input)] bg-[#18181f] text-zinc-400 transition-colors hover:border-zinc-600 hover:text-zinc-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
        {selection.kind === 'fleet_service' && (
          <>
            <dl className="af-subcard grid grid-cols-2 gap-3 p-3.5 font-mono text-[0.76rem]">
              <div>
                <dt className="text-zinc-400">Files</dt>
                <dd className="text-zinc-100 tabular-nums">{selection.service.files}</dd>
              </div>
              <div>
                <dt className="text-zinc-400">Entrypoints</dt>
                <dd className="text-zinc-100 tabular-nums">{selection.service.entrypoints}</dd>
              </div>
              <div>
                <dt className="text-zinc-400">Sinks</dt>
                <dd className="text-zinc-100 tabular-nums">{selection.service.sinks}</dd>
              </div>
              <div>
                <dt className="text-zinc-400">External Calls</dt>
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
              <div className="font-mono text-[0.72rem] font-semibold tracking-wider text-zinc-400 uppercase">
                Connected Peer Channels ({selection.relatedLinks.length})
              </div>
              {selection.relatedLinks.length === 0 ? (
                <p className="text-zinc-400">No cross-service channels stitched for this target.</p>
              ) : (
                <ul className="space-y-1.5 font-mono text-[0.76rem]">
                  {selection.relatedLinks.map((l, idx) => {
                    const fwdHeaders = l.forwardedIdentityHeaders ?? [];
                    const fwdFields = l.forwardedIdentityFields ?? [];
                    return (
                      <li
                        key={`${l.producerServiceId}-${l.consumerServiceId}-${idx}`}
                        className="af-subcard space-y-1 px-3 py-2 text-zinc-300"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span>
                            {l.producerServiceId} → {l.consumerServiceId}
                          </span>
                          {l.trustGap && (
                            <span className="rounded-full border border-rose-400/35 bg-rose-500/15 px-2 py-0.5 text-[0.68rem] font-semibold text-rose-300">
                              TRUST GAP
                            </span>
                          )}
                        </div>
                        <div className="text-[0.72rem] text-[#fb923c]">
                          {l.protocol}:{l.channelName} ({l.source})
                        </div>
                        {(fwdHeaders.length > 0 || fwdFields.length > 0) && (
                          <div className="flex flex-wrap gap-1 pt-0.5 text-[0.68rem]">
                            {fwdHeaders.map((h) => (
                              <span
                                key={`hdr-${h}`}
                                className="rounded-full border border-rose-400/25 bg-rose-400/10 px-2 py-0.5 text-rose-200"
                              >
                                {h}
                              </span>
                            ))}
                            {fwdFields.map((f) => (
                              <span
                                key={`fld-${f}`}
                                className="rounded-full border border-amber-400/25 bg-amber-400/10 px-2 py-0.5 text-amber-200"
                              >
                                {f}
                              </span>
                            ))}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </>
        )}

        {selection.kind === 'l2_node' && (
          <>
            <dl className="af-subcard space-y-2 p-3.5 font-mono text-[0.76rem]">
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-400">Location</dt>
                <dd className="truncate text-zinc-200">
                  {selection.node.sourceFile}:{selection.node.line}
                </dd>
              </div>
              {selection.node.metadata?.sinkCategory && (
                <div className="flex justify-between gap-2">
                  <dt className="text-zinc-400">Sink Category</dt>
                  <dd className="text-rose-400">{selection.node.metadata.sinkCategory}</dd>
                </div>
              )}
              {selection.node.guarded !== undefined && (
                <div className="flex justify-between gap-2">
                  <dt className="text-zinc-400">Code Guard</dt>
                  <dd className={selection.node.guarded ? 'text-emerald-400' : 'text-amber-400'}>
                    {selection.node.guarded ? 'GUARDED_BY present' : 'Unguarded'}
                  </dd>
                </div>
              )}
              {selection.node.shieldStatus && selection.node.shieldStatus !== 'none' && (
                <div className="flex justify-between gap-2">
                  <dt className="text-zinc-400">Shield Gateway</dt>
                  <dd className="text-emerald-400">{selection.node.shieldStatus}</dd>
                </div>
              )}
              {selection.node.inDiffBlastRadius && (
                <div className="flex justify-between gap-2">
                  <dt className="text-zinc-400">Blast Radius</dt>
                  <dd className="text-amber-400">Impacted by patch/finding</dd>
                </div>
              )}
            </dl>

            {(selection.node.metadata?.txScoped ||
              selection.node.metadata?.hasAwaitBetweenReadAndWrite) && (
              <div className="flex flex-wrap gap-1.5 font-mono text-[0.68rem]">
                {selection.node.metadata?.txScoped && (
                  <span className="rounded-full border border-emerald-400/35 bg-emerald-500/12 px-2.5 py-0.5 font-semibold text-emerald-300">
                    TX SCOPED
                  </span>
                )}
                {selection.node.metadata?.hasAwaitBetweenReadAndWrite && (
                  <span className="rounded-full border border-rose-400/35 bg-rose-500/15 px-2.5 py-0.5 font-semibold text-rose-300">
                    TOCTOU AWAIT
                  </span>
                )}
              </div>
            )}

            {(selection.node.metadata?.ioEffects?.length ?? 0) > 0 && (
              <div className="space-y-1.5">
                <div className="font-mono text-[0.72rem] font-semibold tracking-wider text-zinc-400 uppercase">
                  I/O Effects
                </div>
                <div className="flex flex-wrap gap-1.5 font-mono text-[0.7rem]">
                  {selection.node.metadata!.ioEffects!.map((eff, idx) => {
                    const label =
                      typeof eff === 'string'
                        ? eff
                        : `${eff.kind}${eff.target ? `:${eff.target}` : ''}${eff.line ? `:${eff.line}` : ''}`;
                    return (
                      <span
                        key={`${label}-${idx}`}
                        className="rounded-full border border-[#2c2c35] bg-[#18181f] px-2.5 py-0.5 text-zinc-200"
                      >
                        {label}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}

            {(selection.node.kind === 'entry_http' ||
              selection.node.metadata?.inputSchemaName ||
              (selection.node.metadata?.inputSchemaFields?.length ?? 0) > 0) &&
              (selection.node.metadata?.inputSchemaName ||
                (selection.node.metadata?.inputSchemaFields?.length ?? 0) > 0) && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 font-mono text-[0.72rem] font-semibold tracking-wider text-zinc-400 uppercase">
                    <span>Input Schema</span>
                    {selection.node.metadata?.inputSchemaName && (
                      <span className="truncate font-semibold text-zinc-300 normal-case">
                        {selection.node.metadata.inputSchemaName}
                      </span>
                    )}
                  </div>
                  {(selection.node.metadata?.inputSchemaFields?.length ?? 0) > 0 && (
                    <div className="flex flex-wrap gap-1.5 font-mono text-[0.7rem]">
                      {selection.node.metadata!.inputSchemaFields!.map((field, idx) => {
                        const loc = field.location ?? field.source;
                        return (
                          <span
                            key={`${field.name}-${idx}`}
                            className="rounded-full border border-[#2c2c35] bg-[#18181f] px-2.5 py-0.5 text-zinc-200"
                          >
                            {field.name}
                            {field.type ? `: ${field.type}` : ''}
                            {loc ? ` (${loc})` : ''}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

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

        {snippetRequest && (
          <div className="space-y-2" data-testid="redacted-code-peek">
            <div className="flex items-center justify-between font-mono text-[0.72rem] font-semibold tracking-wider text-zinc-400 uppercase">
              <span className="inline-flex items-center gap-1">
                <Code2 className="h-3.5 w-3.5" />
                Redacted Read-Only Peek
              </span>
              <span className="inline-flex items-center gap-1 text-zinc-400">
                <Lock className="h-3 w-3" />
                ≤ 25 lines
              </span>
            </div>

            {loadingSnippet ? (
              <div className="af-subcard p-3 font-mono text-[0.76rem] text-zinc-400">
                Loading contained source slice…
              </div>
            ) : activeSnippetError ? (
              <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-[0.76rem] text-rose-300">
                {activeSnippetError}
              </div>
            ) : activeSnippet ? (
              <div className="af-subcard overflow-x-auto py-2 font-mono text-[0.76rem]">
                {activeSnippet.lines.map((ln) => {
                  const isFocus = ln.lineNumber === activeSnippet.focusLine;
                  return (
                    <div
                      key={ln.lineNumber}
                      className={`flex gap-3 px-3 py-0.5 leading-5 ${
                        isFocus ? 'bg-[#fb923c]/15 text-zinc-100' : 'text-zinc-400'
                      }`}
                    >
                      <span className="w-8 shrink-0 text-right text-zinc-400 select-none tabular-nums">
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
