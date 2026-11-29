import { describe, expect, it } from 'vitest';
import { createDemoCampaignSource } from './campaignSource';
import { createDemoCampaignCommands } from './demoCampaignCommands';
import { steeringScope, targetCommandScope } from '../model/campaignCommands';

function setup() {
  const source = createDemoCampaignSource(); source.enable();
  const record = source.getSnapshot().campaigns[0]!;
  return { source, commands: createDemoCampaignCommands(source.getSnapshot), scope: steeringScope(record, 'authz', false)! };
}

describe('separate simulated command boundary', () => {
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
