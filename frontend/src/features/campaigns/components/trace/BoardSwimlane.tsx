import { useMemo } from 'react';
import type { BlackboardEntryDto } from '@/shared/api/campaignsApi';
import { cn } from '@/shared/lib/cn';
import { buildBoardLayout, type BoardLink } from '../../model/boardLayout';
import { ENTRY_TITLES } from '../../model/campaignRecordedEvents';
import { entryNodeId } from '../../model/campaignTrace';

const COL = 28;
const LANE = 40;
const AXIS = 24;
const LABEL_W = 136;

const x = (column: number) => column * COL + COL / 2;
const y = (lane: number) => AXIS + lane * LANE + LANE / 2;

/** The shared board as swimlanes over time: who wrote what, in which order, and on which playbook. */
export function BoardSwimlane({
  entries,
  selectedId,
  onSelect,
}: {
  entries: readonly BlackboardEntryDto[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const layout = useMemo(() => buildBoardLayout(entries), [entries]);
  if (layout.dots.length === 0) {
    return <p className="px-3 py-6 text-[0.75rem] text-zinc-600">Nothing shared on the board yet.</p>;
  }
  const width = Math.max(layout.dots.length * COL, 240);
  const height = AXIS + layout.lanes.length * LANE;
  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex min-h-0 overflow-auto">
        <ul className="sticky left-0 z-10 shrink-0 bg-[#111115]" style={{ width: LABEL_W, paddingTop: AXIS }} aria-hidden>
          {layout.lanes.map((lane) => (
            <li key={lane.id} className="flex items-center truncate px-3 font-mono text-[0.6875rem] text-zinc-400" style={{ height: LANE }}>
              {lane.label}
            </li>
          ))}
        </ul>
        <div className="relative shrink-0" style={{ width: width + COL, height }}>
          <svg className="absolute inset-0" width={width + COL} height={height} aria-hidden>
            {layout.lanes.map((lane, index) => (
              <line key={lane.id} x1={0} x2={width + COL} y1={y(index)} y2={y(index)} stroke="#1f1f27" />
            ))}
            {layout.links.map((link, index) => (
              <LinkPath key={index} link={link} />
            ))}
          </svg>
          {layout.ticks.map((tick) => (
            <span key={tick.column} className="absolute top-1 whitespace-nowrap text-[0.625rem] tabular-nums text-zinc-600" style={{ left: x(tick.column) - 4 }}>
              {tick.label}
            </span>
          ))}
          {layout.dots.map((dot) => {
            const id = entryNodeId(dot.entry.id);
            const selected = selectedId === id;
            return (
              <button
                key={dot.entry.id}
                type="button"
                aria-label={`${ENTRY_TITLES[dot.entry.kind]} by ${dot.entry.authorAgent}`}
                aria-pressed={selected}
                title={`${ENTRY_TITLES[dot.entry.kind]} · ${dot.entry.authorAgent}\n${dot.entry.body.slice(0, 160)}`}
                className="group absolute grid h-5 w-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full"
                style={{ left: x(dot.column), top: y(dot.lane) }}
                onClick={() => onSelect(id)}
              >
                <DotMark kind={dot.entry.kind} selected={selected} />
              </button>
            );
          })}
        </div>
      </div>
      <p className="flex gap-4 border-t border-[#202028] px-3 py-2 text-[0.6875rem] text-zinc-600">
        <span>● hypothesis, probe result</span>
        <span>○ hint</span>
        <span>■ escalation</span>
        <span>— same playbook</span>
        <span>┆ engineer hint to red-lead</span>
      </p>
    </div>
  );
}

function DotMark({ kind, selected }: { kind: BlackboardEntryDto['kind']; selected: boolean }) {
  const tone = selected ? 'bg-zinc-100 border-zinc-100' : 'bg-zinc-500 border-zinc-500 group-hover:bg-zinc-300 group-hover:border-zinc-300';
  if (kind === 'escalation') return <span className={cn('h-2 w-2 border', tone)} />;
  if (kind === 'hint' || kind === 'human_hint') {
    return <span className={cn('h-2.5 w-2.5 rounded-full border-[1.5px] bg-transparent!', tone)} />;
  }
  return <span className={cn('h-2 w-2 rounded-full border', tone)} />;
}

function LinkPath({ link }: { link: BoardLink }) {
  const x1 = x(link.from.column);
  const y1 = y(link.from.lane);
  const x2 = x(link.to.column);
  const y2 = y(link.to.lane);
  if (link.kind === 'hint') {
    return <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#3f3f4a" strokeDasharray="2 3" />;
  }
  const mid = (x1 + x2) / 2;
  return <path d={`M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`} fill="none" stroke="#33333d" />;
}
