import { Handle, Position, type NodeProps } from '@xyflow/react';
import {
  AlertCircle,
  Bot,
  GitBranch,
  StickyNote,
  Wrench,
  Zap,
} from 'lucide-react';
import { Avatar } from '@/shared/ui/Avatar';
import { cn } from '@/shared/lib/cn';
import type { WorkforceNode as WorkforceNodeType, WorkforceNodeKind } from '../types';

const KIND_META: Record<
  WorkforceNodeKind,
  {
    label: string;
    badgeClass: string;
    borderClass: string;
    icon: typeof Bot;
  }
> = {
  trigger: {
    label: 'Trigger',
    badgeClass: 'bg-[#3a2f23] text-[#f4be69] border-[#62503d]',
    borderClass: 'border-[#5a4a33]',
    icon: Zap,
  },
  agent: {
    label: 'Agent',
    badgeClass: 'bg-[#222947] text-[#b5a3ff] border-[#424269]',
    borderClass: 'border-[#334466]',
    icon: Bot,
  },
  tool: {
    label: 'Tool',
    badgeClass: 'bg-[#16392e] text-[#4bd4ac] border-[#255846]',
    borderClass: 'border-[#255846]',
    icon: Wrench,
  },
  condition: {
    label: 'Condition',
    badgeClass: 'bg-[#2d2342] text-[#c79eff] border-[#533f7a]',
    borderClass: 'border-[#533f7a]',
    icon: GitBranch,
  },
  note: {
    label: 'Note',
    badgeClass: 'bg-[#36311d] text-[#f4d469] border-[#5e5430]',
    borderClass: 'border-[#5e5430]',
    icon: StickyNote,
  },
};

export function WorkforceNode({ data, selected }: NodeProps<WorkforceNodeType>) {
  const meta = KIND_META[data.kind];
  const Icon = meta.icon;

  return (
    <div
      className={cn(
        'relative min-w-[235px] max-w-[270px] rounded-xl border bg-[#0e1729] p-3.5 shadow-lg transition-[border-color,box-shadow] duration-[150ms] ease-[var(--ease-out)]',
        meta.borderClass,
        selected && 'ring-2 ring-[#9f8cff] ring-offset-2 ring-offset-[#0a1020]',
      )}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="!h-2.5 !w-2.5 !border-2 !border-[#0a1020] !bg-[#9f8cff]"
      />
      <Handle
        type="target"
        position={Position.Left}
        id="left-target"
        className="!h-2.5 !w-2.5 !border-2 !border-[#0a1020] !bg-[#9f8cff]"
      />

      {data.hasWarning && (
        <span
          title="Worker in qualifying state — review authority before publishing"
          className="absolute -top-2 -right-2 grid h-5 w-5 place-items-center rounded-full bg-[#f4be69] text-[#141329] shadow"
        >
          <AlertCircle className="h-3.5 w-3.5" />
        </span>
      )}

      <div className="mb-2.5 flex items-center justify-between gap-2">
        <span
          className={cn(
            'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold',
            meta.badgeClass,
          )}
        >
          <Icon className="h-3 w-3" />
          {meta.label}
        </span>
        {data.workerId && (
          <span className="font-mono text-[9px] text-[#72849f]">{data.workerId}</span>
        )}
      </div>

      <div className="flex items-start gap-2.5">
        {data.kind === 'agent' && (
          <Avatar
            initials={data.initials ?? data.title.slice(0, 2).toUpperCase()}
            color={data.accentColor ?? 'purple'}
            size="sm"
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold text-[#edf3ff]">
            {data.title}
          </div>
          <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[#8898b3]">
            {data.subtitle}
          </p>
        </div>
      </div>

      {data.capabilities && data.capabilities.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1 border-t border-[#1c2a42] pt-2">
          {data.capabilities.slice(0, 3).map((cap) => (
            <span
              key={cap}
              className="rounded bg-[#152138] px-1.5 py-0.5 text-[9px] font-medium text-[#9caec8]"
            >
              {cap}
            </span>
          ))}
        </div>
      )}

      <Handle
        type="source"
        position={Position.Bottom}
        className="!h-2.5 !w-2.5 !border-2 !border-[#0a1020] !bg-[#4bd4ac]"
      />
      <Handle
        type="source"
        position={Position.Right}
        id="right-source"
        className="!h-2.5 !w-2.5 !border-2 !border-[#0a1020] !bg-[#4bd4ac]"
      />
    </div>
  );
}
