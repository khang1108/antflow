import { Handle, Position, type NodeProps } from '@xyflow/react';
import { ArrowRight, ShieldAlert } from 'lucide-react';
import type { FleetServiceSummary } from '@/shared/api/fleetGraphApi';

export interface ServiceFleetNodeData extends Record<string, unknown> {
  service: FleetServiceSummary;
  isAffectedByCve: boolean;
  isSelected: boolean;
  onInspectL2: (targetId: string) => void;
}

export function ServiceFleetNode({ data }: NodeProps) {
  const { service, isAffectedByCve, isSelected, onInspectL2 } = data as ServiceFleetNodeData;

  return (
    <div
      className={`group w-[256px] rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
        isAffectedByCve
          ? 'border-[#fb923c] bg-[#1c1410]'
          : isSelected
            ? 'border-zinc-400 bg-[#17171b]'
            : 'border-zinc-800 bg-[#111114] hover:border-zinc-600'
      }`}
    >
      <Handle type="target" position={Position.Left} className="!h-2 !w-2 !border-zinc-700 !bg-zinc-500" />
      <Handle type="source" position={Position.Right} className="!h-2 !w-2 !border-zinc-700 !bg-zinc-500" />

      <div className="flex items-center justify-between gap-2">
        <span className="truncate font-mono text-xs font-semibold text-zinc-100">
          {service.targetId}
        </span>
        {isAffectedByCve && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded border border-[#fb923c]/40 bg-[#fb923c]/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#fb923c]">
            <ShieldAlert className="h-2.5 w-2.5" />
            CVE
          </span>
        )}
      </div>

      <div className="mt-1.5 font-mono text-[11px] text-zinc-400 tabular-nums">
        {service.files} files · {service.entrypoints} entries · {service.sinks} sinks
      </div>

      <div className="mt-2 flex items-center justify-between border-t border-zinc-800/80 pt-1.5">
        <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
          {service.externalCalls} ext calls
        </span>
        <button
          type="button"
          data-testid={`inspect-service-${service.targetId}`}
          onClick={(e) => {
            e.stopPropagation();
            onInspectL2(service.targetId);
          }}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-50"
        >
          Inspect L2
          <ArrowRight className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}
