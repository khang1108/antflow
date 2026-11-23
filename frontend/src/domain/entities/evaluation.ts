export type EvaluationOutcome = 'pass' | 'fail' | 'not_applicable';

export interface Evaluation {
  id: string;
  orgId: string;
  workerId: string;
  assignmentId: string;
  criterionId: string;
  score?: number;
  outcome: EvaluationOutcome;
  evidenceRefs: string[];
  reviewerId?: string;
  measurementVersion: string;
  createdAt: string;
}
