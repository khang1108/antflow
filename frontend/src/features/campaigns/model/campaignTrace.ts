import type {
  BlackboardEntryDto,
  CampaignAgentRunDto,
  CampaignDetailDto,
  FindingCandidateDto,
  JudgeRequestDto,
  JudgeSessionDto,
} from '@/shared/api/campaignsApi';
import { runAt } from './campaignRecordedEvents';

export interface TraceRunNode {
  kind: 'run';
  id: string;
  run: CampaignAgentRunDto;
  start: string;
  /** Null while the run is open at the trace's point in time. */
  end: string | null;
  children: TraceNode[];
}

export interface TraceCandidateNode {
  kind: 'candidate';
  id: string;
  candidate: FindingCandidateDto;
  start: string;
  end: null;
  children: TraceJudgeNode[];
}

export interface TraceJudgeNode {
  kind: 'judge';
  id: string;
  candidateId: string;
  session: JudgeSessionDto;
  citedRequests: JudgeRequestDto[];
  start: string;
  end: string | null;
  children: [];
}

export type TraceNode = TraceRunNode | TraceCandidateNode | TraceJudgeNode;

export interface CampaignTrace {
  roots: TraceNode[];
  /** Every visible node by id, for selection lookups. */
  byId: ReadonlyMap<string, TraceNode>;
  /** Blackboard entries recorded at or before the trace's point in time, oldest first. */
  entries: BlackboardEntryDto[];
  /** Entries attributed to the run that was open when they were written, keyed by run node id. */
  entriesByRun: ReadonlyMap<string, BlackboardEntryDto[]>;
  /** Waterfall span: first start to `at` (replay) or `now`/latest end (live). */
  span: { start: number; end: number };
}

export const runNodeId = (runId: string) => `run:${runId}`;
export const candidateNodeId = (candidateId: string) => `candidate:${candidateId}`;
export const judgeNodeId = (sessionId: string) => `judge:${sessionId}`;
/** Board entries are selectable from the Board swimlane, not part of the tree. */
export const entryNodeId = (entryId: string) => `entry:${entryId}`;

const byStart = (a: TraceNode, b: TraceNode) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id);
const before = (iso: string | null, at: string | null) => iso !== null && (at === null || iso <= at);

/**
 * The campaign as a LangSmith-style trace: agent runs nested by `parentRunId`, each candidate under
 * the run that submitted it, each arbiter-judge session under its candidate. `at` (an ISO time)
 * replays the campaign as it stood then: later records are hidden, runs still open then show as open.
 */
