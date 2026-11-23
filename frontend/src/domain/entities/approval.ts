export type ApprovalState =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'expired'
  | 'consumed';

export type ApprovalRiskLevel = 'low' | 'medium' | 'high' | 'critical';

export interface ApprovalRequest {
  id: string;
  orgId: string;
  workerId: string;
  sessionId: string;
  assignmentId?: string;
  title: string;
  description: string;
  requestedActionHash: string;
  toolName: string;
  resourceScope: string[];
  riskLevel: ApprovalRiskLevel;
  policyVersion: string;
  expiresAt: string;
  state: ApprovalState;
  singleUseGrantId?: string;
  decidedByHumanId?: string;
  decidedAt?: string;
  requestedAt: string;
}
