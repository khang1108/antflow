// Consumed presentation records, not official backend DTOs. All sample results are synthetic.
export interface CampaignTarget { id: string; label: string; revision: string; state?: 'active' | 'inactive' | 'unknown'; orgId?: string; commitSha?: string }

export const ADVISORY_SCENARIOS = [
  'not_present', 'present_not_reachable', 'reachable_not_triggerable', 'exploitable',
  'inconclusive', 'infrastructure_error', 'budget_exhausted', 'missing-dependency-evidence', 'control-disproved', 'cancelled',
] as const;
export type AdvisoryScenario = typeof ADVISORY_SCENARIOS[number];

export type AdvisoryOutcome = 'not_present' | 'present_not_reachable' | 'reachable_not_triggerable' | 'exploitable';
export type AdvisoryStageId = 'installed' | 'reachable' | 'triggerable' | 'independently_exploitable';

export type AdvisoryResult = { recordedAt: number; reason: string } & (
  | { kind: 'outcome'; outcome: AdvisoryOutcome; vexRef?: string; candidateId?: string; verifierRunId?: string }
  | { kind: 'inconclusive' | 'infrastructure_error' | 'budget_exhausted' }
);

export interface AdvisoryAssessment {
  recordedAt: number;
  advisoryRef: string;
  targetRef: string;
  stages: readonly {
    id: AdvisoryStageId;
    recordedAt: number;
    state: 'yes' | 'no' | 'unavailable' | 'failed' | 'not_run';
    reason: string;
    evidenceIds: readonly string[];
  }[];
  result?: AdvisoryResult;
}

export interface ImpactAssessment {
  recordedAt: number;
  facts: readonly {
    id: string;
    recordedAt: number;
    dimension: 'breadth' | 'depth' | 'quantification' | 'auth' | 'scope' | 'data_class' | 'money';
    label: string;
    value: number | string | null;
    unit?: string;
    method?: string;
    sampleSize?: number;
    measuredAt?: string;
    sourceRef?: string;
    conditions?: string;
  }[];
  severity?: { recordedAt: number; label: 'informational' | 'low' | 'medium' | 'high' | 'critical'; rationale: string; sourceRef: string };
}

export interface ExecutionContext {
  availableAt: number;
  revision: string;
  instance: { id: string; kind: 'exploration' | 'confirmation'; resetRef?: string };
  services: readonly { id: string; label: string; recordedAt: number; inventorySource: 'graph' | 'openapi' | 'observed'; endpoints: readonly string[] }[];
  graph?: {
    level: 'L1' | 'L2';
    revision: string;
    nodes: readonly { id: string; serviceId: string; label: string; kind: 'service' | 'route' | 'handler' | 'storage'; recordedAt: number; taskIds: readonly string[]; candidateIds: readonly string[] }[];
    edges: readonly { id: string; source: string; target: string; recordedAt: number }[];
  };
  actions: readonly { id: string; serviceId: string; recordedAt: number; kind: 'tool' | 'http' | 'graph'; summary: string; nodeId?: string; traceRef?: string; taskIds: readonly string[]; candidateIds: readonly string[] }[];
}

export interface EvidenceRef {
  id: string;
  label: string;
  // No raw held-out payloads, credentials or private model reasoning in this model.
  summary?: string;
  availableAt: number;
}

export interface CoverageRecord {
  id: string;
  version: string;
  recordedAt: number;
  applicability: 'applicable' | 'not_applicable' | 'unknown';
  reason: string;
  results: readonly {
    recordedAt: number;
    result: 'not_run' | 'passed' | 'no_finding' | 'incomplete' | 'failed';
    reason: string;
    evidenceIds: readonly string[];
  }[];
}

export interface InvestigationTask {
  id: string;
  purpose: string;
  createdAt: number;
  sessionIds: readonly string[];
  observationIds: readonly string[];
  candidateIds: readonly string[];
  updates: readonly { recordedAt: number; state: 'waiting' | 'running' | 'completed' | 'failed'; summary: string }[];
}

export interface ObservationRecord {
  id: string;
  publishedAt: number;
  publisherSessionId: string;
  summary: string;
  evidenceIds: readonly string[];
  consumers: readonly { recordedAt: number; sessionId: string; taskId: string }[];
}

export interface CandidateRecord {
  id: string;
  title: string;
  vulnerabilityClass: string;
  discoveredAt: number;
  playbookIds: readonly string[];
  taskIds: readonly string[];
  sessionIds: readonly string[];
  attemptIds: readonly string[];
  verifierRunIds: readonly string[];
  updates: readonly {
    recordedAt: number;
    state: 'exploring' | 'awaiting_verifier' | 'confirmed' | 'ruled_out' | 'inconclusive';
    summary: string;
  }[];
}

export interface AttemptRecord {
  id: string;
  candidateId: string;
  sessionId: string;
  startedAt: number;
  kind: 'probe' | 'exploit' | 'verification';
  // End information is a separately visible fact, not metadata exposed at start.
  result?: { recordedAt: number; outcome: 'failed' | 'submitted' | 'disproved'; summary: string; evidenceIds: readonly string[] };
}

export interface VerifierRecord {
  id: string;
  candidateId: string;
  startedAt: number;
  instance: 'exploration' | 'confirmation';
  reset?: { recordedAt: number; ref: string };
  oracle?: {
    recordedAt: number;
    source: 'reviewed_invariant' | 'playbook' | 'red_authored';
    ref: string;
    hash?: string;
    confidence: 'standard' | 'lower';
    invariantReview?: 'not_frozen' | 'not_reviewed' | 'rejected' | 'usable';
  };
  checks: readonly {
    id: string;
    kind: 'clean' | 'exploit' | 'control';
    label: string;
    recordedAt: number;
    outcome: 'false' | 'true' | 'failed' | 'not_run';
    independent: boolean;
    evidenceIds: readonly string[];
  }[];
  verdict?: {
    recordedAt: number;
    outcome: 'confirmed' | 'disproved' | 'inconclusive';
    reason: string;
    findingId?: string;
  };
}
