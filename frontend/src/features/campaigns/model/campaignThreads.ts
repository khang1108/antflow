import type { projectCampaign } from './campaignWorkspace';

type Snapshot = ReturnType<typeof projectCampaign>;
export function recordedThread(snapshot: Snapshot, eventId: string | null) {
  const selected = snapshot.events.find((event) => event.id === eventId);
  if (!selected) return null;
  const linked = Boolean(selected.sessionId || selected.artifactIds?.length || selected.taskIds?.length || selected.candidateIds?.length || selected.observationIds?.length || selected.branchId);
  if (!linked) return null;
  const events = selected.threadId ? snapshot.events.filter((event) => event.threadId === selected.threadId) : [selected];
  return { selected, events, explicitGroup: Boolean(selected.threadId), artifactIds: [...new Set(events.flatMap((event) => event.artifactIds ?? []))] };
}
