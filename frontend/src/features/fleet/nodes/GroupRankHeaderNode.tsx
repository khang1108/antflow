import type { NodeProps } from '@xyflow/react';

export interface GroupRankHeaderNodeData extends Record<string, unknown> {
  title: string;
  count: number;
}

export function GroupRankHeaderNode({ data }: NodeProps) {
  const { title, count } = data as GroupRankHeaderNodeData;
  return (
    <div className="pointer-events-none flex w-[244px] items-center justify-between border-b border-zinc-800 pb-1.5 font-mono text-[11px] font-semibold tracking-[0.14em] text-zinc-400 uppercase">
      <span>{title}</span>
      <span className="rounded bg-zinc-900 px-1.5 py-0.5 text-[11px] text-zinc-400 tabular-nums">
        {count}
      </span>
    </div>
  );
}
