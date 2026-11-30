import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createReviewPreview } from '../data/reviewPreview';
import { applyReviewCommand, buildPreviewOpenVex, containsCredential, PREVIEW_INCIDENT_ID, PREVIEW_TARGET_ID, previewVexExportStatus, reviewCampaignMetrics, type ReviewCommand, type ReviewWorkspace } from './reviewWorkspace';
import { VexPanel } from '../components/VexPanel';
import { SkillVersionsPanel } from '../components/SkillVersionsPanel';
import { ReviewOverviewPanel } from '../components/ReviewOverviewPanel';

const actor = { id: 'sample-reviewer', canWrite: true, nowIso: '2026-11-30T12:00:00.000Z' };
const targetId = PREVIEW_TARGET_ID;
function execute(state: ReviewWorkspace, command: ReviewCommand) {
  const result = applyReviewCommand(state, command, actor);
  expect(result.error).toBeNull();
  expect(result.state).not.toBe(state);
  return result.state!;
}

describe('FE-only review workspace boundaries', () => {
  it('denies writes while disconnected, for a member, for foreign targets and for unknown commands', () => {
    const state = createReviewPreview();
    const command = { type: 'invariant_declare', targetId, statement: 'A record has one owner.' } as const;
    expect(applyReviewCommand(null, command, actor).error).toContain('Enable');
    expect(applyReviewCommand(state, command, { ...actor, canWrite: false }).state).toBe(state);
    expect(applyReviewCommand(state, { ...command, targetId: 'real-repository' }, actor).error).toContain('synthetic');
    expect(applyReviewCommand(state, { type: 'publish_pr', targetId }, actor).error).not.toBeNull();
    expect(state.invariants).toHaveLength(1);
  });
  it('rejects credential-shaped report input without storing it', () => {
    const state = createReviewPreview();
    const secret = 'Bearer synthetic-token-that-must-not-be-stored';
    expect(containsCredential(secret)).toBe(true);
    const result = applyReviewCommand(state, { type: 'missed_bug', targetId, title: 'Unsafe report', vulnClass: 'CWE-639', route: '/records', description: secret }, actor);
    expect(result.error).toContain('Remove credentials');
    expect(result.state).toBe(state);
    expect(JSON.stringify(result.state)).not.toContain(secret);
    expect(containsCredential('A user cannot read another user’s private records.')).toBe(false);
  });
  it('covers invariant failure/retry/freeze/review and invalidates a review on statement edit', () => {
    let state = createReviewPreview();
    const original = state.invariants[0]!;
    const key = () => ({ id: original.id, targetId, expectedRevision: state.invariants[0]!.revision });
    state = execute(state, { type: 'invariant_operationalize', ...key() });
    expect(state.invariants[0]?.status).toBe('operationalizing');
    expect(applyReviewCommand(state, { type: 'invariant_operationalize', ...key() }, actor).error).toContain('declared or failed');
    state = execute(state, { type: 'invariant_complete', ...key(), outcome: 'failed' });
    expect(state.invariants[0]?.status).toBe('failed');
    state = execute(state, { type: 'invariant_operationalize', ...key() });
    state = execute(state, { type: 'invariant_complete', ...key(), outcome: 'frozen' });
    expect(state.invariants[0]?.status).toBe('awaiting_review');
    expect(applyReviewCommand(state, { type: 'invariant_review', ...key(), acknowledged: false, reason: 'Review explanation' }, actor).error).toContain('acknowledge');
    state = execute(state, { type: 'invariant_review', ...key(), acknowledged: true, reason: 'Normal and violating examples are distinguishable in this sample.' });
    expect(state.invariants[0]).toMatchObject({ status: 'reviewed', reviewedVersion: 1, reviewedBy: actor.id });
    const stale = key();
    state = execute(state, { type: 'invariant_edit', ...key(), statement: 'A record can be changed only by its owner.' });
    expect(state.invariants[0]).toMatchObject({ contentVersion: 2, status: 'declared', reviewedBy: null, reviewedVersion: null, explanation: null, reviewReason: null });
    expect(applyReviewCommand(state, { type: 'invariant_review', ...stale, acknowledged: true, reason: 'Old review' }, actor).error).toContain('changed');
    state = execute(state, { type: 'invariant_remove', ...key() });
    expect(state.invariants).toEqual([]);
    expect(original).toMatchObject({ contentVersion: 1, status: 'declared' });
  });
  it('adds unverified missed bugs without creating campaigns, incidents or skill activations', () => {
    const initial = createReviewPreview();
    const state = execute(initial, { type: 'missed_bug', targetId, title: 'Potential replay gap', vulnClass: 'CWE-841', route: 'POST /records', description: 'An operation may be replayed after completion.' });
    expect(state.missedBugs).toHaveLength(initial.missedBugs.length + 1);
    expect(state.campaigns).toEqual(initial.campaigns);
    expect(state.incidents).toEqual(initial.incidents);
    expect(state.skills).toEqual(initial.skills);
  });
  it('requires a separate confirmed duplicate and never changes an Arbiter verdict through feedback', () => {
    const state = createReviewPreview();
    const command = { type: 'feedback', targetId, incidentId: PREVIEW_INCIDENT_ID, verdict: 'duplicate', reason: 'Same example issue.' } as const;
    expect(applyReviewCommand(state, { ...command, duplicateIncidentId: PREVIEW_INCIDENT_ID }, actor).error).toContain('different');
    expect(applyReviewCommand(state, { ...command, duplicateIncidentId: 'foreign' }, actor).error).toContain('different');
    expect(applyReviewCommand(state, { ...command, reason: '' }, actor).error).not.toBeNull();
    const next = execute(state, { ...command, duplicateIncidentId: 'preview-related-incident' });
    expect(next.feedback[0]).toMatchObject({ verdict: 'duplicate', duplicateIncidentId: 'preview-related-incident' });
    const falsePositive = execute(next, { type: 'feedback', targetId, incidentId: PREVIEW_INCIDENT_ID, verdict: 'false_positive', reason: 'Engineer interpretation in the sample.' });
    expect(falsePositive.incidents).toEqual(state.incidents);
    expect(falsePositive.campaigns).toEqual(state.campaigns);
  });
  it('exports unreviewed negative VEX as under investigation, and only a reviewed exact statement as not affected', () => {
    let state = createReviewPreview();
    const item = state.vex[0]!;
    expect(previewVexExportStatus(item)).toBe('under_investigation');
    const before = buildPreviewOpenVex(state, actor.nowIso);
    expect(before['x-antflow-synthetic']).toBe(true);
    expect(before.statements[0]?.status).toBe('under_investigation');
    expect(before.statements[0]).not.toHaveProperty('justification');
    state = execute(state, { type: 'vex_review', targetId, id: item.id, expectedRevision: item.revision, acknowledged: true, reason: 'Reviewed sample lockfile evidence.' });
    const after = buildPreviewOpenVex(state, actor.nowIso);
    expect(after.statements[0]).toMatchObject({ status: 'not_affected', justification: 'component_not_present' });
    expect(after.statements[3]?.status).toBe('affected');
    expect(after.statements[4]?.status).toBe('under_investigation');
    expect(JSON.stringify(after)).not.toContain(actor.id);
    expect(applyReviewCommand(state, { type: 'vex_review', targetId, id: item.id, expectedRevision: item.revision, acknowledged: true, reason: 'Stale review.' }, actor).error).toContain('changed');
  });
  it('gates sample skill approval on the exact version, acknowledgment and a passed report; terminal decisions cannot replay', () => {
    let state = createReviewPreview();
    const id = state.skills[0]!.id;
    const key = () => ({ id, targetId, expectedRevision: state.skills[0]!.revision });
    const decide = () => ({ type: 'skill_decide' as const, ...key(), decision: 'approved' as const, acknowledged: true, reason: 'Reviewed sample proposal and report.' });
    expect(applyReviewCommand(state, decide(), actor).error).toContain('passed');
    state = execute(state, { type: 'skill_regression', ...key() });
    expect(applyReviewCommand(state, decide(), actor).error).toContain('passed');
    state = execute(state, { type: 'skill_regression_complete', ...key(), outcome: 'error' });
    expect(applyReviewCommand(state, decide(), actor).error).toContain('passed');
    state = execute(state, { type: 'skill_regression', ...key() });
    state = execute(state, { type: 'skill_regression_complete', ...key(), outcome: 'passed' });
    const staleVersion = { ...state, skills: state.skills.map((skill) => skill.id === id ? { ...skill, version: skill.version + 1 } : skill) };
    expect(applyReviewCommand(staleVersion, decide(), actor).error).toContain('exact skill version');
    state = execute(state, decide());
    expect(state.skills[0]?.status).toBe('approved');
    expect(state.skills[1]?.status).toBe('proposed');
    expect(applyReviewCommand(state, { ...decide(), decision: 'rejected' }, actor).error).toContain('terminal');
  });
  it('derives preview metrics from supplied campaigns and resets through a fresh factory, not persistence', () => {
    const state = createReviewPreview();
    expect(reviewCampaignMetrics(state)).toMatchObject({ active: 0, confirmedCampaigns: 1, closed: 3, inconclusive: 1 });
    expect(reviewCampaignMetrics(state).inconclusiveRate).toBeCloseTo(100 / 3);
    expect(reviewCampaignMetrics({ ...state, campaigns: [] }).inconclusiveRate).toBeNull();
    state.feedback.push({ id: 'temporary', targetId, incidentId: PREVIEW_INCIDENT_ID, verdict: 'accepted_risk', reason: 'Sample only', actor: actor.id, recordedAt: actor.nowIso });
    expect(createReviewPreview().feedback).toEqual([]);
  });
  it('renders disconnected panels honestly instead of silently substituting sample data', () => {
    for (const component of [VexPanel, SkillVersionsPanel, ReviewOverviewPanel]) {
      const html = renderToStaticMarkup(createElement(component));
      expect(html).toContain('Enable review preview');
      expect(html).not.toContain('EXAMPLE-ADVISORY');
      expect(html).not.toContain('preview-skill-1');
      expect(html).not.toContain('33.3%');
    }
  });
});
