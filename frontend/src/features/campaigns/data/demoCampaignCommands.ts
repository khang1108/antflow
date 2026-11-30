import type { CampaignSourceSnapshot } from './campaignSource';
import { CAMPAIGN_COMMAND_ACTIONS, commandScopeKey, demoCampaignRevision, type CampaignCommandPort, type CampaignCommandRequest, type CampaignCommandResult, type CampaignCommandScope, type CampaignCommandSnapshot, type CapabilityDecision, type FeedbackReceipt, type MissedBugReceipt } from '../model/campaignCommands';

import { projectCampaign } from '../model/campaignWorkspace';
import { confirmationDisplayIssue } from '../model/campaignVerification';
import { createDemoInvariants, type InvariantScenario } from './demoInvariants';
import { createDemoRoE, demoVaultReferences } from './demoRoE';
import { createDemoPlaybooks, type RegressionScenario } from '@/features/playbooks/data/demoPlaybooks';
import type { SkillProposalTrigger } from '@/features/playbooks/model/playbooks';

export const DEMO_ACTORS = {
  viewer: { id: 'demo-viewer', label: 'Demo viewer' },
  unknown: { id: 'demo-unknown', label: 'Unknown capabilities' },
  engineerA: { id: 'demo-engineer-a', label: 'Demo engineer A' },
  engineerB: { id: 'demo-engineer-b', label: 'Demo engineer B / reviewer' },
} as const;
export type DemoActorKey = keyof typeof DEMO_ACTORS;
export const DEMO_COMMAND_SCENARIOS = ['acknowledged', 'denied', 'failed', 'stale', 'pending'] as const;
export type DemoCommandScenario = typeof DEMO_COMMAND_SCENARIOS[number];
export interface DemoCommandSnapshot extends CampaignCommandSnapshot { actorKey: DemoActorKey; scenario: DemoCommandScenario; invariantScenario: InvariantScenario; regressionScenario: RegressionScenario }
export interface DemoCampaignCommandPort extends CampaignCommandPort {
  getSnapshot: () => DemoCommandSnapshot;
  configure: (config: { actor?: DemoActorKey; scenario?: DemoCommandScenario; invariantScenario?: InvariantScenario; regressionScenario?: RegressionScenario }) => void;
  resolvePending: (outcome?: Exclude<DemoCommandScenario, 'pending'>) => void;
  reset: () => void;
}

