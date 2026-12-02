import type { JudgeRequestPurpose, JudgeVerdict } from '../../../contracts/judge';

export interface RecordedRequestRef {
  id: string;
  purpose: JudgeRequestPurpose;
}

export type BoundaryResult = { verdict: JudgeVerdict; downgraded: boolean; reason?: string };

/**
 * The one code boundary (§7): a positive verdict (`confirmed`, or `fixed` for a patch) stands only
 * if it cites at least one recorded PoC replay and at least one recorded control request from THIS
 * session. Any citation this session did not record (another session's id, an invented one) or a
 * missing kind turns it into `needs_more_evidence`. Negative verdicts are never upgraded.
 */
export function enforceVerdictBoundary(
  verdict: JudgeVerdict,
  cited: readonly string[],
  recorded: readonly RecordedRequestRef[],
): BoundaryResult {
  if (verdict !== 'confirmed' && verdict !== 'fixed') return { verdict, downgraded: false };
  const byId = new Map(recorded.map((r) => [r.id, r.purpose]));
  const unknown = cited.filter((id) => !byId.has(id));
  if (unknown.length > 0) {
    return { verdict: 'needs_more_evidence', downgraded: true, reason: `cites request(s) this session did not record: ${unknown.slice(0, 5).join(', ')}` };
  }
  const purposes = new Set(cited.map((id) => byId.get(id)));
  if (!purposes.has('poc_replay')) {
    return { verdict: 'needs_more_evidence', downgraded: true, reason: 'cites no recorded PoC replay' };
  }
  if (!purposes.has('control')) {
    return { verdict: 'needs_more_evidence', downgraded: true, reason: 'cites no recorded control request' };
  }
  return { verdict, downgraded: false };
}
