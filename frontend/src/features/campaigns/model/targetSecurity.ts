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
export interface VaultReference { id: string; label: string }
export interface RulesOfEngagementDraft {
  include: readonly string[]; exclude: readonly string[]; maxRequestsPerSecond: number;
  intensity: 'low' | 'normal'; vaultReferences: readonly string[];
}
export interface RulesOfEngagementVersion extends RulesOfEngagementDraft {
  id: string; targetId: string; revision: number; actorId: string; auditRef: string;
}
export function roeDraftIssue(draft: RulesOfEngagementDraft): string | null {
  const validPath = (path: string) => path.length > 0 && path.length <= 200 && /^[\w/*{}:.-]+$/.test(path) && !path.includes('//') && !/^[a-z]+:/i.test(path) && !path.split('/').includes('..');
  if (!draft.include.length || draft.include.length > 20 || draft.exclude.length > 20 || ![...draft.include, ...draft.exclude].every(validPath)) return 'Use 1–20 included and at most 20 excluded relative repo/route patterns; no hosts, traversal or URLs.';
  if (draft.include.some((path) => /(^|\/)(\.git|\.env[^/]*|[^/]*\.(?:pem|key)|id_rsa[^/]*)(\/|$)/i.test(path))) return 'Sensitive paths cannot be included; backend hard denies always take precedence.';
  if (!Number.isInteger(draft.maxRequestsPerSecond) || draft.maxRequestsPerSecond < 1 || draft.maxRequestsPerSecond > 5) return 'Demo request rate must be an integer from 1 to 5; actual backend ceilings are unavailable.';
  if (!['low', 'normal'].includes(draft.intensity)) return 'Unknown intensity.';
  if (draft.vaultReferences.length > 2) return 'Demo supports at most two opaque vault references; never credential values.';
  return null;
}
export function invariantCheckIssue(version: InvariantVersion): string | null {
  if (version.check.validState?.result !== false || version.check.violatingState?.result !== true) return 'Check does not demonstrate valid=false and violating=true; not usable.';
  if (!version.check.validState.evidenceRef || !version.check.violatingState.evidenceRef) return 'Check evidence unavailable.';
  return null;
}
export function invariantFreezeIssue(version: InvariantVersion): string | null {
  return invariantCheckIssue(version) ?? (version.status !== 'reviewed' || version.review?.decision !== 'approved' || version.review.reviewedVersionId !== version.id ? 'Explicit review of this exact version is required.' : null);
}
