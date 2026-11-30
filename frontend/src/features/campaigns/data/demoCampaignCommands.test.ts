import { describe, expect, it } from 'vitest';
import { createDemoCampaignSource } from './campaignSource';
import { createDemoCampaignCommands } from './demoCampaignCommands';
import { steeringScope, targetCommandScope } from '../model/campaignCommands';
import { skillRegressionIssue } from '@/features/playbooks/model/playbooks';

function setup() {
  const source = createDemoCampaignSource(); source.enable();
  const record = source.getSnapshot().campaigns[0]!;
  return { source, commands: createDemoCampaignCommands(source.getSnapshot), scope: steeringScope(record, 'authz', false)! };
}

describe('separate simulated command boundary', () => {
  it('denies target actions when lifecycle is unknown or inactive', async () => {
    const { source } = setup();
    const target = source.getSnapshot().targets![0]!;
    for (const state of ['unknown', 'inactive'] as const) {
      const commands = createDemoCampaignCommands(() => ({ ...source.getSnapshot(), targets: [{ ...target, state }] }));
      commands.configure({ actor: 'engineerA' });
      expect((await commands.submit({ action: 'report_missed_bug', scope: targetCommandScope(target, false), description: 'Unverified human report', evidenceIds: [] })).status).toBe('denied');
    }
  });
  it('requires explicit capabilities and LIVE/ready/active scope without changing actual source state', async () => {
    const { source, commands, scope } = setup();
    expect((await commands.submit({ action: 'pause', scope })).status).toBe('denied');
    commands.configure({ actor: 'unknown' });
    expect(commands.capabilities(scope).hint.state).toBe('unknown');
    commands.configure({ actor: 'engineerA' });
    expect((await commands.submit({ action: 'stop', scope: { ...scope, view: 'replay' } })).status).toBe('denied');
    const before = JSON.stringify(source.getSnapshot());
    expect((await commands.submit({ action: 'hint', scope, message: 'demo-guidance-not-for-audit' })).status).toBe('acknowledged');
    expect(JSON.stringify(commands.getSnapshot())).not.toContain('demo-guidance-not-for-audit');
    expect(JSON.stringify(source.getSnapshot())).toBe(before);
  });

  it('records scoped feedback without rewriting verifier evidence or logging reason text', async () => {
    const { source, commands, scope } = setup();
    commands.configure({ actor: 'engineerA' });
    const before = JSON.stringify(source.getSnapshot());
    const request = { action: 'feedback' as const, scope: { ...scope, sessionId: undefined }, findingId: 'demo-finding-object', verdict: 'fp' as const, reason: 'reason-content-omitted-from-history' };
    expect((await commands.submit({ ...request, reason: '' })).status).toBe('denied');
    expect((await commands.submit(request)).status).toBe('acknowledged');
    expect(commands.getSnapshot().feedback?.[0]?.verdict).toBe('fp');
    expect(JSON.stringify(commands.getSnapshot())).not.toContain(request.reason);
    expect(JSON.stringify(source.getSnapshot())).toBe(before);
    expect((await commands.submit({ ...request, verdict: 'duplicate', duplicateOf: { campaignId: scope.campaignId!, findingId: request.findingId } })).status).toBe('denied');
  });

  it('accepts only unverified target reports without needing any Campaign or Incident', async () => {
    const { source, commands } = setup(); commands.configure({ actor: 'engineerA' }); source.setScenario('empty');
    const scope = targetCommandScope(source.getSnapshot().targets![0]!, false);
    const before = JSON.stringify(source.getSnapshot());
    const request = { action: 'report_missed_bug' as const, scope, description: 'human-report-text-not-for-audit', evidenceIds: [] };
    expect((await commands.submit(request)).status).toBe('acknowledged');
    expect(commands.getSnapshot().missedBugReports?.[0]?.targetId).toBe(scope.targetId);
    expect(JSON.stringify(commands.getSnapshot())).not.toContain(request.description);
    expect(JSON.stringify(source.getSnapshot())).toBe(before);
    expect((await commands.submit({ ...request, scope: { ...scope, view: 'replay' } })).status).toBe('denied');
    expect((await commands.submit({ ...request, scope: { ...scope, targetId: 'foreign' } })).status).toBe('denied');
  });

  it('rejects future report evidence and rechecks pending evidence against the current source', async () => {
    const { source } = setup();
    const record = source.getSnapshot().campaigns[0]!;
    const target = source.getSnapshot().targets![0]!;
    const futureId = 'not-yet-published-evidence';
    const commands = createDemoCampaignCommands(() => ({
      ...source.getSnapshot(),
      campaigns: source.getSnapshot().campaigns.map((campaign) => campaign.id === record.id ? {
        ...campaign, evidence: [...(campaign.evidence ?? []), { id: futureId, label: 'Future evidence', summary: 'Not visible yet', availableAt: campaign.events.length }],
      } : campaign),
    }));
    commands.configure({ actor: 'engineerA' });
    const request = { action: 'report_missed_bug' as const, scope: targetCommandScope(target, false), description: 'Unverified human report', evidenceIds: [futureId] };
    expect((await commands.submit(request)).status).toBe('denied');
    commands.configure({ scenario: 'pending' });
    const pending = commands.submit({ ...request, evidenceIds: [record.evidence![0]!.id] });
    source.setScenario('empty');
    commands.resolvePending();
    expect((await pending).status).toBe('denied');
    expect(commands.getSnapshot().missedBugReports ?? []).toHaveLength(0);
    commands.configure({ scenario: 'acknowledged' });
    expect((await commands.submit({ ...request, evidenceIds: [] })).status).toBe('acknowledged');
  });

  it('requires exact reviewed invariant version and preserves frozen history when text is edited', async () => {
    const { source, commands } = setup(); commands.configure({ actor: 'engineerA' });
    const scope = targetCommandScope(source.getSnapshot().targets![0]!, false);
    expect((await commands.submit({ action: 'draft_invariant', scope, text: 'An owner may change only its own resource.', baseVersionId: null })).status).toBe('acknowledged');
    const first = commands.getSnapshot().invariants![0]!;
    const review = { action: 'review_invariant' as const, scope, versionId: first.id, expectedVersionRevision: first.revision, decision: 'approved' as const, reason: 'Reviewed synthetic explanation.', reviewedExplanation: true };
    expect((await commands.submit(review)).status).toBe('denied');
    commands.configure({ actor: 'engineerB' });
    expect((await commands.submit(review)).status).toBe('acknowledged');
    expect((await commands.submit({ action: 'freeze_invariant', scope, versionId: first.id, expectedVersionRevision: first.revision })).status).toBe('stale');
    const reviewed = commands.getSnapshot().invariants![0]!;
    expect((await commands.submit({ action: 'freeze_invariant', scope, versionId: reviewed.id, expectedVersionRevision: reviewed.revision })).status).toBe('acknowledged');
    const frozen = commands.getSnapshot().invariants![0]!;
    commands.configure({ actor: 'engineerA', invariantScenario: 'rejected' });
    expect((await commands.submit({ action: 'draft_invariant', scope, text: 'Updated business intent.', baseVersionId: frozen.id })).status).toBe('acknowledged');
    expect(commands.getSnapshot().invariants![0]).toEqual(frozen);
    const next = commands.getSnapshot().invariants![1]!;
    expect(next.status).toBe('rejected');
    expect((await commands.submit({ action: 'freeze_invariant', scope, versionId: next.id, expectedVersionRevision: next.revision })).status).toBe('denied');
  });

  it('stores only target-scoped RoE references and rejects stale/raw/traversal requests', async () => {
    const { source, commands } = setup(); commands.configure({ actor: 'engineerA' });
    const scope = targetCommandScope(source.getSnapshot().targets![0]!, false);
    const before = JSON.stringify(source.getSnapshot());
    const reference = commands.vaultReferences!(scope)[0]!;
    const draft = { include: ['src/**'], exclude: ['.env*'], maxRequestsPerSecond: 2, intensity: 'low' as const, vaultReferences: [reference.id] };
    const request = { action: 'save_roe' as const, scope, draft, expectedRoeRevision: 0 };
    expect((await commands.submit(request)).status).toBe('acknowledged');
    expect(commands.getSnapshot().rulesOfEngagement?.[0]?.vaultReferences).toEqual([reference.id]);
    expect((await commands.submit(request)).status).toBe('stale');
    expect((await commands.submit({ ...request, expectedRoeRevision: 1, draft: { ...draft, vaultReferences: ['raw-value-not-a-reference'] } })).status).toBe('denied');
    expect((await commands.submit({ ...request, expectedRoeRevision: 1, draft: { ...draft, include: ['../escape'] } })).status).toBe('denied');
    expect(JSON.stringify(source.getSnapshot())).toBe(before);
  });

  it('keeps playbook edits immutable and proposals grounded, with missing regression never pass', async () => {
    const { source, commands } = setup(); commands.configure({ actor: 'engineerA' });
    const scope = targetCommandScope(source.getSnapshot().targets![0]!, false);
    const baseline = commands.getSnapshot().playbooks![0]!;
    expect((await commands.submit({ action: 'save_playbook_draft', scope, skillId: baseline.skillId, baseVersionId: baseline.id, sections: { ...baseline.sections, basis: 'Revised generic investigation basis.' } })).status).toBe('acknowledged');
    const draft = commands.getSnapshot().playbooks!.at(-1)!;
    expect(commands.getSnapshot().playbooks![0]).toEqual(baseline);
    const proposal = { action: 'propose_skill' as const, scope, versionId: draft.id, expectedVersionRevision: draft.revision, triggerId: 'ordinary-completion' };
    expect((await commands.submit(proposal)).status).toBe('denied');
    const trigger = commands.skillProposalTriggers!(scope)[0]!;
    expect((await commands.submit({ ...proposal, triggerId: trigger.id })).status).toBe('acknowledged');
    const proposed = commands.getSnapshot().playbooks!.at(-1)!;
    expect((await commands.submit({ action: 'request_skill_regression', scope, versionId: proposed.id, expectedVersionRevision: proposed.revision })).status).toBe('acknowledged');
    expect(skillRegressionIssue(commands.getSnapshot().playbooks!.at(-1)!)).not.toBeNull();
    commands.configure({ regressionScenario: 'non_degraded' });
    const missing = commands.getSnapshot().playbooks!.at(-1)!;
    await commands.submit({ action: 'request_skill_regression', scope, versionId: missing.id, expectedVersionRevision: missing.revision });
    expect(skillRegressionIssue(commands.getSnapshot().playbooks!.at(-1)!)).toBeNull();
    expect(commands.getSnapshot().playbooks!.at(-1)!.status).toBe('proposed');
  });

  it('binds four-eyes activation to non-degraded exact-version reports and an independent reviewer', async () => {
    const { source, commands } = setup(); commands.configure({ actor: 'engineerA' });
    const before = JSON.stringify(source.getSnapshot());
    const scope = targetCommandScope(source.getSnapshot().targets![0]!, false);
    const baseline = commands.getSnapshot().playbooks![0]!;
    await commands.submit({ action: 'save_playbook_draft', scope, skillId: baseline.skillId, baseVersionId: baseline.id, sections: { ...baseline.sections, basis: 'Independent-review sample draft.' } });
    const draft = commands.getSnapshot().playbooks!.at(-1)!;
    await commands.submit({ action: 'propose_skill', scope, versionId: draft.id, expectedVersionRevision: draft.revision, triggerId: commands.skillProposalTriggers!(scope)[0]!.id });
    let current = commands.getSnapshot().playbooks!.at(-1)!;
    expect((await commands.submit({ action: 'request_skill_activation', scope, versionId: current.id, expectedVersionRevision: current.revision })).status).toBe('denied');
    commands.configure({ regressionScenario: 'degraded' });
    await commands.submit({ action: 'request_skill_regression', scope, versionId: current.id, expectedVersionRevision: current.revision });
    current = commands.getSnapshot().playbooks!.at(-1)!;
    expect((await commands.submit({ action: 'request_skill_activation', scope, versionId: current.id, expectedVersionRevision: current.revision })).status).toBe('denied');
    commands.configure({ regressionScenario: 'non_degraded' });
    await commands.submit({ action: 'request_skill_regression', scope, versionId: current.id, expectedVersionRevision: current.revision });
    current = commands.getSnapshot().playbooks!.at(-1)!;
    await commands.submit({ action: 'request_skill_activation', scope, versionId: current.id, expectedVersionRevision: current.revision });
    current = commands.getSnapshot().playbooks!.at(-1)!;
    const review = { action: 'review_skill_activation' as const, scope, versionId: current.id, expectedVersionRevision: current.revision, activationRequestId: current.activationRequest!.id, decision: 'approved' as const, reason: 'Independently reviewed the exact content and simulated comparison.', reviewedDiff: true };
    expect((await commands.submit(review)).status).toBe('denied');
    commands.configure({ actor: 'engineerB' });
    expect((await commands.submit({ ...review, expectedVersionRevision: review.expectedVersionRevision - 1 })).status).toBe('stale');
    expect((await commands.submit(review)).status).toBe('acknowledged');
    expect(commands.getSnapshot().playbooks!.at(-1)!.activation?.reviewerId).toBe('demo-engineer-b');
    expect(commands.getSnapshot().playbooks![0]!.status).toBe('superseded');
    expect((await commands.submit(review)).status).not.toBe('acknowledged');
    expect(JSON.stringify(source.getSnapshot())).toBe(before);
  });

  it('rejects duplicates and revalidates pending revisions rather than optimistic acknowledgement', async () => {
    const { source, commands, scope } = setup();
    commands.configure({ actor: 'engineerA', scenario: 'pending' });
    const pending = commands.submit({ action: 'pause', scope });
    expect((await commands.submit({ action: 'pause', scope })).status).toBe('denied');
    source.appendRecord(scope.campaignId!);
    commands.resolvePending();
    expect((await pending).status).toBe('stale');
  });

  it('denies terminal/offline/foreign scope and keeps command types separate from PR/merge actions', async () => {
    const { source, commands, scope } = setup();
    commands.configure({ actor: 'engineerA' });
    expect((await commands.submit({ action: 'stop', scope: { ...scope, targetId: 'foreign-target' } })).status).toBe('denied');
    source.setScenario('stale');
    expect((await commands.submit({ action: 'stop', scope })).status).toBe('denied');
    source.setScenario('ready'); source.completeCampaign(scope.campaignId!);
    const terminalScope = steeringScope(source.getSnapshot().campaigns[0]!, 'authz', false)!;
    expect((await commands.submit({ action: 'stop', scope: terminalScope })).status).toBe('denied');
    expect(Object.keys(commands.capabilities(terminalScope))).not.toContain('merge');
    expect(Object.keys(commands.capabilities(terminalScope))).not.toContain('publish_pr');
  });
});
