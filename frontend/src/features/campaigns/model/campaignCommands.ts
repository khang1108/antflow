import type { CampaignRecord } from './campaignWorkspace';

export type CampaignCommandAction = 'hint' | 'pause' | 'stop' | 'feedback';
export type FindingFeedbackVerdict = 'tp' | 'fp' | 'accepted_risk' | 'duplicate';
export interface FindingReference { campaignId: string; findingId: string }
export interface FeedbackReceipt {
  id: string; campaignId: string; targetId: string; findingId: string; actorId: string;
  verdict: FindingFeedbackVerdict; reasonSummary: string; duplicateOf?: FindingReference;
  auditRef: string; recordedAt: string;
}
export interface CampaignCommandScope {
  targetId: string;
  campaignId?: string;
  sessionId?: string;
  expectedRevision: string;
  view: 'live' | 'replay';
}
export type CampaignCommandRequest =
  | { action: 'hint'; scope: CampaignCommandScope; message: string }
  | { action: 'pause' | 'stop'; scope: CampaignCommandScope }
  | { action: 'feedback'; scope: CampaignCommandScope; findingId: string; verdict: FindingFeedbackVerdict; reason: string; duplicateOf?: FindingReference };
export interface CampaignCommandResult {
  status: 'acknowledged' | 'denied' | 'failed' | 'stale';
  requestId: string;
  scopeKey: string;
  message: string;
  auditRef?: string;
  simulated: boolean;
}
export interface CapabilityDecision { state: 'unknown' | 'denied' | 'allowed'; reason: string }
export interface CampaignCommandSnapshot {
  mode: 'demo' | 'connected';
  actor: { id: string; label: string };
  pendingCount: number;
  results: readonly CampaignCommandResult[];
  feedback?: readonly FeedbackReceipt[];
}
export interface CampaignCommandPort {
  getSnapshot: () => CampaignCommandSnapshot;
  subscribe: (listener: () => void) => () => void;
  capabilities: (scope: CampaignCommandScope) => Record<CampaignCommandAction, CapabilityDecision>;
  submit: (request: CampaignCommandRequest) => Promise<CampaignCommandResult>;
  feedbackDuplicates?: (scope: CampaignCommandScope, findingId: string) => readonly (FindingReference & { label: string })[];
}

export function commandScopeKey(scope: CampaignCommandScope) {
  return JSON.stringify([scope.targetId, scope.campaignId ?? null, scope.sessionId ?? null, scope.expectedRevision, scope.view]);
}
export function demoCampaignRevision(record: CampaignRecord) { return `demo:${record.events.length}`; }
export function feedbackScope(record: CampaignRecord, replay: boolean): CampaignCommandScope | null {
  return record.demoTargetId ? { targetId: record.demoTargetId, campaignId: record.id, expectedRevision: demoCampaignRevision(record), view: replay ? 'replay' : 'live' } : null;
}
export function steeringScope(record: CampaignRecord, sessionId: string | null, replay: boolean): CampaignCommandScope | null {
  if (!record.demoTargetId || !sessionId) return null;
  return { targetId: record.demoTargetId, campaignId: record.id, sessionId, expectedRevision: demoCampaignRevision(record), view: replay ? 'replay' : 'live' };
}
