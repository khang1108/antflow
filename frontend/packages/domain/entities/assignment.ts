export type AssignmentState =
  | 'backlog'
  | 'running'
  | 'blocked'
  | 'done'
  | 'cancelled';

export type AssignmentPriority = 'low' | 'normal' | 'high' | 'critical';

export interface Assignment {
  id: string;
  orgId: string;
  workerId: string;
  requestedByHumanId: string;
  title: string;
  businessGoal: string;
  project: string;
  acceptanceCriteria: string[];
  priority: AssignmentPriority;
  state: AssignmentState;
  dueAt?: string;
  createdAt: string;
  updatedAt: string;
}
