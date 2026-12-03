import { ChevronRight } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { formatUsd } from '../../useEngineerRole';
import {
  formatDuration,
  nodeAttention,
  nodeEnd,
  waterfallBar,
  type CampaignTrace,
  type TraceNode,
} from '../../model/campaignTrace';
import { AttentionText } from './traceUi';

export type TraceMode = 'tree' | 'waterfall';

interface TreeProps {
  trace: CampaignTrace;
  mode: TraceMode;
  selectedId: string | null;
  collapsed: ReadonlySet<string>;
  onSelect: (id: string) => void;
  onToggle: (id: string) => void;
}

/** The campaign's agent tree: one quiet row per run, candidate and judge session. */
export function TraceTree(props: TreeProps) {
  if (props.trace.roots.length === 0) {
    return <p className="px-3 py-6 text-[0.75rem] text-zinc-600">No agent has started yet.</p>;
  }
  return (
    <ul role="tree" aria-label="Campaign trace" className="py-1">
      {props.trace.roots.map((node) => (
        <TraceBranch key={node.id} node={node} depth={0} {...props} />
      ))}
    </ul>
  );
}

function TraceBranch({ node, depth, ...props }: TreeProps & { node: TraceNode; depth: number }) {
  const hasChildren = node.children.length > 0;
  const open = hasChildren && !props.collapsed.has(node.id);
  return (
    <li role="treeitem" aria-expanded={hasChildren ? open : undefined} aria-selected={props.selectedId === node.id}>
      <TraceRow node={node} depth={depth} open={open} hasChildren={hasChildren} {...props} />
      {open && (
        <ul role="group">
          {node.children.map((child) => (
            <TraceBranch key={child.id} node={child} depth={depth + 1} {...props} />
          ))}
        </ul>
      )}
    </li>
  );
}

function TraceRow({
  node,
  depth,
  open,
  hasChildren,
  trace,
  mode,
  selectedId,
  onSelect,
  onToggle,
}: TreeProps & { node: TraceNode; depth: number; open: boolean; hasChildren: boolean }) {
  const selected = selectedId === node.id;
  const duration = node.kind === 'candidate' ? null : formatDuration(nodeEnd(node, trace) - Date.parse(node.start));
  const cost = node.kind === 'run' && node.run.estimatedUsd !== null ? formatUsd(node.run.estimatedUsd) : null;
  return (
    <div
      className={cn(
        'group flex h-8 cursor-pointer items-center gap-2 rounded-md pr-2 text-[0.75rem] transition-colors duration-100',
        selected ? 'bg-[#1b1b23]' : 'hover:bg-[#15151b]',
      )}
      style={{ paddingLeft: `${0.5 + depth * 1.125}rem` }}
      onClick={() => onSelect(node.id)}
    >
      <button
        type="button"
        tabIndex={hasChildren ? 0 : -1}
        aria-label={open ? 'Collapse' : 'Expand'}
        className={cn('grid h-4 w-4 shrink-0 place-items-center text-zinc-600 hover:text-zinc-300', !hasChildren && 'invisible')}
        onClick={(event) => {
          event.stopPropagation();
          onToggle(node.id);
        }}
      >
        <ChevronRight className={cn('h-3.5 w-3.5 transition-transform duration-150', open && 'rotate-90')} />
      </button>
      <span className={cn('flex min-w-0 items-baseline gap-2', mode === 'waterfall' ? 'w-[45%] shrink-0' : 'flex-1')}>
        <RowLabel node={node} selected={selected} />
        <AttentionText attention={nodeAttention(node)} className="text-[0.6875rem]" />
      </span>
      {mode === 'waterfall' ? (
        <WaterfallCell node={node} trace={trace} selected={selected} />
      ) : (
        <span className="ml-auto flex shrink-0 gap-3 font-mono text-[0.6875rem] tabular-nums text-zinc-500">
          {duration && <span className="w-14 text-right">{duration}</span>}
          <span className="w-12 text-right">{cost ?? ''}</span>
        </span>
      )}
    </div>
  );
}

function RowLabel({ node, selected }: { node: TraceNode; selected: boolean }) {
  const strong = selected ? 'text-zinc-50' : 'text-zinc-200';
  if (node.kind === 'run') {
    return (
      <span className="min-w-0 truncate">
        <span className={cn('font-mono', strong)}>{node.run.agent}</span>
        {node.run.playbookId && <span className="ml-2 text-zinc-600">{node.run.playbookId}</span>}
      </span>
    );
  }
  if (node.kind === 'candidate') {
    return (
      <span className="min-w-0 truncate">
        <span className="mr-2 text-zinc-600">candidate</span>
        <span className={strong}>{node.candidate.title}</span>
      </span>
    );
  }
  return (
    <span className="min-w-0 truncate">
      <span className="mr-2 text-zinc-600">judge</span>
      {node.session.purpose === 'patch' && <span className={strong}>patch</span>}
    </span>
  );
}

function WaterfallCell({ node, trace, selected }: { node: TraceNode; trace: CampaignTrace; selected: boolean }) {
  const { left, width } = waterfallBar(node, trace);
  const point = node.kind === 'candidate';
  return (
    <span className="relative h-full flex-1" aria-hidden>
      <span
        className={cn(
          'absolute top-1/2 -translate-y-1/2 rounded-full',
          point ? 'h-1.5 w-1.5' : 'h-1.5 min-w-[3px]',
          selected ? 'bg-zinc-300' : 'bg-zinc-600 group-hover:bg-zinc-500',
          !point && node.end === null && 'trace-bar-open',
        )}
        style={{ left: `${left * 100}%`, ...(point ? {} : { width: `${width * 100}%` }) }}
      />
    </span>
  );
}
