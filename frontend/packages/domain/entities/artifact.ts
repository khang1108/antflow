export type ArtifactKind =
  | 'document'
  | 'report'
  | 'pr'
  | 'diff'
  | 'dataset'
  | 'incident'
  | 'other';

export type ArtifactReviewStatus = 'pending' | 'approved' | 'changes_requested';

export interface WorkArtifact {
  id: string;
  orgId: string;
  sessionId: string;
  assignmentId?: string;
  workerId: string;
  title: string;
  kind: ArtifactKind;
  uri: string;
  checksum: string;
  provenance: string;
  reviewStatus: ArtifactReviewStatus;
  createdAt: string;
}

export type PullRequestStatus = 'draft' | 'review' | 'approved' | 'merged' | 'closed';

export interface PullRequestRecord {
  id: string;
  orgId: string;
  number: number;
  repo: string;
  title: string;
  workerId: string;
  assignmentId?: string;
  branch: string;
  checksSummary: string;
  status: PullRequestStatus;
  sourceMode: 'demo' | 'github';
}
