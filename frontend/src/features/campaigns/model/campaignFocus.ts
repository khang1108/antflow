import type { CampaignWorkspaceState, projectCampaign } from './campaignWorkspace';

export type CampaignFocusKind = 'session' | 'task' | 'candidate' | 'observation' | 'evidence' | 'artifact';
type Snapshot = ReturnType<typeof projectCampaign>;

// Only follows explicit, cursor-visible relationships inside the selected campaign.
export function deriveCampaignFocus(snapshot: Snapshot, state: CampaignWorkspaceState) {
  const entries: readonly [CampaignFocusKind, string | null][] = [
    ['session', state.focusedSessionId], ['candidate', state.focusedCandidateId],
    ['observation', state.focusedObservationId], ['task', state.focusedTaskId], ['evidence', state.focusedEvidenceId], ['artifact', state.focusedArtifactId],
  ];
  const selected = entries.find(([, id]) => typeof id === 'string');
  if (!selected || selected[1] === null) return null;
  const [kind, id] = selected;
  const sessions = new Set<string>();
  const tasks = new Set<string>();
  const candidates = new Set<string>();
  const observations = new Set<string>();
  const evidence = new Set<string>();
  const artifacts = new Set<string>();
  let label: string | undefined;

  if (kind === 'session') {
    const session = snapshot.sessions.find((item) => item.id === id);
    label = session?.role;
    if (session) {
      sessions.add(id);
      session.taskIds?.forEach((ref) => tasks.add(ref));
      snapshot.tasks.filter((task) => task.sessionIds.includes(id)).forEach((task) => tasks.add(task.id));
      snapshot.candidates.filter((candidate) => candidate.sessionIds.includes(id)).forEach((candidate) => candidates.add(candidate.id));
      snapshot.observations.filter((item) => item.publisherSessionId === id || item.consumers.some((consumer) => consumer.sessionId === id)).forEach((item) => observations.add(item.id));
    }
  } else if (kind === 'candidate') {
    const candidate = snapshot.candidates.find((item) => item.id === id);
    label = candidate?.title;
    if (candidate) { candidates.add(id); candidate.taskIds.forEach((ref) => tasks.add(ref)); candidate.sessionIds.forEach((ref) => sessions.add(ref)); }
  } else if (kind === 'task') {
    const task = snapshot.tasks.find((item) => item.id === id);
    label = task?.purpose;
    if (task) { tasks.add(id); task.sessionIds.forEach((ref) => sessions.add(ref)); task.candidateIds.forEach((ref) => candidates.add(ref)); }
  } else if (kind === 'observation') {
    const observation = snapshot.observations.find((item) => item.id === id);
    label = observation?.summary;
    if (observation) {
      observations.add(id);
      sessions.add(observation.publisherSessionId);
      observation.consumers.forEach((consumer) => { sessions.add(consumer.sessionId); tasks.add(consumer.taskId); });
    }
  } else if (kind === 'artifact') {
    const branch = snapshot.remediation.find((item) => item.artifacts.some((artifact) => artifact.id === id));
    const artifact = branch?.artifacts.find((item) => item.id === id);
    label = artifact?.label;
    if (artifact && branch) { artifacts.add(id); candidates.add(branch.candidateId); branch.lineage?.forEach((link) => sessions.add(link.sessionId)); }
  } else {
    const ref = snapshot.evidence.find((item) => item.id === id);
    label = ref?.label;
    if (ref) {
      evidence.add(id);
      snapshot.observations.filter((item) => item.evidenceIds.includes(id)).forEach((item) => observations.add(item.id));
      snapshot.verifiers.filter((run) => run.checks.some((check) => check.evidenceIds.includes(id))).forEach((run) => candidates.add(run.candidateId));
      snapshot.attempts.filter((attempt) => attempt.result?.evidenceIds.includes(id)).forEach((attempt) => candidates.add(attempt.candidateId));
    }
  }

  if (label !== undefined) {
    // A shared observation does not make sibling candidates related to a candidate focus.
    // Only an observation focus traverses its actually recorded consumer tasks.
    snapshot.tasks.filter((task) => tasks.has(task.id)).forEach((task) => {
      task.observationIds.forEach((ref) => observations.add(ref));
      if (kind !== 'candidate' && kind !== 'artifact') task.candidateIds.forEach((ref) => candidates.add(ref));
    });
    snapshot.candidates.filter((candidate) => candidates.has(candidate.id)).forEach((candidate) => {
      candidate.sessionIds.forEach((ref) => sessions.add(ref));
      candidate.taskIds.forEach((ref) => tasks.add(ref));
    });
    snapshot.observations.filter((observation) => observations.has(observation.id)).forEach((observation) => {
      observation.evidenceIds.forEach((ref) => evidence.add(ref));
      if (kind === 'evidence') {
        sessions.add(observation.publisherSessionId);
        observation.consumers.forEach((consumer) => { sessions.add(consumer.sessionId); tasks.add(consumer.taskId); });
      }
    });
    if (kind === 'candidate') snapshot.remediation.filter((branch) => branch.candidateId === id).forEach((branch) => {
      branch.artifacts.forEach((artifact) => artifacts.add(artifact.id));
      branch.lineage?.forEach((link) => sessions.add(link.sessionId));
    });
    snapshot.verifiers.filter((run) => candidates.has(run.candidateId)).forEach((run) => run.checks.forEach((check) => check.evidenceIds.forEach((ref) => evidence.add(ref))));
    snapshot.attempts.filter((attempt) => candidates.has(attempt.candidateId)).forEach((attempt) => attempt.result?.evidenceIds.forEach((ref) => evidence.add(ref)));
  }

  return {
    kind, id, available: label !== undefined,
    label: label ?? `Selected ${kind} unavailable in this snapshot`,
    sessionIds: [...sessions], taskIds: [...tasks], candidateIds: [...candidates],
    observationIds: [...observations], evidenceIds: [...evidence], artifactIds: [...artifacts],
  };
}

export function eventMatchesFocus(event: Snapshot['events'][number], focus: ReturnType<typeof deriveCampaignFocus>) {
  if (!focus) return true;
  if (!focus.available) return false;
  if (focus.kind === 'session') return event.sessionId === focus.id;
  if (focus.kind === 'artifact') return event.artifactIds?.includes(focus.id) ?? false;
  return Boolean(event.sessionId && focus.sessionIds.includes(event.sessionId)) ||
    Boolean(event.taskIds?.some((id) => focus.taskIds.includes(id))) ||
    Boolean(event.candidateIds?.some((id) => focus.candidateIds.includes(id))) ||
    Boolean(event.observationIds?.some((id) => focus.observationIds.includes(id)));
}
