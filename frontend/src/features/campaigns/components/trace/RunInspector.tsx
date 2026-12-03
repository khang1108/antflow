import { AGENT_TEAM_LABELS, type BlackboardEntryDto } from '@/shared/api/campaignsApi';
import { Button } from '@/shared/ui/Button';
import { ENTRY_TITLES } from '../../model/campaignRecordedEvents';
import {
  formatDuration,
  nodeAttention,
  nodeEnd,
  timeOf,
  type CampaignTrace,
  type TraceRunNode,
} from '../../model/campaignTrace';
import { formatTokens, formatUsd } from '../../useEngineerRole';
import { ToolCallList } from './ToolCallList';
import { AttentionText, InspectorBlock, KeyValues, Mono, NodeLink } from './traceUi';

export function RunInspector({
  campaignId,
  at,
  node,
  trace,
  stopped,
  onStop,
  onSelect,
  busy,
}: {
  campaignId: string;
  /** Replay point (ISO), null = latest. */
  at: string | null;
  node: TraceRunNode;
  trace: CampaignTrace;
  stopped: readonly string[];
  /** Present only for an engineer on a live campaign. */
  onStop: ((agent: string) => void) | undefined;
  onSelect: (id: string) => void;
  busy: boolean;
}) {
  const { run } = node;
  const notes = trace.entriesByRun.get(node.id) ?? [];
  const candidates = node.children.filter((child) => child.kind === 'candidate');
  const isStopped = stopped.includes(run.agent);
  return (
    <div>
      <header className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate font-mono text-sm text-zinc-50">{run.agent}</h3>
          <p className="mt-0.5 text-[0.75rem] text-zinc-500">
            {AGENT_TEAM_LABELS[run.team] ?? run.team}
            {isStopped && <span className="text-amber-300/80"> · stopped by an engineer</span>}
          </p>
        </div>
        <span className="flex items-center gap-2 text-[0.75rem]">
          <AttentionText attention={nodeAttention(node)} />
          {onStop && !isStopped && (
            <Button size="xs" variant="ghost" disabled={busy} onClick={() => onStop(run.agent)} title={`Stop every further run of ${run.agent} in this campaign`}>
              Stop agent
            </Button>
          )}
        </span>
      </header>

      <InspectorBlock title="Run">
        <KeyValues
          rows={[
            ['Model', <Mono key="m">{run.modelId}</Mono>],
            run.effort !== null && ['Effort', run.effort],
            run.playbookId !== null && ['Playbook', <Mono key="p">{run.playbookId}</Mono>],
            ['Steps', run.steps],
            ['Tokens', `${formatTokens(run.inputTokens)} in · ${formatTokens(run.outputTokens)} out`],
            ['Cost', formatUsd(run.estimatedUsd)],
            ['Started', timeOf(run.startedAt)],
            ['Duration', formatDuration(nodeEnd(node, trace) - Date.parse(node.start))],
            node.end !== null && run.stopReason !== null && ['Stop reason', run.stopReason.replace(/_/g, ' ')],
          ]}
        />
      </InspectorBlock>

      {run.summary && (
        <InspectorBlock title="Summary">
          <p className="whitespace-pre-wrap break-words text-[0.75rem] leading-relaxed text-zinc-300">{run.summary}</p>
        </InspectorBlock>
      )}

      <ToolCallList campaignId={campaignId} runId={run.id} open={node.end === null} at={at} />

      {candidates.length > 0 && (
        <InspectorBlock title={`Candidates (${candidates.length})`}>
          <ul className="space-y-1.5 text-[0.75rem]">
            {candidates.map((child) => (
              <li key={child.id}>
                <NodeLink onClick={() => onSelect(child.id)}>{child.candidate.title}</NodeLink>
              </li>
            ))}
          </ul>
        </InspectorBlock>
      )}

      {notes.length > 0 && (
        <InspectorBlock title={`Notes (${notes.length})`}>
          <EntryList entries={notes} showAuthor={false} />
        </InspectorBlock>
      )}
    </div>
  );
}

/** Blackboard entries as a quiet chronological list. */
export function EntryList({ entries, showAuthor }: { entries: readonly BlackboardEntryDto[]; showAuthor: boolean }) {
  return (
    <ol className="space-y-2.5">
      {entries.map((entry) => (
        <li key={entry.id} className="text-[0.75rem]">
          <p className="flex flex-wrap gap-x-2 text-[0.6875rem] text-zinc-500">
            <time className="tabular-nums">{timeOf(entry.createdAt)}</time>
            <span>{ENTRY_TITLES[entry.kind].toLowerCase()}</span>
            {showAuthor && <span className="font-mono text-zinc-400">{entry.authorAgent}</span>}
          </p>
          <p className="mt-0.5 whitespace-pre-wrap break-words leading-relaxed text-zinc-300">{entry.body}</p>
        </li>
      ))}
    </ol>
  );
}
