import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { campaignsApi, type CampaignDetailDto } from '@/shared/api/campaignsApi';
import { cn } from '@/shared/lib/cn';
import { buildReplayEvents } from '../../model/campaignRecordedEvents';
import { createCampaignReplayClock } from '../../model/campaignReplayClock';
import { buildCampaignTrace, entryNodeId } from '../../model/campaignTrace';
import '../../styles/trace.css';
import { BoardSwimlane } from './BoardSwimlane';
import { CandidateInspector, JudgeInspector } from './CandidateInspector';
import { EntryInspector } from './EntryInspector';
import { OverviewInspector } from './OverviewInspector';
import { RunInspector } from './RunInspector';
import { TraceReplay } from './TraceReplay';
import { TraceTree, type TraceMode } from './TraceTree';

/**
 * One view of a campaign, in the spirit of a LangSmith trace: the agent tree on the left (with an
 * optional waterfall and a read-only replay), the selected run, candidate or judge session on the right.
 */
export function CampaignTrace({
  detail,
  active,
  isEngineer,
  busy,
  act,
  now,
}: {
  detail: CampaignDetailDto;
  active: boolean;
  isEngineer: boolean;
  busy: boolean;
  act: (fn: () => Promise<unknown>) => Promise<void>;
  now: number;
}) {
  const [mode, setMode] = useState<TraceMode | 'board'>('tree');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [cursor, setCursor] = useState<number | null>(null);
  const [clock] = useState(createCampaignReplayClock);
  const playing = useSyncExternalStore(clock.subscribe, clock.getSnapshot, clock.getSnapshot);

  const events = useMemo(() => buildReplayEvents(detail), [detail]);
  const at = cursor === null ? null : (events[cursor]?.at ?? null);
  const trace = useMemo(() => buildCampaignTrace(detail, at, now), [detail, at, now]);
  const selected = selectedId ? trace.byId.get(selectedId) : undefined;
  const selectedEntry = selectedId?.startsWith('entry:') ? trace.entries.find((entry) => entryNodeId(entry.id) === selectedId) : undefined;

  // Reaching the last recorded event during playback is the same as being back at the latest state.
  const advance = (next: number) => setCursor(next >= events.length - 1 ? null : next);
  useEffect(() => {
    clock.configure({ cursor, eventCount: events.length, eligible: events.length > 1, onAdvance: (next) => setCursor(next >= events.length - 1 ? null : next) });
  }, [clock, cursor, events.length]);
  useEffect(() => {
    const visibility = () => clock.setVisible(!document.hidden);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      clock.pause();
    };
  }, [clock]);

  const seek = (next: number) => {
    clock.pause();
    setCursor(next >= events.length - 1 ? null : Math.max(0, next));
  };
  const togglePlay = () => {
    if (playing) return clock.pause();
    const start = cursor === null || cursor >= events.length - 1 ? 0 : cursor;
    setCursor(start);
    clock.configure({ cursor: start, eventCount: events.length, eligible: events.length > 1, onAdvance: advance });
    clock.play();
  };
  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const parents = [...trace.byId.values()].filter((node) => node.children.length > 0).map((node) => node.id);
  const allCollapsed = parents.length > 0 && parents.every((id) => collapsed.has(id));
  const toggleSelect = (id: string) => setSelectedId((prev) => (prev === id ? null : id));
  /** A link in the inspector to a run, candidate or judge session shows it in the trace. */
  const selectInTrace = (id: string) => {
    setMode((prev) => (prev === 'board' ? 'tree' : prev));
    setSelectedId(id);
  };
  const onStop = isEngineer && active ? (agent: string) => void act(() => campaignsApi.stopAgent(detail.campaign.id, agent)) : undefined;

  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <section aria-label="Trace" className="flex min-h-[24rem] flex-col border-b border-[#202028] lg:border-r lg:border-b-0">
        <div className="flex h-10 items-center justify-between gap-3 px-3 text-[0.75rem]">
          <span className="text-zinc-400">
            Trace <span className="tabular-nums text-zinc-600">{detail.agentRuns.length} runs</span>
          </span>
          <span className="flex items-center gap-3">
            <span role="tablist" aria-label="Trace layout" className="flex gap-2">
              {(['tree', 'waterfall', 'board'] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={mode === id}
                  className={cn('capitalize', mode === id ? 'text-zinc-100' : 'text-zinc-500 hover:text-zinc-300')}
                  onClick={() => setMode(id)}
                >
                  {id}
                </button>
              ))}
            </span>
            {mode !== 'board' && parents.length > 0 && (
              <button
                type="button"
                className="text-zinc-500 hover:text-zinc-300"
                onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(parents))}
              >
                {allCollapsed ? 'Expand all' : 'Collapse all'}
              </button>
            )}
          </span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-1.5" data-testid="campaign-agent-tree">
          {mode === 'board' ? (
            <BoardSwimlane entries={trace.entries} selectedId={selectedEntry ? selectedId : null} onSelect={toggleSelect} />
          ) : (
            <TraceTree
              trace={trace}
              mode={mode}
              selectedId={selected ? selected.id : null}
              collapsed={collapsed}
              onSelect={toggleSelect}
              onToggle={toggle}
            />
          )}
        </div>
        <TraceReplay
          events={events}
          cursor={cursor}
          playing={playing}
          onSeek={seek}
          onTogglePlay={togglePlay}
          onLive={() => seek(events.length - 1)}
          live={active}
        />
      </section>

      <aside aria-label="Inspector" className="min-h-0 overflow-y-auto px-4 py-4">
        {selectedEntry ? (
          <EntryInspector entry={selectedEntry} trace={trace} onSelect={selectInTrace} />
        ) : selected?.kind === 'run' ? (
          <RunInspector campaignId={detail.campaign.id} at={at} node={selected} trace={trace} stopped={detail.campaign.stoppedAgents} onStop={onStop} onSelect={selectInTrace} busy={busy} />
        ) : selected?.kind === 'candidate' ? (
          <CandidateInspector node={selected} trace={trace} onSelect={selectInTrace} />
        ) : selected?.kind === 'judge' ? (
          <JudgeInspector node={selected} trace={trace} onSelect={selectInTrace} />
        ) : (
          <OverviewInspector detail={detail} trace={trace} onOpenBoard={() => setMode('board')} />
        )}
      </aside>
    </div>
  );
}
