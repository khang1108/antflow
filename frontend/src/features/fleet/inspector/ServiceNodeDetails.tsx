import type { InspectorSelection } from '@/features/fleet/components/snippetRequest';
import { Button } from '@/shared/ui/Button';
import { ArrowRight } from 'lucide-react';

interface ServiceNodeDetailsProps {
  selection: InspectorSelection;
  onJumpToPeer: ((peerId: string) => void) | undefined;
}

export function ServiceNodeDetails({
  selection,
  onJumpToPeer,
}: ServiceNodeDetailsProps) {
  return (
    <>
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
    </>
  );
}
