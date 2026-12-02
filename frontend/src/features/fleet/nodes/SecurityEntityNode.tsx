import { Handle, Position, type NodeProps } from '@xyflow/react';
import { Shield, ShieldAlert } from 'lucide-react';
import type { ProjectedGraphNode } from '@/shared/api/fleetGraphApi';

export interface SecurityEntityNodeData extends Record<string, unknown> {
  entity: ProjectedGraphNode;
  isSelected: boolean;
  dimmed: boolean;
}

export function SecurityEntityNode({ data }: NodeProps) {
  const { entity, isSelected, dimmed } = data as SecurityEntityNodeData;

  let containerStyle = 'border-zinc-800 bg-[var(--bg-panel)]';
  if (entity.inDiffBlastRadius) {
    containerStyle = 'border-amber-400/80 bg-[#19160e]';
  } else if (entity.kind === 'middleware' || entity.shieldStatus === 'active') {
    containerStyle = 'border-emerald-400/70 bg-[#0d1714]';
  } else if (
    entity.kind === 'sink' ||
    entity.badges.includes('RACE CANDIDATE')
  ) {
    containerStyle = 'border-rose-400/75 bg-[#1a1114]';
  } else if (entity.kind === 'entry_http' || entity.kind === 'entry_bridge' || entity.kind === 'entry_ai_tool') {
    containerStyle = entity.guarded ? 'border-zinc-700 bg-[var(--bg-panel)]' : 'border-[#fb923c]/75 bg-[#18120e]';
  }

  return (
    <div
      data-testid={`kg-node-${entity.kind}`}
      className={`w-[244px] rounded-2xl border px-3.5 py-2.5 text-left shadow-md transition-[border-color,background-color,box-shadow] ${containerStyle} ${
        isSelected ? 'ring-2 ring-zinc-200' : ''
      } ${dimmed ? 'opacity-55' : 'opacity-100'}`}
    >
      <Handle type="target" position={Position.Left} className="!h-2 !w-2 !border-zinc-700 !bg-zinc-500" />
      <Handle type="source" position={Position.Right} className="!h-2 !w-2 !border-zinc-700 !bg-zinc-500" />

      <div className="flex items-center justify-between gap-1.5">
        <span className="truncate font-mono text-[11px] font-semibold text-zinc-100" title={entity.label}>
          {entity.label}
        </span>
        {entity.shieldStatus === 'active' && (
          <span title="Shield Active">
            <Shield className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          </span>
        )}
        {entity.shieldStatus === 'pending_approval' && (
          <span title="Shield Pending Approval">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          </span>
        )}
      </div>

      <div className="mt-1 truncate font-mono text-[11px] text-zinc-400" title={`${entity.sourceFile}:${entity.line}`}>
        {entity.sourceFile}:{entity.line}
      </div>

      {entity.badges.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {entity.badges.slice(0, 2).map((badge) => (
            <span
              key={badge}
              className="rounded-full border border-zinc-700/80 bg-[var(--bg-canvas)]/80 px-2 py-0.5 font-mono text-[11px] uppercase tracking-wide text-zinc-300"
            >
              {badge}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
