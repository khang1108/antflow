import type { CampaignFocusKind } from './campaignFocus';
import type { projectCampaign } from './campaignWorkspace';

export interface RecordedActivityFocus { kind: CampaignFocusKind; id: string }
export function latestRecordedActivityFocus(snapshot: ReturnType<typeof projectCampaign>): RecordedActivityFocus | null {
  const event = snapshot.events.at(-1);
  if (!event) return null;
  const artifactId = event.artifactIds?.find((id) => snapshot.remediation.some((branch) => branch.artifacts.some((artifact) => artifact.id === id)));
  if (artifactId) return { kind: 'artifact', id: artifactId };
  const candidateId = event.candidateIds?.find((id) => snapshot.candidates.some((candidate) => candidate.id === id));
  if (candidateId) return { kind: 'candidate', id: candidateId };
  const branch = snapshot.remediation.find((item) => item.id === event.branchId);
  if (branch && snapshot.candidates.some((candidate) => candidate.id === branch.candidateId)) return { kind: 'candidate', id: branch.candidateId };
  if (event.sessionId && snapshot.sessions.some((session) => session.id === event.sessionId)) return { kind: 'session', id: event.sessionId };
  const taskId = event.taskIds?.find((id) => snapshot.tasks.some((task) => task.id === id));
  if (taskId) return { kind: 'task', id: taskId };
  const observationId = event.observationIds?.find((id) => snapshot.observations.some((observation) => observation.id === id));
  return observationId ? { kind: 'observation', id: observationId } : null;
}
