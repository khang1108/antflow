import type { CampaignDetailDto } from '@/shared/api/campaignsApi';
import { BOARD_KINDS } from '../../model/campaignRecordedEvents';
import type { CampaignTrace } from '../../model/campaignTrace';
import { EntryList } from './RunInspector';
import { InspectorBlock, Mono, NodeLink } from './traceUi';

/** What the inspector shows with nothing selected: the system under test, coverage, principals and the shared board. */
export function OverviewInspector({ detail, trace, onOpenBoard }: { detail: CampaignDetailDto; trace: CampaignTrace; onOpenBoard: () => void }) {
  const { campaign, principals } = detail;
  const members = campaign.members.length > 0
    ? campaign.members
    : [{ targetId: campaign.targetId, displayName: campaign.targetId, exposure: 'public' as const, commitSha: null }];
  const board = trace.entries.filter((entry) => BOARD_KINDS.has(entry.kind));
  return (
    <div>
      <header className="mb-4">
        <h3 className="text-sm text-zinc-50">Overview</h3>
        <p className="mt-0.5 text-[0.75rem] text-zinc-500">Select a row in the trace to inspect it.</p>
      </header>

      <InspectorBlock title="System">
        <ul className="space-y-1 text-[0.75rem]">
          {members.map((member, index) => (
            <li key={member.targetId} className="flex items-baseline justify-between gap-3">
              <span className="text-zinc-200">
                {member.displayName}
                <span className="text-zinc-600"> · {index === 0 ? 'entry' : member.exposure}</span>
              </span>
              {member.commitSha && <Mono>{member.commitSha.slice(0, 8)}</Mono>}
            </li>
          ))}
        </ul>
      </InspectorBlock>

      <InspectorBlock title="Playbook coverage">
        {campaign.playbookRuns.length === 0 ? (
          <p className="text-[0.75rem] text-zinc-600">No applicable playbook.</p>
        ) : (
          <ul className="space-y-1 text-[0.75rem]">
            {campaign.playbookRuns.map((run) => (
              <li key={run.playbookId} className="flex items-baseline justify-between gap-3">
                <span>
                  <Mono>{run.playbookId}</Mono>
                  <span className="text-zinc-600"> v{run.playbookVersion}</span>
                </span>
                <span className="font-mono text-[0.6875rem] tabular-nums text-zinc-500">
                  {run.cellsRun}/{run.cellsGenerated}
                  {run.status !== 'done' && <span className="ml-2 font-sans">{run.status}</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </InspectorBlock>

      {principals.length > 0 && (
        <InspectorBlock title="Test principals">
          <ul className="space-y-1.5 text-[0.75rem]">
            {principals.map((principal) => (
              <li key={`${principal.service ?? ''}:${principal.name}`}>
                <Mono>{principal.name}</Mono>
                {principal.service && <span className="text-zinc-600"> @ {principal.service}</span>}
                <p className="text-zinc-400">{principal.description}</p>
              </li>
            ))}
          </ul>
        </InspectorBlock>
      )}

      <InspectorBlock title={`Board (${board.length})`}>
        {board.length === 0 ? (
          <p className="text-[0.75rem] text-zinc-600">Nothing shared on the board yet.</p>
        ) : (
          <>
            <EntryList entries={board.slice(-3).reverse()} showAuthor />
            <p className="mt-3 text-[0.75rem]">
              <NodeLink onClick={onOpenBoard}>Open the board view</NodeLink>
            </p>
          </>
        )}
      </InspectorBlock>
    </div>
  );
}
