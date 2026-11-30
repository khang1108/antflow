import { DEMO_CAMPAIGNS } from './campaignDemo';
import type { CampaignRecord } from '../model/campaignWorkspace';
import { createVerificationSample, type VerificationScenario } from './campaignVerificationSamples';
import { createAdvisorySample } from './campaignAdvisoryDemo';
import { createRemediationSample } from './campaignRemediationDemo';
import { createLifecycleSample } from './campaignLifecycleDemo';
import type { AdvisoryScenario, CampaignTarget } from '../model/campaignModels';
import type { CampaignWorkerIdentity } from '../model/campaignWorkers';

export type CampaignSourceStatus =
  | 'loading' | 'empty' | 'unavailable' | 'disconnected' | 'stale' | 'ready';

export interface CampaignSourceSnapshot {
  status: CampaignSourceStatus;
  campaigns: readonly CampaignRecord[];
  targets?: readonly CampaignTarget[];
  workers?: readonly CampaignWorkerIdentity[];
}

// A BE adapter must validate/redact DTOs and reconcile transport before publishing here.
// This boundary is observation-only: selecting/replaying never calls an execution API.
export interface CampaignSource {
  getSnapshot: () => CampaignSourceSnapshot;
  subscribe: (listener: () => void) => () => void;
}

export interface DemoCampaignControls {
  enable: () => void;
  reset: () => void;
  setScenario: (status: CampaignSourceStatus) => void;
  appendRecord: (campaignId: string) => void;
  completeCampaign: (campaignId: string) => void;
  addCampaign: () => void;
  addVerificationSample: (scenario: VerificationScenario) => void;
  addAdvisorySample: (scenario: AdvisoryScenario) => void;
  addRemediationSample: () => void;
  addLifecycleSample: () => void;
}

// Manual, deterministic lifecycle simulation. No timers, network, SSE or reconnect claims.
export function createDemoCampaignSource(): CampaignSource & DemoCampaignControls {
  let snapshot: CampaignSourceSnapshot = { status: 'disconnected', campaigns: [] };
  let enabled = false;
  let campaigns: readonly CampaignRecord[] = [];
  let targets: readonly CampaignTarget[] = [];
  let nextRun = 1;
  const listeners = new Set<() => void>();
  const publish = (status: CampaignSourceStatus) => {
    snapshot = {
      status,
      campaigns: ['ready', 'stale', 'disconnected'].includes(status) ? campaigns : [],
      targets,
      workers: enabled ? [{ id: 'demo-worker-blue', label: 'Blue Patcher · Demo' }] : [],
    };
    listeners.forEach((listener) => listener());
  };
  const update = (campaignId: string, change: (record: CampaignRecord) => CampaignRecord) => {
    if (!enabled || snapshot.status !== 'ready') return;
    campaigns = campaigns.map((campaign) => campaign.id === campaignId ? change(campaign) : campaign);
    publish('ready');
  };
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    enable: () => {
      enabled = true;
      campaigns = DEMO_CAMPAIGNS;
      targets = DEMO_CAMPAIGNS.flatMap((record) => record.demoTargetId ? [{ id: record.demoTargetId, label: record.target, revision: 'demo-target:1', state: 'active' as const }] : []);
      nextRun = 1;
      publish('ready');
    },
    reset: () => {
      enabled = false;
      campaigns = [];
      targets = [];
      publish('disconnected');
    },
    setScenario: (status) => { if (enabled) publish(status); },
    appendRecord: (campaignId) => update(campaignId, (campaign) => ({
      ...campaign,
      events: [...campaign.events, {
        id: `${campaign.id}-record-${campaign.events.length}`,
        time: '09:43:00',
        actor: 'Demo source',
        title: 'Additional sample record',
        detail: 'Recorded lifecycle update only. No tool, HTTP request or verifier was executed.',
      }],
    })),
    completeCampaign: (campaignId) => update(campaignId, (campaign) => campaign.status !== 'Running' ? campaign : ({
      ...campaign,
      status: 'Completed',
      outcome: 'Discovery ended in demo · downstream remediation is independent',
      sessions: campaign.sessions.map((session) => ({
        ...session,
        finishedAt: session.finishedAt ?? campaign.events.length,
      })),
      events: [...campaign.events, {
        id: `${campaign.id}-record-${campaign.events.length}`,
        time: '09:43:00',
        actor: 'Demo source',
        title: 'Discovery completed in demo',
        detail: 'Local lifecycle transition only. No new verification or remediation outcome.',
      }],
    })),
    addAdvisorySample: (scenario) => {
      if (!enabled || snapshot.status !== 'ready') return;
      campaigns = [...campaigns, createAdvisorySample(DEMO_CAMPAIGNS[0], scenario, `demo-advisory-${nextRun++}`)];
      publish('ready');
    },
    addVerificationSample: (scenario) => {
      if (!enabled || snapshot.status !== 'ready') return;
      const sample = createVerificationSample(DEMO_CAMPAIGNS[0], scenario, `demo-verifier-${nextRun++}`);
      campaigns = [...campaigns, sample];
      publish('ready');
    },
    addLifecycleSample: () => {
      if (!enabled || snapshot.status !== 'ready') return;
      campaigns = [...campaigns, createLifecycleSample(DEMO_CAMPAIGNS[0], `demo-lifecycle-${nextRun++}`)];
      publish('ready');
    },
    addRemediationSample: () => {
      if (!enabled || snapshot.status !== 'ready') return;
      campaigns = [...campaigns, createRemediationSample(DEMO_CAMPAIGNS[0], `demo-remediation-${nextRun++}`)];
      publish('ready');
    },
    addCampaign: () => {
      if (!enabled || snapshot.status !== 'ready') return;
      const id = `demo-new-${nextRun++}`;
      targets = [...targets, { id: `${id}-target`, label: `Sample Service ${nextRun - 1}`, revision: 'demo-target:1', state: 'active' }];
      campaigns = [...campaigns, {
        id,
        title: 'New sample discovery',
        demoTargetId: `${id}-target`,
        target: `Sample Service ${nextRun - 1}`,
        source: 'Audit',
        status: 'Running',
        outcome: 'Waiting for the first recorded event',
        sessions: [],
        events: [],
      }];
      publish('ready');
    },
  };
}
