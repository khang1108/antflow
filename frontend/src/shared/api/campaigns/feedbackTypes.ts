
// Engineer-in-the-loop surface (Red Team Engine v2, Phase 8): finding feedback, business
// invariants, and the read-only campaign blackboard. Mirrors backend api/v1/security/campaigns.routes.ts.

export type FindingFeedbackVerdict = 'true_positive' | 'false_positive' | 'accepted_risk' | 'duplicate';

export interface FindingFeedbackDto {
  id: string;
  incidentId: string;
  verdict: FindingFeedbackVerdict;
  note: string | null;
  duplicateOfIncidentId: string | null;
  actorId: string;
  createdAt: string;
}

export interface RecordFindingFeedbackInputDto {
  verdict: FindingFeedbackVerdict;
  note?: string;
  duplicateOfIncidentId?: string;
}

export interface BusinessInvariantDto {
  id: string;
  targetId: string;
  statement: string;
  declaredBy: string;
  /** Scenario uses {{principal:x}} placeholders; real credentials never leave the backend. */
  frozenCheck: { composedByAgent: string; frozenAt: string; scriptSha256: string } | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MissedBugReportDto {
  id: string;
  targetId: string;
  reportedBy: string;
  title: string;
  vulnClass: string;
  route: string | null;
  description: string;
  createdAt: string;
}

export interface ReportMissedBugInputDto {
  title: string;
  vulnClass: string;
  route?: string;
  description: string;
}
