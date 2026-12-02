import type { CampaignDetailDto } from '@/shared/api/campaignsApi';
import { cn } from '@/shared/lib/cn';
import { Section } from './CampaignSection';

export function CampaignBoardEntries({
  entries,
}: {
  entries: CampaignDetailDto['entries'];
}) {
  return (
    <Section title={`Blackboard (${entries.length})`}>
      <ul className="max-h-[28rem] space-y-1.5 overflow-y-auto">
        {entries.map((e) => (
          <li
            key={e.id}
            className={cn('rounded-xl border px-2.5 py-1.5 text-[0.6875rem]', e.kind === 'human_hint' ? 'border-sky-500/30 bg-sky-500/5' : 'border-[#26262f]')}
          >
            <div className="flex justify-between gap-2 text-zinc-500">
              <span>
                <span className="font-mono text-zinc-300">{e.authorAgent}</span> · {e.kind}
                {e.relatedPlaybookId && ` · ${e.relatedPlaybookId}`}
              </span>
              <span>{new Date(e.createdAt).toLocaleTimeString()}</span>
            </div>
            <p className="mt-0.5 whitespace-pre-wrap break-words text-zinc-300">{e.body}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}
