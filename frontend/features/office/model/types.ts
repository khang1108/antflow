export type WorkerStatus =
  | 'offline'
  | 'idle'
  | 'working'
  | 'collaborating'
  | 'meeting'
  | 'waiting'
  | 'completed'
  | 'error'
  | 'unknown';

export type LogicalAction =
  | 'idle'
  | 'walk'
  | 'sit'
  | 'work'
  | 'talk'
  | 'struggle'
  | 'fall';

export type ZoneId =
  | 'workstations_a'
  | 'workstations_b'
  | 'meeting_room'
  | 'collab_hub'
  | 'review_corner'
  | 'coffee_corner'
  | 'entrance_corridor';

export type ConnectionState = 'live' | 'reconnecting' | 'disconnected';

export type AnchorInteractionType =
  | 'desk'
  | 'seat'
  | 'meeting'
  | 'collab'
  | 'review'
  | 'break'
  | 'queue';

export interface WorldAnchor {
  id: string;
  zoneId: ZoneId;
  position: { x: number; y: number; z: number };
  rotationY: number;
  interactionType: AnchorInteractionType;
  pairedAnchorId?: string;
}

export interface OfficeActivityEntry {
  id: string;
  timestamp: string;
  workerId: string;
  workerName: string;
  status: WorkerStatus;
  summary: string;
  source: 'studio';
}

export interface OfficeWorker {
  workerId: string;
  displayName: string;
  role: string;
  department: string;
  characterId: string;
  deskAnchorId: string;
  seatAnchorId: string;
  status: WorkerStatus;
  avatarUrl?: string;
  initials: string;
  accountableHumanName?: string;
  activeTaskId?: string;
  activeTaskTitle?: string;
  activeSessionId?: string;
  activityLabel?: string;
  lastUpdatedAt: string;
  errorMessage?: string;
  recentEvents: OfficeActivityEntry[];
}

export interface OfficeWorkerEvent {
  eventId: string;
  timestamp: string;
  workerId: string;
  sessionId?: string;
  taskId?: string;
  taskTitle?: string;
  status: WorkerStatus;
  activity?: string;
  message?: string;
  source: 'studio';
}

export interface TaskCommand {
  workerId: string;
  title: string;
  instructions: string;
  priority: 'low' | 'normal' | 'high' | 'critical';
  project: string;
  idempotencyKey: string;
}

export interface TaskAck {
  taskId: string;
  workerId: string;
  status: 'accepted';
  acceptedAt: string;
  message: string;
}

export interface ProjectedWorkerLabel {
  workerId: string;
  x: number;
  y: number;
  visible: boolean;
  status: WorkerStatus;
  displayName: string;
  badgeIcon?: 'work' | 'talk' | 'wait' | 'error' | 'done';
}
