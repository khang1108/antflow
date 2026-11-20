export type SessionStatus =
  | 'queued'
  | 'running'
  | 'awaiting_approval'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface SessionMessage {
  id: string;
  sender: 'human' | 'worker' | 'system';
  authorName: string;
  body: string;
  createdAt: string;
}

export interface WorkSession {
  id: string;
  orgId: string;
  workerId: string;
  assignmentId?: string;
  title: string;
  project: string;
  providerAdapter: string;
  runtimeSessionId?: string;
  environmentId: string;
  status: SessionStatus;
  eventCursor?: string;
  messages: SessionMessage[];
  artifactIds: string[];
  startedAt: string;
  updatedAt: string;
  endedAt?: string;
}

export type RuntimeEventType =
  | 'SESSION_STARTED'
  | 'TOOL_REQUESTED'
  | 'APPROVAL_REQUIRED'
  | 'ARTIFACT_CREATED'
  | 'TASK_COMPLETED'
  | 'SESSION_FAILED'
  | 'SESSION_CANCELLED';

export interface RuntimeEvent {
  id: string;
  orgId: string;
  sessionId: string;
  workerId: string;
  assignmentId?: string;
  sequence: number;
  idempotencyKey: string;
  eventType: RuntimeEventType;
  origin: 'control_plane' | 'runtime_adapter' | 'demo_seed';
  payload: Record<string, unknown>;
  timestamp: string;
}
