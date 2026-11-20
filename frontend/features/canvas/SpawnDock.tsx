import type { DragEvent } from 'react';
import { Bot, GitBranch, StickyNote, Wrench, Zap } from 'lucide-react';
import type { WorkforceNodeKind } from './types';

interface SpawnDockProps {
  onSpawnNode: (kind: WorkforceNodeKind) => void;
}

const DOCK_ITEMS: Array<{
  kind: WorkforceNodeKind;
  label: string;
  hint: string;
  badgeClass: string;
  icon: typeof Bot;
}> = [
  {
    kind: 'agent',
    label: 'Agent',
    hint: 'Spawn Digital Worker',
    badgeClass: 'bg-[#222947] text-[#b5a3ff] border-[#424269]',
    icon: Bot,
  },
  {
    kind: 'tool',
    label: 'Tool',
    hint: 'Worktree / API / Test',
    badgeClass: 'bg-[#16392e] text-[#4bd4ac] border-[#255846]',
    icon: Wrench,
  },
  {
    kind: 'trigger',
    label: 'Trigger',
    hint: 'Assignment / Event',
    badgeClass: 'bg-[#3a2f23] text-[#f4be69] border-[#62503d]',
    icon: Zap,
  },
  {
    kind: 'condition',
    label: 'Condition',
    hint: 'Approval / Branch',
    badgeClass: 'bg-[#2d2342] text-[#c79eff] border-[#533f7a]',
    icon: GitBranch,
  },
  {
    kind: 'note',
    label: 'Note',
    hint: 'Workflow note',
    badgeClass: 'bg-[#36311d] text-[#f4d469] border-[#5e5430]',
    icon: StickyNote,
  },
];

export function SpawnDock({ onSpawnNode }: SpawnDockProps) {
  const handleDragStart = (event: DragEvent<HTMLButtonElement>, kind: WorkforceNodeKind) => {
    event.dataTransfer.setData('application/antflow-node-kind', kind);
    event.dataTransfer.effectAllowed = 'move';
  };

  return (
    <div className="flex items-center gap-2.5 rounded-2xl border border-[#26344c] bg-[#0e1729]/95 px-3.5 py-2.5 shadow-2xl backdrop-blur">
      {DOCK_ITEMS.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.kind}
            type="button"
            draggable
            onDragStart={(e) => handleDragStart(e, item.kind)}
            onClick={() => onSpawnNode(item.kind)}
            title={`Click or drag onto canvas to spawn ${item.label}`}
            className="group flex min-w-[112px] cursor-grab flex-col gap-1.5 rounded-xl border border-[#26344c] bg-[#121e34] px-3 py-2 text-left transition-[transform,border-color,background-color] duration-[160ms] ease-[var(--ease-out)] hover:-translate-y-0.5 hover:border-[#5b6f94] hover:bg-[#172642] active:cursor-grabbing motion-reduce:transition-colors motion-reduce:hover:translate-y-0"
          >
            <span
              className={`inline-flex w-fit items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${item.badgeClass}`}
            >
              <Icon className="h-3 w-3" />
              {item.label}
            </span>
            <span className="text-[10px] text-[#8898b3] group-hover:text-[#c7d3e4]">
              {item.hint}
            </span>
          </button>
        );
      })}
    </div>
  );
}
