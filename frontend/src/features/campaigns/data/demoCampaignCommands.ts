import type { CampaignSourceSnapshot } from './campaignSource';
import { commandScopeKey, demoCampaignRevision, type CampaignCommandPort, type CampaignCommandRequest, type CampaignCommandResult, type CampaignCommandScope, type CampaignCommandSnapshot, type CapabilityDecision } from '../model/campaignCommands';

export const DEMO_ACTORS = {
  viewer: { id: 'demo-viewer', label: 'Demo viewer' },
  unknown: { id: 'demo-unknown', label: 'Unknown capabilities' },
  engineerA: { id: 'demo-engineer-a', label: 'Demo engineer A' },
  engineerB: { id: 'demo-engineer-b', label: 'Demo engineer B / reviewer' },
} as const;
export type DemoActorKey = keyof typeof DEMO_ACTORS;
export const DEMO_COMMAND_SCENARIOS = ['acknowledged', 'denied', 'failed', 'stale', 'pending'] as const;
export type DemoCommandScenario = typeof DEMO_COMMAND_SCENARIOS[number];
export interface DemoCommandSnapshot extends CampaignCommandSnapshot { actorKey: DemoActorKey; scenario: DemoCommandScenario }
export interface DemoCampaignCommandPort extends CampaignCommandPort {
  getSnapshot: () => DemoCommandSnapshot;
  configure: (config: { actor?: DemoActorKey; scenario?: DemoCommandScenario }) => void;
  resolvePending: (outcome?: Exclude<DemoCommandScenario, 'pending'>) => void;
  reset: () => void;
}

// Explicit simulation only. This port never invokes a network/tool/worker/approval API.
export function createDemoCampaignCommands(getSource: () => CampaignSourceSnapshot): DemoCampaignCommandPort {
  let actorKey: DemoActorKey = 'viewer';
  let scenario: DemoCommandScenario = 'acknowledged';
  let results: CampaignCommandResult[] = [];
  let nextRequest = 1;
  const listeners = new Set<() => void>();
  const pending = new Map<string, { key: string; finish: (outcome: Exclude<DemoCommandScenario, 'pending'>) => void }>();
  let snapshot: DemoCommandSnapshot = { mode: 'demo', actor: DEMO_ACTORS[actorKey], actorKey, scenario, pendingCount: 0, results: [] };
  const publish = () => {
    snapshot = { mode: 'demo', actor: DEMO_ACTORS[actorKey], actorKey, scenario, pendingCount: pending.size, results: [...results] };
    listeners.forEach((listener) => listener());
  };
  const validate = (scope: CampaignCommandScope): { status: 'denied' | 'stale'; message: string } | null => {
    if (scope.view !== 'live') return { status: 'denied', message: 'Replay is always read-only. Return to Live before requesting an action.' };
    const source = getSource();
    if (source.status !== 'ready') return { status: 'denied', message: 'A ready source is required; cached/offline data cannot authorize an action.' };
    const record = source.campaigns.find((campaign) => campaign.id === scope.campaignId);
    if (!record || !record.demoTargetId || record.demoTargetId !== scope.targetId) return { status: 'denied', message: 'Selected campaign/target mapping unavailable.' };
    if (scope.expectedRevision !== demoCampaignRevision(record)) return { status: 'stale', message: 'Source revision changed. Refresh context and review before resubmission.' };
    const session = record.sessions.find((item) => item.id === scope.sessionId);
    if (record.status !== 'Running' || !session || (session.finishedAt !== undefined && session.finishedAt <= record.events.length - 1)) return { status: 'denied', message: 'Session or campaign is terminal/unavailable; no action is permitted.' };
    return null;
  };
  const decision = (scope: CampaignCommandScope): CapabilityDecision => {
    if (actorKey === 'unknown') return { state: 'unknown', reason: 'Capabilities unavailable. No role label implies a grant.' };
    if (actorKey === 'viewer') return { state: 'denied', reason: 'Simulated viewer has observation access only.' };
    const issue = validate(scope);
    return issue ? { state: 'denied', reason: issue.message } : { state: 'allowed', reason: 'Explicit demo capability only; not a real server grant.' };
  };
  const result = (requestId: string, request: CampaignCommandRequest, status: CampaignCommandResult['status'], message: string): CampaignCommandResult => ({
    requestId, scopeKey: commandScopeKey(request.scope), status, message, simulated: true, auditRef: `demo-audit-${requestId}`,
  });
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    capabilities: (scope) => { const capability = decision(scope); return { hint: capability, pause: capability, stop: capability }; },
    configure: (config) => { if (config.actor) actorKey = config.actor; if (config.scenario) scenario = config.scenario; publish(); },
    submit: (request) => {
      const requestId = `demo-command-${nextRequest++}`;
      const issue = validate(request.scope);
      const capability = decision(request.scope);
      const invalidHint = request.action === 'hint' && (!request.message.trim() || request.message.length > 1000);
      const key = `${commandScopeKey(request.scope)}:${request.action}`;
      const duplicate = [...pending.values()].some((item) => item.key === key);
      if (issue || capability.state !== 'allowed' || invalidHint || duplicate) {
        const denied = result(requestId, request, issue?.status ?? 'denied', issue?.message ?? (duplicate ? 'Request already pending for this scoped action.' : invalidHint ? 'Hint must contain 1–1000 characters; do not include secrets.' : capability.reason));
        results = [...results, denied].slice(-20); publish();
        return Promise.resolve(denied);
      }
      const submittedActor = actorKey;
      return new Promise<CampaignCommandResult>((resolve) => {
        const finish = (outcome: Exclude<DemoCommandScenario, 'pending'>) => {
          if (!pending.has(requestId)) return;
          pending.delete(requestId);
          const currentIssue = validate(request.scope);
          const currentCapability = decision(request.scope);
          const status = submittedActor !== actorKey ? 'stale' : currentIssue?.status ?? (currentCapability.state !== 'allowed' ? 'denied' : outcome);
          const message = submittedActor !== actorKey ? 'Simulated actor changed; review the request again.' : currentIssue?.message ?? (currentCapability.state !== 'allowed' ? currentCapability.reason
            : status === 'acknowledged' ? `Simulated ${request.action} request acknowledged. No real worker state changed; source state remains authoritative.`
              : status === 'stale' ? 'Simulated stale revision. Refresh context and review; no automatic retry.'
                : status === 'denied' ? 'Simulated server denial. No real request was sent.' : 'Simulated delivery failure. No real request was sent.');
          const response = result(requestId, request, status, message);
          results = [...results, response].slice(-20); publish(); resolve(response);
        };
        pending.set(requestId, { key, finish }); publish();
        if (scenario !== 'pending') { const outcome = scenario; queueMicrotask(() => finish(outcome)); }
      });
    },
    resolvePending: (outcome = 'acknowledged') => { for (const item of [...pending.values()]) item.finish(outcome); },
    reset: () => {
      for (const item of [...pending.values()]) item.finish('denied');
      actorKey = 'viewer'; scenario = 'acknowledged'; results = []; publish();
    },
  };
}
