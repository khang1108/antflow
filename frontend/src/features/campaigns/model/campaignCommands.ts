import type { CampaignRecord } from './campaignWorkspace';

export type CampaignCommandAction = 'hint' | 'pause' | 'stop';
export interface CampaignCommandScope {
  targetId: string;
  campaignId?: string;
  sessionId?: string;
  expectedRevision: string;
  view: 'live' | 'replay';
}
export type CampaignCommandRequest =
  | { action: 'hint'; scope: CampaignCommandScope; message: string }
  | { action: 'pause' | 'stop'; scope: CampaignCommandScope };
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
}
export interface CampaignCommandPort {
  getSnapshot: () => CampaignCommandSnapshot;
  subscribe: (listener: () => void) => () => void;
  capabilities: (scope: CampaignCommandScope) => Record<CampaignCommandAction, CapabilityDecision>;
  submit: (request: CampaignCommandRequest) => Promise<CampaignCommandResult>;
}

export function commandScopeKey(scope: CampaignCommandScope) {
  return JSON.stringify([scope.targetId, scope.campaignId ?? null, scope.sessionId ?? null, scope.expectedRevision, scope.view]);
}
export function demoCampaignRevision(record: CampaignRecord) { return `demo:${record.events.length}`; }
export function steeringScope(record: CampaignRecord, sessionId: string | null, replay: boolean): CampaignCommandScope | null {
  if (!record.demoTargetId || !sessionId) return null;
  return { targetId: record.demoTargetId, campaignId: record.id, sessionId, expectedRevision: demoCampaignRevision(record), view: replay ? 'replay' : 'live' };
}
