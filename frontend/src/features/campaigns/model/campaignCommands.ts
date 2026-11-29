import type { CampaignRecord } from './campaignWorkspace';
import type { CampaignTarget } from './campaignModels';
import type { PlaybookSections, PlaybookVersion, SkillProposalTrigger } from '@/features/playbooks/model/playbooks';
import type { InvariantVersion, RulesOfEngagementDraft, RulesOfEngagementVersion, VaultReference } from './targetSecurity';

export const CAMPAIGN_COMMAND_ACTIONS = ['hint', 'pause', 'stop', 'feedback', 'report_missed_bug', 'draft_invariant', 'review_invariant', 'freeze_invariant', 'save_roe', 'save_playbook_draft', 'propose_skill', 'request_skill_regression', 'request_skill_activation', 'review_skill_activation'] as const;
export type CampaignCommandAction = typeof CAMPAIGN_COMMAND_ACTIONS[number];
export type FindingFeedbackVerdict = 'tp' | 'fp' | 'accepted_risk' | 'duplicate';
export interface FindingReference { campaignId: string; findingId: string }
export interface FeedbackReceipt {
  id: string; campaignId: string; targetId: string; findingId: string; actorId: string;
  verdict: FindingFeedbackVerdict; reasonSummary: string; duplicateOf?: FindingReference;
  auditRef: string; recordedAt: string;
}
export interface MissedBugReceipt {
  id: string; targetId: string; actorId: string; descriptionSummary: string;
  evidenceIds: readonly string[]; auditRef: string; recordedAt: string;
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
  | { action: 'feedback'; scope: CampaignCommandScope; findingId: string; verdict: FindingFeedbackVerdict; reason: string; duplicateOf?: FindingReference }
  | { action: 'report_missed_bug'; scope: CampaignCommandScope; description: string; evidenceIds: readonly string[] }
  | { action: 'draft_invariant'; scope: CampaignCommandScope; text: string; baseVersionId: string | null }
  | { action: 'review_invariant'; scope: CampaignCommandScope; versionId: string; expectedVersionRevision: number; decision: 'approved' | 'rejected'; reason: string; reviewedExplanation: boolean }
  | { action: 'freeze_invariant'; scope: CampaignCommandScope; versionId: string; expectedVersionRevision: number }
  | { action: 'save_roe'; scope: CampaignCommandScope; draft: RulesOfEngagementDraft; expectedRoeRevision: number }
  | { action: 'save_playbook_draft'; scope: CampaignCommandScope; skillId: string; baseVersionId: string; sections: PlaybookSections }
  | { action: 'propose_skill'; scope: CampaignCommandScope; versionId: string; expectedVersionRevision: number; triggerId: string }
  | { action: 'request_skill_regression'; scope: CampaignCommandScope; versionId: string; expectedVersionRevision: number }
  | { action: 'request_skill_activation'; scope: CampaignCommandScope; versionId: string; expectedVersionRevision: number }
  | { action: 'review_skill_activation'; scope: CampaignCommandScope; versionId: string; expectedVersionRevision: number; activationRequestId: string; decision: 'approved' | 'rejected'; reason: string; reviewedDiff: boolean };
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
  missedBugReports?: readonly MissedBugReceipt[];
  invariants?: readonly InvariantVersion[];
  rulesOfEngagement?: readonly RulesOfEngagementVersion[];
  playbooks?: readonly PlaybookVersion[];
}
export interface CampaignCommandPort {
  getSnapshot: () => CampaignCommandSnapshot;
  subscribe: (listener: () => void) => () => void;
  capabilities: (scope: CampaignCommandScope) => Record<CampaignCommandAction, CapabilityDecision>;
  submit: (request: CampaignCommandRequest) => Promise<CampaignCommandResult>;
  skillProposalTriggers?: (scope: CampaignCommandScope) => readonly SkillProposalTrigger[];
  vaultReferences?: (scope: CampaignCommandScope) => readonly VaultReference[];
  feedbackDuplicates?: (scope: CampaignCommandScope, findingId: string) => readonly (FindingReference & { label: string })[];
}

export function commandScopeKey(scope: CampaignCommandScope) {
  return JSON.stringify([scope.targetId, scope.campaignId ?? null, scope.sessionId ?? null, scope.expectedRevision, scope.view]);
}
export function demoCampaignRevision(record: CampaignRecord) { return `demo:${record.events.length}`; }
export function targetCommandScope(target: CampaignTarget, replay: boolean): CampaignCommandScope {
  return { targetId: target.id, expectedRevision: target.revision, view: replay ? 'replay' : 'live' };
}
export function feedbackScope(record: CampaignRecord, replay: boolean): CampaignCommandScope | null {
  return record.demoTargetId ? { targetId: record.demoTargetId, campaignId: record.id, expectedRevision: demoCampaignRevision(record), view: replay ? 'replay' : 'live' } : null;
}
export function steeringScope(record: CampaignRecord, sessionId: string | null, replay: boolean): CampaignCommandScope | null {
  if (!record.demoTargetId || !sessionId) return null;
  return { targetId: record.demoTargetId, campaignId: record.id, sessionId, expectedRevision: demoCampaignRevision(record), view: replay ? 'replay' : 'live' };
}
