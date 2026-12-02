import type { OfficeWorker, WorkerStatus } from '../../model/types';
import type { WarRoomMessage } from '../../state/warRoomChat';

export const renderingStatuses: WorkerStatus[] = [
  'offline', 'idle', 'working', 'collaborating', 'meeting',
  'waiting', 'completed', 'error', 'unknown',
];

export function renderingWorker(status: WorkerStatus, index = 0): OfficeWorker {
  return {
    workerId: `run-${index}`,
    displayName: `Agent ${index}`,
    role: index % 2 === 0 ? 'Red Team' : 'Blue Team',
    modelLabel: 'Test model',
    department: 'Security Operations',
    characterId: 'office-char-01',
    deskAnchorId: 'desk-a-01',
    seatAnchorId: 'seat-a-01',
    stageRoom: index % 2 === 0 ? 'red' : 'blue',
    assignedTargetId: index % 2 === 0 ? 'target-1' : undefined,
    deploymentMode: index % 3 === 0 ? 'field' : index % 3 === 1 ? 'holo_relay' : 'hq',
    status,
    initials: 'AG',
    avatarUrl: index === 1 ? '/agent.png' : undefined,
    accountableHumanName: index === 0 ? 'Owner' : undefined,
    activeTaskId: index === 0 ? 'task-1' : undefined,
    activeTaskTitle: index === 0 ? 'Review target' : undefined,
    activityLabel: status === 'idle' ? undefined : 'Inspecting target',
    errorMessage: status === 'error' ? 'Connection failed' : undefined,
    lastUpdatedAt: '2026-12-02T12:00:00Z',
    recentEvents: index === 0 ? Array.from({ length: 10 }, (_, eventIndex) => ({
      id: `event-${eventIndex}`,
      timestamp: '2026-12-02T12:00:00Z',
      workerId: `run-${index}`,
      workerName: `Agent ${index}`,
      status,
      summary: `Event ${eventIndex}`,
      source: 'studio' as const,
    })) : [],
  };
}

export const renderingMessages: WarRoomMessage[] = Array.from({ length: 12 }, (_, index) => ({
  id: `message-${index}`,
  incidentId: index < 6 ? 'incident-12345678901234567890' : 'incident-2',
  incidentTitle: index < 6 ? 'Incident title' : '',
  sequenceNumber: index,
  timestamp: index < 8 ? '2026-12-01T12:00:00Z' : '2026-12-02T12:00:00Z',
  roleTitle: index < 4 ? 'Red Team' : index < 8 ? 'Blue Team' : 'Unknown Agent',
  eventType: 'TOOL_RESULT',
  tone: (['info', 'action', 'warn', 'success', 'danger'] as const)[index % 5]!,
  text: `Redacted message ${index}`,
  modelId: index % 2 === 0 ? 'Test model' : undefined,
  tokens: index % 2 === 0 ? 1200 : undefined,
}));
