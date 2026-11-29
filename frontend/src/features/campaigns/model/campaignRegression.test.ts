import { describe, expect, it, vi } from 'vitest';
import { DEMO_CAMPAIGNS } from '../data/campaignDemo';
import { createDemoCampaignSource } from '../data/campaignSource';
import { deriveCampaignFocus } from './campaignFocus';
import { confirmationDisplayIssue } from './campaignVerification';
import { campaignWorkspaceReducer as reduce, INITIAL_CAMPAIGN_WORKSPACE as initial, projectCampaign } from './campaignWorkspace';

const audit = DEMO_CAMPAIGNS[0];

describe('S3-10 investigation regression / QA-03/04/07/09/10/12', () => {
  it('QA-07 enforces each record boundary across every nested investigation collection', () => {
    for (let cursor = 0; cursor < audit.events.length; cursor++) {
      const snapshot = projectCampaign(audit, cursor);
      expect(snapshot.events).toHaveLength(cursor + 1);
      for (const candidate of snapshot.candidates) {
        expect(candidate.discoveredAt).toBeLessThanOrEqual(cursor);
        candidate.updates.forEach((update) => expect(update.recordedAt).toBeLessThanOrEqual(cursor));
      }
      for (const observation of snapshot.observations) {
        expect(observation.publishedAt).toBeLessThanOrEqual(cursor);
        observation.consumers.forEach((consumer) => expect(consumer.recordedAt).toBeLessThanOrEqual(cursor));
      }
      for (const attempt of snapshot.attempts) {
        expect(attempt.startedAt).toBeLessThanOrEqual(cursor);
        if (attempt.result) expect(attempt.result.recordedAt).toBeLessThanOrEqual(cursor);
      }
      for (const run of snapshot.verifiers) {
        expect(run.startedAt).toBeLessThanOrEqual(cursor);
        if (run.reset) expect(run.reset.recordedAt).toBeLessThanOrEqual(cursor);
        if (run.oracle) expect(run.oracle.recordedAt).toBeLessThanOrEqual(cursor);
        if (run.verdict) expect(run.verdict.recordedAt).toBeLessThanOrEqual(cursor);
        run.checks.forEach((check) => expect(check.recordedAt).toBeLessThanOrEqual(cursor));
      }
      for (const task of snapshot.tasks) {
        expect(task.createdAt).toBeLessThanOrEqual(cursor);
        task.updates.forEach((update) => expect(update.recordedAt).toBeLessThanOrEqual(cursor));
      }
      snapshot.coverage.forEach((row) => row.results.forEach((result) => expect(result.recordedAt).toBeLessThanOrEqual(cursor)));
      snapshot.evidence.forEach((ref) => expect(ref.availableAt).toBeLessThanOrEqual(cursor));
      snapshot.execution?.actions.forEach((action) => expect(action.recordedAt).toBeLessThanOrEqual(cursor));
      snapshot.execution?.graph?.nodes.forEach((node) => expect(node.recordedAt).toBeLessThanOrEqual(cursor));
      if (cursor < 6) expect(JSON.stringify(snapshot)).not.toContain('demo-finding-object');
    }
  });

  it('QA-04 replay/focus/view navigation never publishes source records or mutates cached snapshots', () => {
    const source = createDemoCampaignSource();
    source.enable();
    const before = JSON.stringify(source.getSnapshot());
    const listener = vi.fn();
    const unsubscribe = source.subscribe(listener);
    let state = reduce(initial, { type: 'open-demo', campaignId: audit.id });
    for (const view of ['swarm', 'execution', 'evidence', 'replay'] as const) {
      state = reduce(state, { type: 'select-view', view });
      state = reduce(state, { type: 'focus-candidate', candidateId: 'demo-candidate-object-access' });
      state = reduce(state, { type: 'seek', cursor: 0, eventCount: audit.events.length });
      deriveCampaignFocus(projectCampaign(audit, state.cursor), state);
    }
    expect(listener).not.toHaveBeenCalled();
    expect(JSON.stringify(source.getSnapshot())).toBe(before);
    unsubscribe();
  });

  it('QA-03/12 preserves sibling identities and an explicitly missing relation without global fallback', () => {
    const snapshot = projectCampaign(audit, null);
    expect(new Set(snapshot.candidates.map((candidate) => candidate.id)).size).toBe(2);
    expect(snapshot.attempts.filter((attempt) => attempt.candidateId === snapshot.candidates[0]?.id)).toHaveLength(2);
    expect(snapshot.observations[1]?.evidenceIds).toEqual(['demo-missing-evidence']);
    const state = { ...initial, focusedCandidateId: 'demo-candidate-object-access' };
    const foreign = { ...audit, id: 'another-campaign', candidates: [], verifiers: [], attempts: [] };
    expect(deriveCampaignFocus(projectCampaign(foreign, null), state)?.available).toBe(false);
  });

  it('QA-09 partial coverage is independent of completion/no-finding status', () => {
    for (const status of ['Running', 'Completed', 'Failed'] as const) {
      const snapshot = projectCampaign({ ...audit, status, outcome: 'Sample run outcome, not a coverage assertion' }, null);
      expect(snapshot.coverageSummary).toEqual({ inventoryKnown: true, applicable: 3, completed: 1, unknown: 1 });
    }
  });

  it('QA-10 recorded confirmations require complete verifier metadata, never an HTTP result or candidate status alone', () => {
    const snapshot = projectCampaign(audit, null);
    for (const candidate of snapshot.confirmedCandidates) {
      expect(snapshot.verifiers.some((run) => run.candidateId === candidate.id && run.verdict?.outcome === 'confirmed' && confirmationDisplayIssue(run, audit.tier) === null)).toBe(true);
    }
    expect(projectCampaign({ ...audit, verifiers: [] }, null).confirmedCandidates).toEqual([]);
    expect(snapshot.execution?.actions.some((action) => action.summary.includes('HTTP 200'))).toBe(true);
  });
});
