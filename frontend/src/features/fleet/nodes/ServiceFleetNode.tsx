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
      className={`group w-[256px] rounded-2xl border px-3.5 py-3 text-left shadow-lg transition-colors ${
        isAffectedByCve
          ? 'border-[#fb923c] bg-[#1c1410]'
          : isSelected
            ? 'border-zinc-400 bg-[#1a1a22]'
            : 'border-[#2b2b34] bg-[var(--bg-input)] hover:border-zinc-600'
      }`}
    >
      <Handle type="target" position={Position.Left} className="!h-2 !w-2 !border-zinc-700 !bg-zinc-500" />
      <Handle type="source" position={Position.Right} className="!h-2 !w-2 !border-zinc-700 !bg-zinc-500" />
      <Handle id="top-target" type="target" position={Position.Top} className="!h-2 !w-2 !opacity-0" />
      <Handle id="top-source" type="source" position={Position.Top} className="!h-2 !w-2 !opacity-0" />
      <Handle id="bottom-target" type="target" position={Position.Bottom} className="!h-2 !w-2 !opacity-0" />
      <Handle id="bottom-source" type="source" position={Position.Bottom} className="!h-2 !w-2 !opacity-0" />

      <div className="flex items-center justify-between gap-2">
        <span className="truncate font-mono text-xs font-semibold text-zinc-100">
          {service.targetId}
        </span>
        {isAffectedByCve && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#fb923c]/40 bg-[#fb923c]/10 px-2 py-0.5 font-mono text-[11px] font-medium text-[#fb923c]">
            <ShieldAlert className="h-2.5 w-2.5" />
            CVE
          </span>
        )}
      </div>

      <div className="mt-1.5 font-mono text-[11px] text-zinc-400 tabular-nums">
        {service.files} files · {service.entrypoints} entries · {service.sinks} sinks
      </div>

      <div className="mt-2.5 flex items-center justify-between border-t border-dashed border-[var(--border-subtle-strong)] pt-2">
        <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
          {service.externalCalls} ext calls
        </span>
        <button
          type="button"
          data-testid={`inspect-service-${service.targetId}`}
          onClick={(e) => {
            e.stopPropagation();
            onInspectL2(service.targetId);
          }}
          className="inline-flex items-center gap-1 rounded-full border border-[#2c2c35] bg-[#1c1c24] px-2.5 py-0.5 text-[11px] font-medium text-zinc-200 transition-colors hover:border-zinc-500 hover:text-zinc-50"
        >
          Inspect L2
          <ArrowRight className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}
