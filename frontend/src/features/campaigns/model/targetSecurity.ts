// Presentation of the existing VariantScenario/ImpactCheckSpec shapes, not a new executor contract.
export interface InvariantCheckPreview {
  scenario: { id: string; description: string; requests: readonly { method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS'; path: string; body?: unknown; headers?: Readonly<Record<string, string>>; query?: Readonly<Record<string, string>> }[] };
  impactCheck: { probes: readonly { method: 'GET'; path: string; jsonPath: string; op: 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'empty' | 'not_empty' | 'contains'; value: unknown }[]; responseProbes?: readonly { requestIndex: number; status?: number; jsonPath?: string; op?: 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'empty' | 'not_empty' | 'contains'; value?: unknown; header?: string; maxDurationMs?: number; minMatches?: number }[]; combinator: 'all' | 'any' };
  validState?: { result: boolean; evidenceRef: string };
  violatingState?: { result: boolean; evidenceRef: string };
  simulated: boolean;
}
export interface InvariantVersion {
  id: string; targetId: string; version: number; revision: number; authorId: string; text: string; explanation: string;
  status: 'unreviewed' | 'reviewed' | 'rejected' | 'frozen'; check: InvariantCheckPreview;
  review?: { actorId: string; decision: 'approved' | 'rejected'; reasonSummary: string; reviewedVersionId: string };
  auditRef: string;
}
export function invariantCheckIssue(version: InvariantVersion): string | null {
  if (version.check.validState?.result !== false || version.check.violatingState?.result !== true) return 'Check does not demonstrate valid=false and violating=true; not usable.';
  if (!version.check.validState.evidenceRef || !version.check.violatingState.evidenceRef) return 'Check evidence unavailable.';
  return null;
}
export function invariantFreezeIssue(version: InvariantVersion): string | null {
  return invariantCheckIssue(version) ?? (version.status !== 'reviewed' || version.review?.decision !== 'approved' || version.review.reviewedVersionId !== version.id ? 'Explicit review of this exact version is required.' : null);
}