// Explicit simulation only. This port never invokes a network/tool/worker/approval API.
export function createDemoCampaignCommands(getSource: () => CampaignSourceSnapshot): DemoCampaignCommandPort {
  let actorKey: DemoActorKey = 'viewer';
  let scenario: DemoCommandScenario = 'acknowledged';
  let invariantScenario: InvariantScenario = 'distinguishable';
  const invariants = createDemoInvariants();
  const roe = createDemoRoE();
  const playbooks = createDemoPlaybooks();
  let regressionScenario: RegressionScenario = 'missing';
  let results: CampaignCommandResult[] = [];
  let feedback: FeedbackReceipt[] = [];
  let missedBugReports: MissedBugReceipt[] = [];
  let nextRequest = 1;
  const listeners = new Set<() => void>();
  const pending = new Map<string, { key: string; finish: (outcome: Exclude<DemoCommandScenario, 'pending'>) => void }>();
  let snapshot: DemoCommandSnapshot = { mode: 'demo', actor: DEMO_ACTORS[actorKey], actorKey, scenario, invariantScenario, regressionScenario, playbooks: playbooks.getVersions(), pendingCount: 0, results: [] };
  const publish = () => {
    snapshot = { mode: 'demo', actor: DEMO_ACTORS[actorKey], actorKey, scenario, invariantScenario, regressionScenario, playbooks: playbooks.getVersions(), invariants: invariants.getVersions(), rulesOfEngagement: roe.getVersions(), pendingCount: pending.size, results: [...results], feedback: [...feedback], missedBugReports: [...missedBugReports] };
    listeners.forEach((listener) => listener());
  };
  const findingRefs = (scope: CampaignCommandScope) => {
    const source = getSource();
    if (source.status !== 'ready') return [];
    const record = source.campaigns.find((item) => item.id === scope.campaignId && item.demoTargetId === scope.targetId);
    if (!record) return [];
    const visible = projectCampaign(record, null);
    return visible.verifiers.flatMap((run) => run.verdict?.outcome === 'confirmed' && run.verdict.findingId && visible.confirmedCandidates.some((candidate) => candidate.id === run.candidateId) && confirmationDisplayIssue(run, record.tier) === null
      ? [{ campaignId: record.id, findingId: run.verdict.findingId, label: `${record.title} / ${visible.candidates.find((candidate) => candidate.id === run.candidateId)?.title ?? 'Finding'}` }] : []);
  };
  const duplicateChoices = (scope: CampaignCommandScope, findingId: string) => scope.view === 'live' ? getSource().campaigns
    .filter((record) => record.demoTargetId === scope.targetId)
    .flatMap((record) => findingRefs({ ...scope, campaignId: record.id }))
    .filter((ref) => ref.campaignId !== scope.campaignId || ref.findingId !== findingId) : [];
  const proposalTriggers = (scope: CampaignCommandScope): readonly SkillProposalTrigger[] => scope.view === 'live' && ['ready', 'empty'].includes(getSource().status) ? [
    ...getSource().campaigns.filter((record) => record.demoTargetId === scope.targetId).flatMap((record) => findingRefs({ ...scope, campaignId: record.id }).map((ref) => ({ id: JSON.stringify(['confirmed_finding', ref.campaignId, ref.findingId]), targetId: scope.targetId, kind: 'confirmed_finding' as const, label: `Recorded sample finding: ${ref.label}` }))),
    ...missedBugReports.filter((report) => report.targetId === scope.targetId).map((report) => ({ id: report.id, targetId: scope.targetId, kind: 'missed_bug' as const, label: `Unverified human report: ${report.id}` })),
  ] : [];
  const validate = (scope: CampaignCommandScope, action: CampaignCommandRequest['action']): { status: 'denied' | 'stale'; message: string } | null => {
    if (scope.view !== 'live') return { status: 'denied', message: 'Replay is always read-only. Return to Live before requesting an action.' };
    const source = getSource();
    const targetAction = ['report_missed_bug', 'draft_invariant', 'review_invariant', 'freeze_invariant', 'save_roe', 'save_playbook_draft', 'propose_skill', 'request_skill_regression', 'request_skill_activation', 'review_skill_activation'].some((item) => item === action);
    if (source.status !== 'ready' && !(targetAction && source.status === 'empty')) return { status: 'denied', message: 'A ready source is required; cached/offline data cannot authorize an action.' };
    if (targetAction) {
      const target = source.targets?.find((item) => item.id === scope.targetId);
      if (!target || target.state !== 'active') return { status: 'denied', message: 'Registered target is inactive/unknown/unavailable; no Incident or Campaign is required.' };
      return target.revision === scope.expectedRevision ? null : { status: 'stale', message: 'Target revision changed; refresh and review the request.' };
    }
    const record = source.campaigns.find((campaign) => campaign.id === scope.campaignId);
    if (!record || !record.demoTargetId || record.demoTargetId !== scope.targetId || !source.targets?.some((target) => target.id === scope.targetId && target.state === 'active')) return { status: 'denied', message: 'Selected campaign/active target mapping unavailable.' };
    if (scope.expectedRevision !== demoCampaignRevision(record)) return { status: 'stale', message: 'Source revision changed. Refresh context and review before resubmission.' };
    if (action === 'feedback') return findingRefs(scope).length > 0 ? null : { status: 'denied', message: 'No confirmed finding is available for feedback in this scope.' };
    const session = record.sessions.find((item) => item.id === scope.sessionId);
    if (record.status !== 'Running' || !session || (session.finishedAt !== undefined && session.finishedAt <= record.events.length - 1)) return { status: 'denied', message: 'Session or campaign is terminal/unavailable; no action is permitted.' };
    return null;
  };
  const decision = (scope: CampaignCommandScope, action: CampaignCommandRequest['action']): CapabilityDecision => {
    if (actorKey === 'unknown') return { state: 'unknown', reason: 'Capabilities unavailable. No role label implies a grant.' };
    if (actorKey === 'viewer') return { state: 'denied', reason: 'Simulated viewer has observation access only.' };
    const issue = validate(scope, action);
    return issue ? { state: 'denied', reason: issue.message } : { state: 'allowed', reason: 'Explicit demo capability only; not a real server grant.' };
  };
  const reportIssue = (request: CampaignCommandRequest): { status: 'denied'; message: string } | null => {
    if (request.action !== 'report_missed_bug') return null;
    const invalid = !request.description.trim() || request.description.length > 2000 || request.evidenceIds.length > 10 ||
      request.evidenceIds.some((id) => !getSource().campaigns.some((record) => record.demoTargetId === request.scope.targetId &&
        record.evidence?.some((ref) => ref.id === id && ref.availableAt < record.events.length)));
    return invalid ? { status: 'denied', message: 'Description or currently available authorized evidence references are invalid.' } : null;
  };
  const result = (requestId: string, request: CampaignCommandRequest, status: CampaignCommandResult['status'], message: string): CampaignCommandResult => ({
    requestId, scopeKey: commandScopeKey(request.scope), status, message, simulated: true, auditRef: `demo-audit-${requestId}`,
  });
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    capabilities: (scope) => ({ hint: decision(scope, 'hint'), pause: decision(scope, 'pause'), stop: decision(scope, 'stop'), feedback: decision(scope, 'feedback'), report_missed_bug: decision(scope, 'report_missed_bug'), draft_invariant: decision(scope, 'draft_invariant'), review_invariant: decision(scope, 'review_invariant'), freeze_invariant: decision(scope, 'freeze_invariant'), save_roe: decision(scope, 'save_roe'), save_playbook_draft: decision(scope, 'save_playbook_draft'), propose_skill: decision(scope, 'propose_skill'), request_skill_regression: decision(scope, 'request_skill_regression'), request_skill_activation: decision(scope, 'request_skill_activation'), review_skill_activation: decision(scope, 'review_skill_activation') }),
    feedbackDuplicates: duplicateChoices,
    skillProposalTriggers: proposalTriggers,
    vaultReferences: (scope) => scope.view === 'live' && ['ready', 'empty'].includes(getSource().status) && getSource().targets?.some((target) => target.id === scope.targetId) ? demoVaultReferences(scope.targetId) : [],
    configure: (config) => { if (config.actor) actorKey = config.actor; if (config.scenario) scenario = config.scenario; if (config.invariantScenario) invariantScenario = config.invariantScenario; if (config.regressionScenario) regressionScenario = config.regressionScenario; publish(); },
    submit: (request) => {
      const requestId = `demo-command-${nextRequest++}`;
      if (!CAMPAIGN_COMMAND_ACTIONS.includes(request.action)) return Promise.resolve(result(requestId, request, 'denied', 'Unsupported command action.'));
      const issue = validate(request.scope, request.action) ?? reportIssue(request);
      const capability = decision(request.scope, request.action);
      const governanceIssue = invariants.validate(request, DEMO_ACTORS[actorKey].id) ?? roe.validate(request) ?? playbooks.validate(request, DEMO_ACTORS[actorKey].id, proposalTriggers(request.scope));
      const invalidHint = request.action === 'hint' && (!request.message.trim() || request.message.length > 1000);
      const invalidFeedback = request.action === 'feedback' && (!request.reason.trim() || request.reason.length > 2000 ||
        !findingRefs(request.scope).some((ref) => ref.findingId === request.findingId) ||
        (request.verdict === 'duplicate' && !duplicateChoices(request.scope, request.findingId).some((ref) => ref.campaignId === request.duplicateOf?.campaignId && ref.findingId === request.duplicateOf?.findingId)));
      const subject = 'versionId' in request ? request.versionId : request.action === 'feedback' ? request.findingId : request.action === 'save_playbook_draft' ? request.skillId : '';
      const key = JSON.stringify([commandScopeKey(request.scope), request.action, subject]);
      const duplicate = [...pending.values()].some((item) => item.key === key);
      if (issue || governanceIssue || capability.state !== 'allowed' || invalidHint || invalidFeedback || duplicate) {
        const denied = result(requestId, request, issue?.status ?? governanceIssue?.status ?? 'denied', issue?.message ?? governanceIssue?.message ?? (duplicate ? 'Request already pending for this scoped action.' : invalidHint ? 'Hint must contain 1–1000 characters; do not include secrets.' : invalidFeedback ? 'Finding, reason or authorized duplicate reference is invalid.' : capability.reason));
        results = [...results, denied].slice(-20); publish();
        return Promise.resolve(denied);
      }
      const submittedActor = actorKey;
      return new Promise<CampaignCommandResult>((resolve) => {
        const finish = (outcome: Exclude<DemoCommandScenario, 'pending'>) => {
          if (!pending.has(requestId)) return;
          pending.delete(requestId);
          const currentIssue = validate(request.scope, request.action) ?? reportIssue(request) ?? invariants.validate(request, DEMO_ACTORS[actorKey].id) ?? roe.validate(request) ?? playbooks.validate(request, DEMO_ACTORS[actorKey].id, proposalTriggers(request.scope));
          const currentCapability = decision(request.scope, request.action);
          const status = submittedActor !== actorKey ? 'stale' : currentIssue?.status ?? (currentCapability.state !== 'allowed' ? 'denied' : outcome);
          const message = submittedActor !== actorKey ? 'Simulated actor changed; review the request again.' : currentIssue?.message ?? (currentCapability.state !== 'allowed' ? currentCapability.reason
            : status === 'acknowledged' ? `Simulated ${request.action} request acknowledged. No real worker state changed; source state remains authoritative.`
              : status === 'stale' ? 'Simulated stale revision. Refresh context and review; no automatic retry.'
                : status === 'denied' ? 'Simulated server denial. No real request was sent.' : 'Simulated delivery failure. No real request was sent.');
          const response = result(requestId, request, status, message);
          if (status === 'acknowledged') {
            invariants.apply(request, DEMO_ACTORS[actorKey].id, response.auditRef ?? 'Unavailable', invariantScenario);
            roe.apply(request, DEMO_ACTORS[actorKey].id, response.auditRef ?? 'Unavailable');
            playbooks.apply(request, DEMO_ACTORS[actorKey].id, response.auditRef ?? 'Unavailable', proposalTriggers(request.scope), regressionScenario);
          }
          if (status === 'acknowledged' && request.action === 'feedback' && request.scope.campaignId) feedback = [...feedback, {
            id: `demo-feedback-${requestId}`, campaignId: request.scope.campaignId, targetId: request.scope.targetId, findingId: request.findingId,
            actorId: DEMO_ACTORS[actorKey].id, verdict: request.verdict, reasonSummary: `Reason supplied (${request.reason.trim().length} characters); text omitted from demo history.`,
            ...(request.verdict === 'duplicate' && request.duplicateOf ? { duplicateOf: { ...request.duplicateOf } } : {}), auditRef: response.auditRef ?? 'Unavailable', recordedAt: new Date().toISOString(),
          }].slice(-50);
          if (status === 'acknowledged' && request.action === 'report_missed_bug') missedBugReports = [...missedBugReports, {
            id: `demo-missed-bug-${requestId}`, targetId: request.scope.targetId, actorId: DEMO_ACTORS[actorKey].id,
            descriptionSummary: `Description supplied (${request.description.trim().length} characters); text omitted from demo history.`, evidenceIds: [...request.evidenceIds],
            auditRef: response.auditRef ?? 'Unavailable', recordedAt: new Date().toISOString(),
          }].slice(-50);
          results = [...results, response].slice(-20); publish(); resolve(response);
        };
        pending.set(requestId, { key, finish }); publish();
        if (scenario !== 'pending') { const outcome = scenario; queueMicrotask(() => finish(outcome)); }
      });
    },
    resolvePending: (outcome = 'acknowledged') => { for (const item of [...pending.values()]) item.finish(outcome); },
    reset: () => {
      for (const item of [...pending.values()]) item.finish('denied');
      actorKey = 'viewer'; scenario = 'acknowledged'; invariantScenario = 'distinguishable'; invariants.reset(); roe.reset(); playbooks.reset(); regressionScenario = 'missing'; results = []; feedback = []; missedBugReports = []; publish();
    },
  };
}