export function buildCampaignTrace(detail: CampaignDetailDto, at: string | null, now: number): CampaignTrace {
  const runs = detail.agentRuns.filter((run) => before(run.startedAt, at));
  const runNodes = new Map<string, TraceRunNode>(
    runs.map((run) => [
      run.id,
      { kind: 'run', id: runNodeId(run.id), run, start: run.startedAt, end: before(run.finishedAt, at) ? run.finishedAt : null, children: [] },
    ]),
  );
  const roots: TraceNode[] = [];
  for (const node of runNodes.values()) {
    const parent = node.run.parentRunId ? runNodes.get(node.run.parentRunId) : undefined;
    (parent ? parent.children : roots).push(node);
  }

  for (const candidate of detail.candidates) {
    if (!before(candidate.submittedAt, at)) continue;
    const judges: TraceJudgeNode[] = (detail.judgeSessions[candidate.id] ?? [])
      .filter(({ session }) => before(session.startedAt, at))
      .map(({ session, citedRequests }) => {
        const finished = before(session.finishedAt, at);
        return {
          kind: 'judge',
          id: judgeNodeId(session.id),
          candidateId: candidate.id,
          // A verdict recorded after the replay point is not known yet.
          session: finished ? session : { ...session, verdict: null, verdictDowngraded: false, reasoning: null, finishedAt: null },
          citedRequests: finished ? citedRequests : [],
          start: session.startedAt,
          end: finished ? session.finishedAt : null,
          children: [],
        };
      });
    judges.sort(byStart);
    const node: TraceCandidateNode = { kind: 'candidate', id: candidateNodeId(candidate.id), candidate, start: candidate.submittedAt, end: null, children: judges };
    const author = runAt(runs, candidate.submittedByAgent, candidate.submittedAt);
    (author ? runNodes.get(author.id)!.children : roots).push(node);
  }

  const entries = detail.entries.filter((entry) => before(entry.createdAt, at)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const entriesByRun = new Map<string, BlackboardEntryDto[]>();
  for (const entry of entries) {
    const author = runAt(runs, entry.authorAgent, entry.createdAt);
    if (!author) continue;
    const key = runNodeId(author.id);
    entriesByRun.set(key, [...(entriesByRun.get(key) ?? []), entry]);
  }

  const byId = new Map<string, TraceNode>();
  const visit = (nodes: TraceNode[]) => {
    nodes.sort(byStart);
    for (const node of nodes) {
      byId.set(node.id, node);
      visit(node.children);
    }
  };
  visit(roots);

  const starts = [...byId.values()].map((node) => Date.parse(node.start));
  const ends = [...byId.values()].map((node) => Date.parse(node.end ?? node.start));
  const start = starts.length > 0 ? Math.min(...starts) : Date.parse(detail.campaign.createdAt);
  const anyOpen = [...byId.values()].some((node) => node.kind !== 'candidate' && node.end === null);
  const end = at !== null ? Date.parse(at) : anyOpen ? now : Math.max(start, ...ends);
  return { roots, byId, entries, entriesByRun, span: { start, end: Math.max(end, start + 1) } };
}

/** Wall-clock end used for a node's duration and waterfall bar: open nodes run to the span end. */
export function nodeEnd(node: TraceNode, trace: CampaignTrace): number {
  return node.end !== null ? Date.parse(node.end) : node.kind === 'candidate' ? Date.parse(node.start) : trace.span.end;
}

/** Waterfall offset and width as fractions of the span. */
export function waterfallBar(node: TraceNode, trace: CampaignTrace): { left: number; width: number } {
  const total = trace.span.end - trace.span.start;
  const left = (Date.parse(node.start) - trace.span.start) / total;
  const width = (nodeEnd(node, trace) - Date.parse(node.start)) / total;
  const clampedLeft = Math.min(Math.max(left, 0), 1);
  return { left: clampedLeft, width: Math.min(Math.max(width, 0), 1 - clampedLeft) };
}

export type Attention = { label: string; tone: 'muted' | 'warn' | 'bad' | 'good' } | null;

const QUIET_STOPS = new Set(['completed', 'finished']);
const BAD_STOPS = new Set(['error', 'missing_output', 'doom_loop', 'silent_refusal']);

/** Status text a row shows; null when there is nothing worth a reader's attention (a normal finish). */
export function nodeAttention(node: TraceNode): Attention {
  if (node.kind === 'run') {
    if (node.end === null) return { label: 'running', tone: 'muted' };
    const reason = node.run.stopReason;
    if (!reason || QUIET_STOPS.has(reason)) return null;
    const label = reason.replace(/_/g, ' ');
    if (reason === 'stopped_by_human') return { label: 'stopped', tone: 'warn' };
    return { label, tone: BAD_STOPS.has(reason) ? 'bad' : 'muted' };
  }
  if (node.kind === 'judge') {
    if (node.end === null) return { label: 'judging', tone: 'muted' };
    const verdict = node.session.verdict;
    if (!verdict) return null;
    return { label: verdict.replace(/_/g, ' '), tone: verdict === 'confirmed' || verdict === 'fixed' ? 'good' : 'muted' };
  }
  if (node.candidate.incidentId) return { label: 'incident', tone: 'good' };
  return null;
}

export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

export const timeOf = (iso: string) => new Date(iso).toLocaleTimeString();
