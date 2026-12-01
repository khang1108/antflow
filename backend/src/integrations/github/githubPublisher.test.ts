import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { buildApp } from '../../app';
import { approvalRequests, digitalWorkers, humanPrincipals, securityFindings } from '../../db/schema';
import { targetManifestSchema } from '../../contracts/types';
import { createFakeGitHubPublisherPort } from './fakeGitHubPublisherPort';
import { computeActionFingerprint, evaluatePublishEligibility, publishIdempotencyKey } from './githubPublisher';
import { createGitHubAppClient } from './githubAppClient';
import { safeGitArgs } from './githubPublisherPort';
import { newJudgeRequestId } from '../../workforce/roles/arbiter/judgeEvidence.repository';

const close: (() => Promise<void>)[] = [];
const dirs: string[] = [];
afterEach(async () => { for (const fn of close.splice(0)) await fn(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
async function setup() {
  const root = mkdtempSync(join(tmpdir(), 'publisher-test-')); dirs.push(root);
  const env = { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' };
  const git = (...args: string[]) => execFileSync('git', [...safeGitArgs, ...args], { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('init', '-b', 'main'); writeFileSync(join(root, 'app.txt'), 'base\n'); git('add', '.'); git('commit', '-m', 'base');
  const base = git('rev-parse', 'HEAD');
  const branch = 'antflow/fix-test-finding'; git('checkout', '-b', branch);
  writeFileSync(join(root, 'app.txt'), 'fixed\n'); git('add', '.'); git('commit', '-m', 'fix');
  const hash = () => createHash('sha256').update(execFileSync('git', [...safeGitArgs, 'diff', '--binary', base, 'HEAD'], { cwd: root, env })).digest('hex');
  const diff = hash();
  const fake = createFakeGitHubPublisherPort();
  const now = new Date('2026-01-01T00:00:00.000Z');
  let binding: { orgId: string; incidentId: string; findingId: string } | undefined;
  const built = buildApp({ githubPublisherPort: fake, clock: { now: () => now }, pipelineSteps: [], worktreeResolver: { async resolve(input) {
    if (!binding || input.orgId !== binding.orgId || input.incidentId !== binding.incidentId || input.findingId !== binding.findingId || input.branchName !== branch || input.targetId !== 'test') throw new Error('Unknown worktree binding');
    expect(git('branch', '--show-current')).toBe(input.branchName);
    return { worktreePath: realpathSync(root), currentDiffSha256: hash() };
  } } });
  close.push(() => built.app.close());
  const c = built.container;
  await c.jobs.outboxDispatcher.stop(); await c.jobs.prStatusPoller.stop();
  const signed = await c.services.auth.signUp({ orgName: 'Publisher', email: 'publisher@example.com', displayName: 'Publisher', password: 'StrongPassword!123' }, { correlationId: 'seed' });
  const ctx = { orgId: signed.session.organization.id, actorId: signed.session.principal.id, correlationId: 'publisher-test' };
  await c.dbClient.db.update(humanPrincipals).set({ rolesJson: JSON.stringify(['org_admin']) }).where(and(eq(humanPrincipals.orgId, ctx.orgId), eq(humanPrincipals.id, ctx.actorId)));
  const worker = await c.services.workers.createWorker(ctx, { displayName: 'Responder', roleTitle: 'Security', department: 'Security', summary: 'Respond', accentColor: 'teal', initialJd: { mission: 'Respond', responsibilities: ['Triage'], permittedOutcomes: ['Resolved'], capabilities: ['intel:advisory:read'], escalationPolicy: 'Escalate', kpis: ['MTTR'], policyRefs: [] }, initialGrants: [] });
  await c.dbClient.db.update(digitalWorkers).set({ lifecycleState: 'active' }).where(and(eq(digitalWorkers.orgId, ctx.orgId), eq(digitalWorkers.id, worker.worker.id)));
  await c.repositories.securityTargets.create(ctx, { ownerPrincipalId: ctx.actorId, nowIso: now.toISOString(), manifest: targetManifestSchema.parse({ targetId: 'test', displayName: 'Test', repoRef: 'https://github.com/example/test', githubRepo: 'example/test', runtime: { language: 'node_ts', startCommand: 'node index.js', testCommand: 'npm test' } }) });
  const incident = await c.services.incidents.open(ctx, { source: 'audit', targetId: 'test', accountableHumanId: ctx.actorId, severity: 'HIGH' });
  await c.services.incidents.transition(ctx, incident.id, 'triaging', { reason: 'Triage' });
  await c.services.incidents.transition(ctx, incident.id, 'exploiting', { reason: 'Reachable' });
  await c.services.incidents.transition(ctx, incident.id, 'contained_remediating', { reason: 'Confirmed' });
  const finding = await c.services.incidents.attachFinding(ctx, incident.id, { findingKey: 'V1', title: 'Verified issue', vulnClass: 'injection', severity: 'HIGH', branchName: branch });
  binding = { orgId: ctx.orgId, incidentId: incident.id, findingId: finding.id };
  await c.services.incidents.transitionFinding(ctx, incident.id, finding.id, 'engaging');
  for (const status of ['blue_patching', 'oracle_check', 'red_reattack', 'held'] as const) {
    await c.services.incidents.recordRound(ctx, incident.id, finding.id, { roundNumber: 1, status, phase1Passed: true, variantsTried: 2, winningVariantIds: [], oracleRetries: 0 });
  }
  const judgeSessionId = await recordFixedJudgeSession(c, ctx.orgId, incident.id, finding.id, now.toISOString());
  const verified = await c.services.incidents.transitionFinding(ctx, incident.id, finding.id, 'verified', { diffSha256: diff, finalVerification: finalVerification(finding.id, diff, judgeSessionId) });
  const trustReport = await c.repositories.incidents.createTrustReport(ctx, verifiedReport(incident.id, finding.id, diff, judgeSessionId, now.toISOString()));
  const input = { incidentId: incident.id, findingId: finding.id };
  const sign = () => c.services.policies.signPolicy(ctx, { targetId: 'test', githubRepo: 'example/test', expiresAt: '2026-02-01T00:00:00.000Z' });
  return { ...built, c, ctx, fake, input, incident, verified, diff, sign, now, root, git, trustReport, judgeSessionId, token: signed.token };
}

type Container = ReturnType<typeof buildApp>['container'];

/** A judge `patch` session that ruled `fixed`, citing one recorded PoC replay and one recorded control. */
async function recordFixedJudgeSession(c: Container, orgId: string, incidentId: string, findingId: string, nowIso: string, cite: 'both' | 'poc_only' = 'both') {
  const judge = c.repositories.judgeEvidence;
  const sessionId = await judge.startSession({ orgId, purpose: 'patch', systemId: 'sys-000000000001', incidentId, findingId, startedAt: nowIso });
  const poc = newJudgeRequestId();
  const ctl = newJudgeRequestId();
  for (const [id, purpose] of [[poc, 'poc_replay'], [ctl, 'control']] as const) {
    await judge.recordRequest({ orgId, id, sessionId, serviceId: 'test', purpose, request: {}, response: { status: 403 }, recordedAt: nowIso });
  }
  await judge.finishSession(orgId, sessionId, {
    verdict: 'fixed', verdictDowngraded: false, reasoning: 'PoC blocked, owner still served',
    citedRequestIds: cite === 'both' ? [poc, ctl] : [poc], facts: null, modelId: 'mock', transcript: [], finishedAt: nowIso,
  });
  return sessionId;
}

function finalVerification(findingId: string, diff: string, judgeSessionId: string) {
  return { findingId, diffSha256: diff, testCommandPassed: true as const, existingTestsUnmodified: true as const, judgeSessionId, judgeVerdict: 'fixed' as const, verifiedOn: [] };
}

function verifiedReport(incidentId: string, findingId: string, diff: string, judgeSessionId: string | null, nowIso: string) {
  return {
    incidentId, findingId, diffSha256: diff, verdict: 'verified' as const,
    gates: (['tests', 'judge_fixed', 'integrity'] as const).map(id => ({ id, passed: true, detail: 'passed' })),
    judgeSessionId, changeClass: null, changeClassReasons: [], autonomyLevel: null, autonomyReason: null, warnings: [], advisoryReview: null, createdAt: nowIso,
  };
}

it('I-8 automatically opens only a draft, is idempotent, and resolves after human merge', async () => {
  const { c, ctx, sign, fake, input, diff, incident } = await setup();
  const policy = await sign();
  const published = await c.services.githubPublisher.publishFinding(ctx, input);
  await c.services.githubPublisher.publishFinding(ctx, input);
  expect(fake.openedPrs).toHaveLength(1); expect(fake.pushedBranches).toHaveLength(1);
  expect(fake.openedPrs[0]?.body).toContain(computeActionFingerprint(policy.id, input.incidentId, input.findingId, diff));
  expect(fake.openedPrs[0]?.body).toContain('Round 1: held');
  expect(fake.openedPrs[0]?.body).not.toContain('winningVariantIds');
  expect(published.publishedIdempotencyKey).toBe(publishIdempotencyKey(input.incidentId, input.findingId, diff));
  expect((await c.services.incidents.get(ctx, incident.id)).incident.status).toBe('pr_opened');
  fake.setPrState('example/test', published.prNumber!, 'merged');
  await c.jobs.prStatusPoller.pollOnce(); await c.jobs.prStatusPoller.pollOnce();
  const detail = await c.services.incidents.get(ctx, incident.id);
  expect(detail.incident.status).toBe('resolved'); expect(detail.findings[0]?.status).toBe('merged');
  const events = await c.repositories.incidents.listRuntimeEvents(ctx.orgId, incident.sessionId);
  expect(events.filter(e => e.eventType === 'DRAFT_PR_AUTO_OPENED')).toHaveLength(1);
  expect(events.filter(e => e.eventType === 'PR_MERGED')).toHaveLength(1);
  expect((await c.repositories.audits.listByOrg(ctx.orgId)).some(a => a.action === 'publisher.pr.merged' && a.correlationId)).toBe(true);
});

it('requires approval without policy, consumes once, and rejects replay', async () => {
  const { c, ctx, fake, input, incident } = await setup();
  const pending = await c.services.githubPublisher.publishFinding(ctx, input);
  await c.services.githubPublisher.publishFinding(ctx, input);
  expect((await c.services.githubPublisher.listApprovals(ctx))).toHaveLength(1);
  expect((await c.services.incidents.get(ctx, incident.id)).incident.status).toBe('awaiting_approval');
  expect(fake.openedPrs).toHaveLength(0);
  await c.dbClient.db.update(humanPrincipals).set({ rolesJson: JSON.stringify(['member']) }).where(and(eq(humanPrincipals.orgId, ctx.orgId), eq(humanPrincipals.id, ctx.actorId)));
  const approval = await c.services.githubPublisher.decideApproval(ctx, pending.approvalRequestId!, 'approved');
  expect(approval.status).toBe('consumed');
  await expect(c.services.githubPublisher.decideApproval(ctx, approval.id, 'approved')).rejects.toThrow('no longer pending');
  expect(fake.openedPrs).toHaveLength(1);
});

it('§9 refuses to publish without an arbiter-judge `fixed` verdict that cites recorded requests of its own session', async () => {
  const { c, ctx, sign, verified, diff, now, trustReport, judgeSessionId, incident } = await setup();
  const policy = await sign();
  const judgeOf = async (id: string) => ({
    session: await c.repositories.judgeEvidence.getSession(ctx.orgId, id),
    requests: (await c.repositories.judgeEvidence.listRequests(ctx.orgId, id)).map((r) => ({ id: r.id, purpose: r.purpose })),
  });
  const base = { policy, finding: verified, currentDiffSha256: diff, nowIso: now.toISOString(), protection: { requiresReview: true }, trustReport };
  const good = await judgeOf(judgeSessionId);
  expect(evaluatePublishEligibility({ ...base, judge: good }).kind).toBe('auto_draft_pr');
  // No session at all, or a report that names none.
  expect(evaluatePublishEligibility({ ...base, judge: { session: null, requests: [] } }).kind).toBe('rejected');
  expect(evaluatePublishEligibility({ ...base, trustReport: { ...trustReport, judgeSessionId: null }, judge: good }).kind).toBe('rejected');
  // A stored `fixed` that does not cite a recorded control is re-checked in code and refused.
  const pocOnly = await recordFixedJudgeSession(c, ctx.orgId, incident.id, verified.id, now.toISOString(), 'poc_only');
  const pocOnlyFinding = { ...verified, finalVerification: { ...verified.finalVerification!, judgeSessionId: pocOnly } };
  expect(
    evaluatePublishEligibility({ ...base, finding: pocOnlyFinding, trustReport: { ...trustReport, judgeSessionId: pocOnly }, judge: await judgeOf(pocOnly) }).kind,
  ).toBe('rejected');
  // Not `fixed`, downgraded, or another finding's session.
  expect(evaluatePublishEligibility({ ...base, judge: { ...good, session: { ...good.session!, verdict: 'not_fixed' } } }).kind).toBe('rejected');
  expect(evaluatePublishEligibility({ ...base, judge: { ...good, session: { ...good.session!, verdictDowngraded: true } } }).kind).toBe('rejected');
  expect(evaluatePublishEligibility({ ...base, judge: { ...good, session: { ...good.session!, findingId: 'fnd_other' } } }).kind).toBe('rejected');
  // The fix target must be the member the judge ran patched.
  const elsewhere = { ...verified, fixTargetId: 'ledger', finalVerification: { ...verified.finalVerification!, verifiedOn: [{ targetId: 'test', commitSha: null, patched: true }] } };
  expect(evaluatePublishEligibility({ ...base, finding: elsewhere, judge: good }).kind).toBe('rejected');
});

it('fails closed on revoked/expired policies, disabled protection, missing checks and changed diffs', async () => {
  const { c, ctx, fake, input, sign, verified, diff, now, trustReport, judgeSessionId } = await setup();
  const policy = await sign();
  const session = await c.repositories.judgeEvidence.getSession(ctx.orgId, judgeSessionId);
  const requests = (await c.repositories.judgeEvidence.listRequests(ctx.orgId, judgeSessionId)).map((r) => ({ id: r.id, purpose: r.purpose }));
  const eligible = { policy, finding: verified, currentDiffSha256: diff, nowIso: now.toISOString(), protection: { requiresReview: true }, trustReport, judge: { session, requests } };
  expect(evaluatePublishEligibility(eligible).kind).toBe('auto_draft_pr');
  expect(evaluatePublishEligibility({ ...eligible, trustReport: null }).kind).toBe('rejected');
  expect(evaluatePublishEligibility({ ...eligible, trustReport: { ...trustReport, verdict: 'failed' } }).kind).toBe('rejected');
  expect(evaluatePublishEligibility({ ...eligible, trustReport: { ...trustReport, diffSha256: '0'.repeat(64) } }).kind).toBe('rejected');
  expect(evaluatePublishEligibility({ ...eligible, policy: { ...policy, status: 'revoked' } }).kind).toBe('approval_required');
  expect(evaluatePublishEligibility({ ...eligible, policy: { ...policy, expiresAt: '2025-01-01T00:00:00Z' } }).kind).toBe('approval_required');
  // No final verification naming the judge session -> nothing to publish.
  expect(evaluatePublishEligibility({ ...eligible, finding: { ...verified, finalVerification: null } }).kind).toBe('rejected');
  expect(evaluatePublishEligibility({ ...eligible, finding: { ...verified, branchName: 'evil' } }).kind).toBe('approval_required');
  expect(evaluatePublishEligibility({ ...eligible, finding: { ...verified, status: 'engaging' } }).kind).toBe('rejected');
  expect(evaluatePublishEligibility({ ...eligible, currentDiffSha256: '0'.repeat(64) }).kind).toBe('rejected');
  fake.branchProtection = null;
  const pending = await c.services.githubPublisher.publishFinding(ctx, input);
  expect(pending.approvalRequestId).toBeTruthy(); expect(fake.openedPrs).toHaveLength(0);
  await c.services.policies.revokePolicy(ctx, policy.id, 'Retired');
  expect(await c.services.policies.getActivePolicy(ctx, 'test', 'example/test', now.toISOString())).toBeNull();
  const audits = await c.repositories.audits.listByOrg(ctx.orgId);
  expect(audits.some(a => a.action === 'policy.remediation.signed')).toBe(true);
  expect(audits.some(a => a.action === 'policy.remediation.revoked')).toBe(true);
});

it('rejects approval TOCTOU for both persisted hash changes and actual worktree changes', async () => {
  const { c, ctx, fake, input, root, git, diff } = await setup();
  const pending = await c.services.githubPublisher.publishFinding(ctx, input);
  const scope = and(eq(securityFindings.orgId, ctx.orgId), eq(securityFindings.id, input.findingId));
  await c.dbClient.db.update(securityFindings).set({ diffSha256: 'a'.repeat(64) }).where(scope);
  await expect(c.services.githubPublisher.decideApproval(ctx, pending.approvalRequestId!, 'approved')).rejects.toThrow('Approval action changed');
  await c.dbClient.db.update(securityFindings).set({ diffSha256: diff }).where(scope);
  writeFileSync(join(root, 'app.txt'), 'changed after verification\n'); git('add', '.'); git('commit', '-m', 'changed');
  await expect(c.services.githubPublisher.decideApproval(ctx, pending.approvalRequestId!, 'approved')).rejects.toThrow('diff changed');
  expect(fake.openedPrs).toHaveLength(0);
  expect((await c.services.githubPublisher.listApprovals(ctx))[0]?.status).toBe('pending');
});

it('keeps approval pending after a lost response and adopts the existing draft on retry', async () => {
  const { c, ctx, fake, input } = await setup();
  const pending = await c.services.githubPublisher.publishFinding(ctx, input);
  const original = fake.createDraftPullRequest;
  let fail = true;
  fake.createDraftPullRequest = async data => { const pr = await original(data); if (fail) { fail = false; throw new Error('Response lost'); } return pr; };
  await expect(c.services.githubPublisher.decideApproval(ctx, pending.approvalRequestId!, 'approved')).rejects.toThrow('Response lost');
  expect((await c.services.githubPublisher.listApprovals(ctx))[0]?.status).toBe('pending');
  const approval = await c.services.githubPublisher.decideApproval(ctx, pending.approvalRequestId!, 'approved');
  expect(approval.status).toBe('consumed'); expect(fake.openedPrs).toHaveLength(1);
});

it('expires a stale approval and opens a fresh request instead of sticking', async () => {
  const { c, ctx, input, fake } = await setup();
  const first = await c.services.githubPublisher.publishFinding(ctx, input);
  const firstId = first.approvalRequestId!;
  await c.dbClient.db.update(approvalRequests).set({ expiresAt: '2025-12-31T00:00:00.000Z' }).where(and(eq(approvalRequests.orgId, ctx.orgId), eq(approvalRequests.id, firstId)));
  await expect(c.services.githubPublisher.decideApproval(ctx, firstId, 'approved')).rejects.toThrow('Approval expired');
  const second = await c.services.githubPublisher.publishFinding(ctx, input);
  expect(second.approvalRequestId).toBeTruthy();
  expect(second.approvalRequestId).not.toBe(firstId);
  const approvals = await c.services.githubPublisher.listApprovals(ctx);
  expect(approvals.find(a => a.id === firstId)?.status).toBe('expired');
  expect(approvals.find(a => a.id === second.approvalRequestId)?.status).toBe('pending');
  expect(fake.openedPrs).toHaveLength(0);
});

it('isolates policies/approvals by org and enforces service and HTTP authorization', async () => {
  const { c, app, ctx, sign, input, token, fake } = await setup();
  fake.branchProtection = null;
  const policy = await sign(); const pending = await c.services.githubPublisher.publishFinding(ctx, input);
  const other = await c.services.auth.signUp({ orgName: 'Other', email: 'other@example.com', displayName: 'Other', password: 'StrongPassword!123' }, { correlationId: 'other' });
  const otherCtx = { orgId: other.session.organization.id, actorId: other.session.principal.id, correlationId: 'other' };
  expect(await c.services.policies.listPolicies(otherCtx)).toEqual([]);
  expect(await c.services.githubPublisher.listApprovals(otherCtx)).toEqual([]);
  await expect(c.services.githubPublisher.decideApproval(otherCtx, pending.approvalRequestId!, 'approved')).rejects.toThrow('Approval not found');
  await c.repositories.organizations.ensurePrincipal({ id: 'member', orgId: ctx.orgId, email: 'member@example.com', displayName: 'Member', roles: ['member'], authSource: 'local' });
  const memberCtx = { ...ctx, actorId: 'member' };
  await expect(c.services.policies.signPolicy(memberCtx, { targetId: 'test', githubRepo: 'example/test', expiresAt: '2026-02-01T00:00:00Z' })).rejects.toThrow('org_admin');
  await expect(c.services.githubPublisher.decideApproval(memberCtx, pending.approvalRequestId!, 'approved')).rejects.toThrow('accountable human');
  const headers = { authorization: `Bearer ${token}` };
  expect((await app.inject({ url: '/api/v1/security/policies/remediation', headers })).json().policies).toHaveLength(1);
  expect((await app.inject({ url: '/api/v1/security/approvals', headers })).json().approvals).toHaveLength(1);
  expect((await app.inject({ method: 'POST', url: `/api/v1/security/policies/remediation/${policy.id}/revoke`, headers })).statusCode).toBe(200);
  expect((await app.inject({ method: 'POST', url: `/api/v1/security/approvals/${pending.approvalRequestId}/decision`, headers, payload: { decision: 'rejected' } })).statusCode).toBe(200);
  expect((await app.inject({ method: 'POST', url: `/api/v1/security/approvals/${pending.approvalRequestId}/decision`, headers, payload: { decision: 'approved' } })).statusCode).toBe(409);
  expect((await app.inject({ url: '/api/v1/security/approvals' })).statusCode).toBe(401);
  const otherHeaders = { authorization: `Bearer ${other.token}` };
  expect((await app.inject({ method: 'POST', url: `/api/v1/security/policies/remediation/${policy.id}/revoke`, headers: otherHeaders })).statusCode).toBe(404);
  expect((await app.inject({ method: 'POST', url: `/api/v1/security/approvals/${pending.approvalRequestId}/decision`, headers: otherHeaders, payload: { decision: 'approved' } })).statusCode).toBe(404);
  const rows = await c.dbClient.db.select().from(approvalRequests).where(eq(approvalRequests.orgId, ctx.orgId));
  expect(rows[0]?.status).toBe('rejected');
});

it('provides no merge method on the publisher port or GitHub client', async () => {
  const { fake } = await setup();
  const client = createGitHubAppClient({ appId: '', slug: '', privateKeyPem: '' });
  for (const object of [fake, client]) expect(Object.keys(object).some(k => /merge/i.test(k))).toBe(false);
});

it('transitions incident out of awaiting_approval on rejected approval (escalated when none published, keeps awaiting_approval while sibling verified)', async () => {
  const { c, ctx, input, incident, diff, now } = await setup();
  // Attach a second verified finding on the same incident
  const f2 = await c.services.incidents.attachFinding(ctx, incident.id, {
    findingKey: 'V2',
    title: 'Second verified issue',
    vulnClass: 'auth_bypass',
    severity: 'HIGH',
    branchName: 'antflow/fix-test-finding-2',
  });
  await c.services.incidents.transitionFinding(ctx, incident.id, f2.id, 'engaging');
  const f2Judge = await recordFixedJudgeSession(c, ctx.orgId, incident.id, f2.id, now.toISOString());
  await c.services.incidents.transitionFinding(ctx, incident.id, f2.id, 'verified', { diffSha256: diff, finalVerification: finalVerification(f2.id, diff, f2Judge) });
  await c.repositories.incidents.createTrustReport(ctx, verifiedReport(incident.id, f2.id, diff, f2Judge, now.toISOString()));

  const pending1 = await c.services.githubPublisher.publishFinding(ctx, input);
  expect((await c.services.incidents.get(ctx, incident.id)).incident.status).toBe('awaiting_approval');

  // Rejecting finding 1 while finding 2 is still verified keeps incident in awaiting_approval
  await c.services.githubPublisher.decideApproval(ctx, pending1.approvalRequestId!, 'rejected', 'Not ready');
  expect((await c.services.incidents.get(ctx, incident.id)).incident.status).toBe('awaiting_approval');

  // Once finding 2 is escalated (no verified/rolling_out/pending findings remain) — test single-finding rejection on a fresh setup:
  const single = await setup();
  const singlePending = await single.c.services.githubPublisher.publishFinding(single.ctx, single.input);
  expect((await single.c.services.incidents.get(single.ctx, single.incident.id)).incident.status).toBe('awaiting_approval');
  await single.c.services.githubPublisher.decideApproval(single.ctx, singlePending.approvalRequestId!, 'rejected', 'Decline fix');
  const afterSingleReject = await single.c.services.incidents.get(single.ctx, single.incident.id);
  expect(afterSingleReject.findings[0]?.status).toBe('rejected');
  expect(afterSingleReject.incident.status).toBe('escalated');
});
