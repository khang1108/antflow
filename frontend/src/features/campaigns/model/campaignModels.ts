// Presentation records the Swarm view projects over; built from the real campaign detail by
// `campaignRealAdapter.ts`. Times (`*At: number`) are positions in the campaign's recorded event order.
export interface EvidenceRef {
  id: string;
  label: string;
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
  /** arbiter-judge sessions that ruled on this candidate. */
  judgeSessionIds: readonly string[];
  updates: readonly {
    recordedAt: number;
    state: 'exploring' | 'awaiting_judge' | 'confirmed' | 'ruled_out' | 'inconclusive';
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
