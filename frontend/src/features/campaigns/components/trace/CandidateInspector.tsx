import { runAt } from '../../model/campaignRecordedEvents';
import {
  formatDuration,
  nodeAttention,
  runNodeId,
  timeOf,
  type CampaignTrace,
  type TraceCandidateNode,
  type TraceJudgeNode,
} from '../../model/campaignTrace';
import { AttentionText, InspectorBlock, Json, KeyValues, Mono, NodeLink } from './traceUi';

const CANDIDATE_STATUS: Record<string, string> = {
  submitted: 'awaiting judge',
  confirmed: 'confirmed',
  rejected: 'rejected',
  needs_more_evidence: 'needs more evidence',
};

export function CandidateInspector({
  node,
  trace,
  onSelect,
}: {
  node: TraceCandidateNode;
  trace: CampaignTrace;
  onSelect: (id: string) => void;
}) {
  const { candidate } = node;
  const runs = [...trace.byId.values()].flatMap((item) => (item.kind === 'run' ? [item.run] : []));
  const author = runAt(runs, candidate.submittedByAgent, candidate.submittedAt);
  return (
    <div>
      <header className="mb-4">
        <h3 className="text-sm text-zinc-50">{candidate.title}</h3>
        <p className="mt-0.5 text-[0.75rem] text-zinc-500">{CANDIDATE_STATUS[candidate.status] ?? candidate.status.replace(/_/g, ' ')}</p>
      </header>

      <InspectorBlock title="Candidate">
        <KeyValues
          rows={[
            ['Class', candidate.vulnClass],
            ['Severity', candidate.severity.toLowerCase()],
            ['Playbook', <Mono key="p">{candidate.playbookId}</Mono>],
            [
              'Submitted by',
              author ? (
                <NodeLink key="a" onClick={() => onSelect(runNodeId(author.id))}>
                  <Mono>{candidate.submittedByAgent}</Mono>
                </NodeLink>
              ) : (
                <Mono key="a">{candidate.submittedByAgent}</Mono>
              ),
            ],
            ['Submitted', timeOf(candidate.submittedAt)],
            candidate.entryService !== null && ['Entered via', candidate.entryService],
            candidate.confidence === 'lower' && ['Confidence', 'lower'],
            candidate.incidentId !== null && ['Incident', <Mono key="i">{candidate.incidentId}</Mono>],
          ]}
        />
        {candidate.rejectionReason && <p className="mt-2 text-[0.75rem] text-zinc-400">{candidate.rejectionReason}</p>}
      </InspectorBlock>

      {node.children.map((judge) => (
        <JudgeSessionBlock key={judge.id} node={judge} />
      ))}
      {node.children.length === 0 && (
        <InspectorBlock title="Judge">
          <p className="text-[0.75rem] text-zinc-600">No arbiter-judge session yet.</p>
        </InspectorBlock>
      )}
    </div>
  );
}

export function JudgeInspector({ node, trace, onSelect }: { node: TraceJudgeNode; trace: CampaignTrace; onSelect: (id: string) => void }) {
  const parent = [...trace.byId.values()].find((item) => item.kind === 'candidate' && item.candidate.id === node.candidateId);
  return (
    <div>
      <header className="mb-4">
        <h3 className="font-mono text-sm text-zinc-50">arbiter-judge</h3>
        {parent?.kind === 'candidate' && (
          <p className="mt-0.5 text-[0.75rem] text-zinc-500">
            on <NodeLink onClick={() => onSelect(parent.id)}>{parent.candidate.title}</NodeLink>
          </p>
        )}
      </header>
      <JudgeSessionBlock node={node} />
    </div>
  );
}

function JudgeSessionBlock({ node }: { node: TraceJudgeNode }) {
  const { session, citedRequests } = node;
  return (
    <InspectorBlock title={session.purpose === 'patch' ? 'Patch verification' : 'Judge session'}>
      <KeyValues
        rows={[
          ['Verdict', <AttentionText key="v" attention={nodeAttention(node)} />],
          session.verdictDowngraded && ['Downgraded', 'the cited requests did not support the verdict'],
          session.modelId !== null && ['Model', <Mono key="m">{session.modelId}</Mono>],
          ['Started', timeOf(session.startedAt)],
          session.finishedAt !== null && ['Duration', formatDuration(Date.parse(session.finishedAt) - Date.parse(session.startedAt))],
        ]}
      />
      {session.reasoning && <p className="mt-3 whitespace-pre-wrap break-words text-[0.75rem] leading-relaxed text-zinc-300">{session.reasoning}</p>}
      {citedRequests.length > 0 && (
        <div className="mt-3 space-y-1">
          <p className="text-[0.6875rem] text-zinc-500">Cited requests</p>
          {citedRequests.map((request) => (
            <details key={request.id} className="group text-[0.75rem]">
              <summary className="cursor-pointer list-none py-1 text-zinc-300 hover:text-zinc-100">
                <span className="mr-2 font-mono tabular-nums text-zinc-500">#{request.seq}</span>
                {request.serviceId}
                <span className="text-zinc-500"> · {request.purpose}</span>
              </summary>
              <div className="mt-1 grid gap-1.5 pb-2">
                <Json value={request.request} />
                <Json value={request.response} />
              </div>
            </details>
          ))}
        </div>
      )}
    </InspectorBlock>
  );
}
