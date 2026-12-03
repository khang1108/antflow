import type { BlackboardEntryDto } from '@/shared/api/campaignsApi';
import { ENTRY_TITLES } from '../../model/campaignRecordedEvents';
import { timeOf, type CampaignTrace } from '../../model/campaignTrace';
import { InspectorBlock, KeyValues, Mono, NodeLink } from './traceUi';

/** One board entry, with a link to the run that was open when its author wrote it. */
export function EntryInspector({ entry, trace, onSelect }: { entry: BlackboardEntryDto; trace: CampaignTrace; onSelect: (id: string) => void }) {
  const runId = [...trace.entriesByRun].find(([, entries]) => entries.some((item) => item.id === entry.id))?.[0];
  return (
    <div>
      <header className="mb-4">
        <h3 className="text-sm text-zinc-50">{ENTRY_TITLES[entry.kind]}</h3>
        <p className="mt-0.5 font-mono text-[0.75rem] text-zinc-500">{entry.authorAgent}</p>
      </header>
      <InspectorBlock title="Entry">
        <KeyValues
          rows={[
            ['Written', timeOf(entry.createdAt)],
            entry.relatedPlaybookId !== null && ['Playbook', <Mono key="p">{entry.relatedPlaybookId}</Mono>],
            runId !== undefined && ['During run', <NodeLink key="r" onClick={() => onSelect(runId)}>open in trace</NodeLink>],
          ]}
        />
      </InspectorBlock>
      <InspectorBlock title="Body">
        <p className="whitespace-pre-wrap break-words text-[0.75rem] leading-relaxed text-zinc-300">{entry.body}</p>
      </InspectorBlock>
    </div>
  );
}
