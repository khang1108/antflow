import { Handle, Position, type NodeProps } from '@xyflow/react';
import { ArrowRight, Network } from 'lucide-react';
import type { ProjectedGraphNode } from '@/shared/api/fleetGraphApi';

export interface ChannelBridgeNodeData extends Record<string, unknown> {
  entity: ProjectedGraphNode;
  isSelected: boolean;
  onJumpToPeer: (peerTargetId: string) => void;
}

export function ChannelBridgeNode({ data }: NodeProps) {
  const { entity, isSelected, onJumpToPeer } = data as ChannelBridgeNodeData;
  const proto = entity.metadata?.channelProtocol?.toUpperCase() ?? 'CHANNEL';
  const name = entity.metadata?.channelName ?? entity.label;
  const peer = entity.peerServiceId;

  return (
    <div
      data-testid="kg-node-channel"
      className={`w-[244px] rounded-2xl border border-dashed border-[#fb923c]/70 bg-[#17171d] px-3.5 py-2.5 text-left shadow-md ${
        isSelected ? 'ring-2 ring-zinc-200' : ''
      }`}
    >
      <Handle type="target" position={Position.Left} className="!h-2 !w-2 !border-[#fb923c] !bg-[#fb923c]" />
      <Handle type="source" position={Position.Right} className="!h-2 !w-2 !border-[#fb923c] !bg-[#fb923c]" />

      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold uppercase tracking-wide text-[#fb923c]">
          <Network className="h-3 w-3" />
          {proto}
        </span>
        {peer && (
          <span className="truncate font-mono text-[10px] text-zinc-400">
            → {peer}
          </span>
        )}
      </div>

      <div className="mt-1 truncate font-mono text-[11px] font-medium text-zinc-100" title={name}>
        {name}
      </div>

      {peer ? (
        <button
          type="button"
          data-testid={`jump-peer-${peer}`}
          onClick={(e) => {
            e.stopPropagation();
            onJumpToPeer(peer);
          }}
          className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-zinc-700 bg-[#0d0d11] px-2.5 py-0.5 font-mono text-[10px] text-[#fb923c] hover:border-[#fb923c]"
        >
          Jump to {peer}
          <ArrowRight className="h-2.5 w-2.5" />
        </button>
      ) : (
        <div className="mt-1.5 truncate font-mono text-[10px] text-zinc-500">
          {entity.sourceFile}:{entity.line}
        </div>
      )}
    </div>
  );
}
