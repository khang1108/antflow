import type { CampaignToolCallDto } from '@/shared/api/campaignsApi';
import { useRunToolCalls } from '../../data/useRunToolCalls';
import { InspectorBlock } from './traceUi';

/** What the agent called, step by step, and what came back (redacted excerpts). */
export function ToolCallList({ campaignId, runId, open, at }: { campaignId: string; runId: string; open: boolean; at: string | null }) {
  const state = useRunToolCalls(campaignId, runId, open);
  // During replay a call recorded after the replay point is not known yet.
  const calls = state.status === 'ready' ? state.calls.filter((call) => at === null || call.recordedAt <= at) : [];
  const errors = calls.filter((call) => call.isError).length;
  return (
    <InspectorBlock title={state.status === 'ready' ? `Tool calls (${calls.length}${errors > 0 ? `, ${errors} failed` : ''})` : 'Tool calls'}>
      {state.status === 'loading' && <p className="text-[0.75rem] text-zinc-600">Loading…</p>}
      {state.status === 'error' && <p className="text-[0.75rem] text-zinc-600">Tool calls are unavailable.</p>}
      {state.status === 'ready' && calls.length === 0 && (
        <p className="text-[0.75rem] text-zinc-600">{open ? 'No tool call yet.' : 'No tool call was recorded for this run.'}</p>
      )}
      {calls.length > 0 && (
        <ol className="space-y-0.5">
          {calls.map((call, index) => (
            <ToolCallRow key={call.id} call={call} firstOfStep={index === 0 || calls[index - 1]!.step !== call.step} />
          ))}
        </ol>
      )}
    </InspectorBlock>
  );
}

function ToolCallRow({ call, firstOfStep }: { call: CampaignToolCallDto; firstOfStep: boolean }) {
  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-baseline gap-3 rounded-md px-1.5 py-1 text-[0.75rem] hover:bg-[#15151b]">
          <span className="w-10 shrink-0 font-mono text-[0.6875rem] tabular-nums text-zinc-600">{firstOfStep ? `#${call.step}` : ''}</span>
          <span className="min-w-0 flex-1 truncate font-mono text-zinc-200">{call.toolName}</span>
          {call.isError && <span className="shrink-0 text-[0.6875rem] text-rose-300/80">failed</span>}
          <span className="shrink-0 text-[0.6875rem] tabular-nums text-zinc-600">{new Date(call.recordedAt).toLocaleTimeString()}</span>
        </summary>
        <div className="mb-2 ml-[3.25rem] mt-1 space-y-2">
          <Excerpt label="Input" text={call.inputExcerpt} />
          <Excerpt label="Output" text={call.outputExcerpt} />
        </div>
      </details>
    </li>
  );
}

function Excerpt({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <p className="mb-1 text-[0.6875rem] text-zinc-500">{label}</p>
      <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[#0e0e12] p-2 font-mono text-[0.625rem] leading-relaxed text-zinc-400">
        {text || '—'}
      </pre>
    </div>
  );
}
