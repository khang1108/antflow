import type { VerifierRecord } from './campaignModels';
import { projectExecution } from './campaignExecution';
import { projectAssessments } from './campaignAssessment';
import { projectRemediation } from './campaignRemediation';
import { confirmationDisplayIssue } from './campaignVerification';
import type { CampaignRecord } from './campaignWorkspace';

// A reference known to exist later is omitted. A genuinely dangling reference remains inspectable
// as unavailable; it must not resolve against another campaign or a global cache.
function visibleRefs(ids: readonly string[], all: readonly { id: string }[], visible: readonly { id: string }[]) {
  return ids.filter((id) => !all.some((item) => item.id === id) || visible.some((item) => item.id === id));
}

export function projectInvestigation(campaign: CampaignRecord, sequence: number) {
  const allCandidates = campaign.candidates ?? [];
  const allTasks = campaign.tasks ?? [];
  const allObservations = campaign.observations ?? [];
  const allEvidence = campaign.evidence ?? [];
  const allAttempts = campaign.attempts ?? [];
  const allVerifiers = campaign.verifiers ?? [];
  const evidence = allEvidence.filter((item) => item.availableAt <= sequence);
  const visibleCandidates = allCandidates.filter((item) => item.discoveredAt <= sequence);
  const visibleTasks = allTasks.filter((item) => item.createdAt <= sequence);
  const visibleObservations = allObservations.filter((item) => item.publishedAt <= sequence);
  const visibleAttempts = allAttempts.filter((item) => item.startedAt <= sequence);
  const visibleVerifiers = allVerifiers.filter((item) => item.startedAt <= sequence);
  const visibleSessions = campaign.sessions.filter((session) => session.startedAt <= sequence);
  const evidenceRefs = (ids: readonly string[]) => visibleRefs(ids, allEvidence, evidence);

  const verifiers = visibleVerifiers.map((run): VerifierRecord => {
    const { reset, oracle, verdict, ...base } = run;
    return {
      ...base,
      ...(reset && reset.recordedAt <= sequence ? { reset } : {}),
      ...(oracle && oracle.recordedAt <= sequence ? { oracle } : {}),
      ...(verdict && verdict.recordedAt <= sequence ? { verdict } : {}),
      checks: run.checks.filter((check) => check.recordedAt <= sequence)
        .map((check) => ({ ...check, evidenceIds: evidenceRefs(check.evidenceIds) })),
    };
  });
  const candidates = visibleCandidates.map((candidate) => ({
    ...candidate,
    updates: candidate.updates.filter((update) => update.recordedAt <= sequence),
    taskIds: visibleRefs(candidate.taskIds, allTasks, visibleTasks),
    sessionIds: visibleRefs(candidate.sessionIds, campaign.sessions, visibleSessions),
    attemptIds: visibleRefs(candidate.attemptIds, allAttempts, visibleAttempts),
    verifierRunIds: visibleRefs(candidate.verifierRunIds, allVerifiers, visibleVerifiers),
  }));
  const confirmedCandidates = candidates.filter((candidate) => verifiers.some((run) =>
    run.candidateId === candidate.id && run.verdict?.outcome === 'confirmed' &&
    confirmationDisplayIssue(run, campaign.tier) === null));
  const knownFindingIds = allVerifiers.flatMap((run) => run.verdict?.findingId ? [{ id: run.verdict.findingId }] : []);
  const visibleFindingIds = verifiers.flatMap((run) => run.verdict?.findingId ? [{ id: run.verdict.findingId }] : []);
  const observations = visibleObservations.map((observation) => ({
    ...observation,
    evidenceIds: evidenceRefs(observation.evidenceIds),
    consumers: observation.consumers.filter((consumer) => consumer.recordedAt <= sequence),
  }));
  const tasks = visibleTasks.map((task) => ({
    ...task,
    updates: task.updates.filter((update) => update.recordedAt <= sequence),
    sessionIds: visibleRefs(task.sessionIds, campaign.sessions, visibleSessions),
    observationIds: visibleRefs(task.observationIds, allObservations, visibleObservations),
    candidateIds: visibleRefs(task.candidateIds, allCandidates, visibleCandidates),
  }));
  const attempts = visibleAttempts.map((attempt) => {
    const { result, ...base } = attempt;
    return { ...base, ...(result && result.recordedAt <= sequence
      ? { result: { ...result, evidenceIds: evidenceRefs(result.evidenceIds) } } : {}) };
  });
  const coverage = (campaign.coverage ?? []).filter((row) => row.recordedAt <= sequence).map((row) => ({
    ...row,
    results: row.results.filter((result) => result.recordedAt <= sequence)
      .map((result) => ({ ...result, evidenceIds: evidenceRefs(result.evidenceIds) })),
  }));
  const applicable = coverage.filter((row) => row.applicability === 'applicable');
  const sessions = visibleSessions.map((session) => {
    const { finishedAt, taskIds, ...base } = session;
    return {
      ...base,
      ...(finishedAt !== undefined && finishedAt <= sequence ? { finishedAt } : {}),
      ...(taskIds ? { taskIds: visibleRefs(taskIds, allTasks, visibleTasks) } : {}),
    };
  });
  const remediation = projectRemediation(campaign, sequence, verifiers.flatMap((run) => run.verdict?.outcome === 'confirmed' && run.verdict.findingId && confirmedCandidates.some((candidate) => candidate.id === run.candidateId) && confirmationDisplayIssue(run, campaign.tier) === null ? [{ findingId: run.verdict.findingId, candidateId: run.candidateId }] : []));
  const knownIncidents = (campaign.remediation ?? []).flatMap((branch) => branch.incident ? [{ id: branch.incident.id }] : []);
  const visibleIncidents = remediation.flatMap((branch) => branch.incident ? [{ id: branch.incident.id }] : []);
  const knownArtifacts = (campaign.remediation ?? []).flatMap((branch) => branch.artifacts);
  const visibleArtifacts = remediation.flatMap((branch) => branch.artifacts);
  const events = campaign.events.slice(0, sequence + 1).map((event) => {
    const { branchId, sessionId, ...base } = event;
    return {
      ...base,
      ...(branchId && visibleRefs([branchId], campaign.remediation ?? [], remediation).length ? { branchId } : {}),
      ...(sessionId && visibleRefs([sessionId], campaign.sessions, visibleSessions).length ? { sessionId } : {}),
      ...(event.taskIds ? { taskIds: visibleRefs(event.taskIds, allTasks, visibleTasks) } : {}),
      ...(event.observationIds ? { observationIds: visibleRefs(event.observationIds, allObservations, visibleObservations) } : {}),
      ...(event.candidateIds ? { candidateIds: visibleRefs(event.candidateIds, allCandidates, visibleCandidates) } : {}),
      ...(event.findingIds ? { findingIds: visibleRefs(event.findingIds, knownFindingIds, visibleFindingIds) } : {}),
      ...(event.incidentIds ? { incidentIds: visibleRefs(event.incidentIds, knownIncidents, visibleIncidents) } : {}),
      ...(event.artifactIds ? { artifactIds: visibleRefs(event.artifactIds, knownArtifacts, visibleArtifacts) } : {}),
    };
  });
  return {
    sessions, events, coverage, tasks, observations, candidates, attempts, verifiers, evidence, confirmedCandidates,
    execution: projectExecution(campaign, sequence),
    remediation,
    ...projectAssessments(campaign, sequence),
    coverageSummary: {
      inventoryKnown: campaign.coverage !== undefined && campaign.coverage.length === coverage.length,
      applicable: applicable.length,
      completed: applicable.filter((row) => ['passed', 'no_finding'].includes(row.results.at(-1)?.result ?? '')).length,
      unknown: coverage.filter((row) => row.applicability === 'unknown').length,
    },
  };
}
