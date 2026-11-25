import { afterEach, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { buildApp } from '../../app';
import { humanPrincipals, notificationOutbox, securityFindings } from '../../db/schema';
import { targetManifestSchema } from '../security-engine/contracts/types';
import type { GatewayRule } from '../security-engine/contracts/incident';

const close: (() => Promise<void>)[] = [];
afterEach(async () => { for (const fn of close.splice(0)) await fn(); });

const rule: GatewayRule = {
  id: 'sig_test', kind: 'block_signature', method: null, path: '/me/preferences',
  matchers: [{ location: 'body', pattern: '__proto__' }], description: 'Block prototype pollution tokens',
};

async function setup(options: { roles: string[] }) {
  let now = new Date('2026-01-01T00:00:00.000Z');
  const built = buildApp({ clock: { now: () => now }, pipelineSteps: [] });
  close.push(() => built.app.close());
  const c = built.container;
  await c.jobs.outboxDispatcher.stop(); await c.jobs.prStatusPoller.stop(); await c.jobs.containmentJob.stop();
  const signed = await c.services.auth.signUp({ orgName: 'Contain', email: 'contain@example.com', displayName: 'Admin', password: 'StrongPassword!123' }, { correlationId: 'seed' });
  const ctx = { orgId: signed.session.organization.id, actorId: signed.session.principal.id, correlationId: 'containment-test' };
  const setRoles = (roles: string[]) => c.dbClient.db.update(humanPrincipals).set({ rolesJson: JSON.stringify(roles) })
    .where(and(eq(humanPrincipals.orgId, ctx.orgId), eq(humanPrincipals.id, ctx.actorId)));
  await setRoles(['org_admin']);
  await c.repositories.securityTargets.create(ctx, { ownerPrincipalId: ctx.actorId, nowIso: now.toISOString(), manifest: targetManifestSchema.parse({ targetId: 'mb', displayName: 'MiniBank', repoRef: 'https://github.com/example/mb', githubRepo: 'example/mb', runtime: { language: 'node_ts', startCommand: 'node index.js', testCommand: 'npm test' } }) });
  await c.services.policies.signPolicy(ctx, { targetId: 'mb', githubRepo: 'example/mb', expiresAt: '2026-03-01T00:00:00.000Z', level2Enabled: true });
  const incident = await c.services.incidents.open(ctx, { source: 'audit', targetId: 'mb', accountableHumanId: ctx.actorId, severity: 'HIGH' });
  await c.services.incidents.transition(ctx, incident.id, 'triaging', { reason: 'Triage' });
  await c.services.incidents.transition(ctx, incident.id, 'exploiting', { reason: 'Reachable' });
  await c.services.incidents.transition(ctx, incident.id, 'contained_remediating', { reason: 'Confirmed' });
  await setRoles(options.roles);
  /** Proposal + human approval: the only way a rule reaches the gateway. */
  const activateApproved = async () => {
    const pending = await c.services.containment.activate(ctx, { incidentId: incident.id, rule });
    return c.services.containment.decide(ctx, pending.id, 'approved');
  };
  return { c, ctx, incident, token: signed.token, app: built.app, setRoles, activateApproved, advance: (ms: number) => { now = new Date(now.getTime() + ms); } };
}

it('P-3 rollback (control-plane actor) cannot lift containment; org_admin can', async () => {
  const { c, ctx, incident, activateApproved } = await setup({ roles: ['org_admin'] });
  const action = await activateApproved();
  expect(action.status).toBe('active');
  expect(c.gateway.activeRuleIds(ctx.orgId, 'mb')).toEqual(['sig_test']);
  expect((await c.services.incidents.get(ctx, incident.id)).incident.containmentMode).toBe('active');

  const controller = { ...ctx, actorId: 'system:rollout-controller' };
  await expect(c.services.containment.lift(controller, action.id, 'rollback')).rejects.toThrow(/org_admin|resolved/);
  expect(c.gateway.activeRuleIds(ctx.orgId, 'mb')).toEqual(['sig_test']);

  const lifted = await c.services.containment.lift(ctx, action.id, 'False positive confirmed by admin', true);
  expect(lifted.status).toBe('lifted');
  expect(c.gateway.activeRuleIds(ctx.orgId, 'mb')).toEqual([]);
  const audits = await c.repositories.audits.listByOrg(ctx.orgId);
  expect(audits.some((a) => a.action === 'containment.activated')).toBe(true);
  expect(audits.some((a) => a.action === 'containment.lifted')).toBe(true);
});

it('even a resolved incident requires a human admin; merge alone keeps Shield armed', async () => {
  const { c, ctx, incident, setRoles, activateApproved } = await setup({ roles: ['member'] });
  // The accountable human may approve without org_admin; lifting early still needs org_admin.
  const action = await activateApproved();
  await expect(c.services.containment.lift(ctx, action.id, 'done')).rejects.toThrow(/org_admin|resolved/);
  await setRoles(['org_admin']);
  await c.services.incidents.transition(ctx, incident.id, 'pr_opened', { reason: 'Draft PR' });
  await c.services.incidents.transition(ctx, incident.id, 'resolved', { reason: 'Merged' });
  await setRoles(['member']);
  await expect(c.services.containment.lift(ctx, action.id, 'merged')).rejects.toThrow(/org_admin/);
  await expect(c.services.containment.lift({ ...ctx, actorId: 'system:pr-status-poller' }, action.id, 'merged')).rejects.toThrow(/org_admin/);
  expect((await c.services.containment.getForIncident(ctx, incident.id)).actions[0]?.status).toBe('active');
  expect(c.gateway.activeRuleIds(ctx.orgId, 'mb')).toEqual(['sig_test']);
});

it('P-3 containment expires at expiresAt and leaves the gateway', async () => {
  const { c, ctx, incident, advance, activateApproved } = await setup({ roles: ['org_admin'] });
  const action = await activateApproved();
  advance(Date.parse(action.expiresAt) - Date.parse('2026-01-01T00:00:00.000Z'));
  expect(await c.services.containment.expireDue(new Date(Date.parse(action.expiresAt)).toISOString())).toBe(1);
  expect((await c.services.containment.getForIncident(ctx, incident.id)).actions[0]?.status).toBe('expired');
  expect(c.gateway.activeRuleIds(ctx.orgId, 'mb')).toEqual([]);
  expect((await c.services.incidents.get(ctx, incident.id)).incident.containmentMode).toBe('expired');
});

it('P-3 a signed policy never arms containment by itself: the rule waits for human approval', async () => {
  const { c, ctx, incident } = await setup({ roles: ['org_admin'] });
  const pending = await c.services.containment.activate(ctx, { incidentId: incident.id, rule });
  expect(pending.status).toBe('pending_approval');
  expect(pending.approvalRequestId).toBeTruthy();
  expect(c.gateway.activeRuleIds(ctx.orgId, 'mb')).toEqual([]);
  const active = await c.services.containment.decide(ctx, pending.id, 'approved');
  expect(active.status).toBe('active');
  expect(c.gateway.activeRuleIds(ctx.orgId, 'mb')).toEqual(['sig_test']);
  await expect(c.services.containment.decide(ctx, pending.id, 'approved')).rejects.toThrow(/not waiting/);
});

it('renewal preserves the rule, audits the old expiry and rejects stale or excessive extensions', async () => {
  const { c, ctx, advance, activateApproved } = await setup({ roles: ['org_admin'] });
  const action = await activateApproved();
  advance(24 * 60 * 60_000);
  const expiresAt = '2026-01-09T00:00:00.000Z';
  const input = { expectedExpiresAt: action.expiresAt, expiresAt, reason: 'Waiting for deployment' };
  const renewed = await c.services.containment.renew(ctx, action.id, input);
  expect(renewed.rule).toEqual(action.rule);
  expect(renewed.expiresAt).toBe(expiresAt);
  expect(renewed.history.at(-1)?.kind).toBe('renewed');
  await expect(c.services.containment.renew(ctx, action.id, { ...input, expiresAt: '2026-01-08T12:00:00.000Z' })).rejects.toThrow();
  await expect(c.services.containment.renew(ctx, action.id, { ...input, expiresAt: '2026-02-01T00:00:00.000Z' })).rejects.toThrow(/7 days/);
  expect((await c.repositories.audits.listByOrg(ctx.orgId)).some(a => a.action === 'containment.renewed')).toBe(true);
});

it('renewal and deployment confirmation enforce admin and organization boundaries', async () => {
  const { c, ctx, setRoles, activateApproved, app, token } = await setup({ roles: ['org_admin'] });
  const action = await activateApproved();
  const input = { expectedExpiresAt: action.expiresAt, expiresAt: '2026-01-09T00:00:00.000Z', reason: 'Wait' };
  await expect(c.services.containment.renew({ ...ctx, orgId: 'another-org' }, action.id, input)).rejects.toThrow();
  await setRoles(['member']);
  await expect(c.services.containment.renew(ctx, action.id, input)).rejects.toThrow(/org_admin/);
  await expect(c.services.containment.confirmDeployment(ctx, action.id, { environment: 'production', revision: 'abc', evidence: 'run-1' })).rejects.toThrow(/org_admin/);
  const response = await app.inject({ method: 'POST', url: `/api/v1/security/containment/${action.id}/renew`, headers: { authorization: `Bearer ${token}` }, payload: input });
  expect(response.statusCode).toBe(403);
});

it('only one concurrent renewal of the same expiry succeeds', async () => {
  const { c, ctx, incident, advance, activateApproved } = await setup({ roles: ['org_admin'] });
  const action = await activateApproved();
  advance(24 * 60 * 60_000);
  const results = await Promise.allSettled([
    c.services.containment.renew(ctx, action.id, { expectedExpiresAt: action.expiresAt, expiresAt: '2026-01-08T12:00:00.000Z', reason: 'First reviewer' }),
    c.services.containment.renew(ctx, action.id, { expectedExpiresAt: action.expiresAt, expiresAt: '2026-01-09T00:00:00.000Z', reason: 'Second reviewer' }),
  ]);
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  expect(results.filter(r => r.status === 'rejected')).toHaveLength(1);
  const current = (await c.services.containment.getForIncident(ctx, incident.id)).actions.find(a => a.id === action.id);
  expect(current?.history.filter(e => e.kind === 'renewed')).toHaveLength(1);
});

it('expired protection cannot be renewed or confirmed, even before the expiry job runs', async () => {
  const { c, ctx, advance, activateApproved } = await setup({ roles: ['org_admin'] });
  const action = await activateApproved();
  advance(7 * 24 * 60 * 60_000);
  await expect(c.services.containment.renew(ctx, action.id, { expectedExpiresAt: action.expiresAt, expiresAt: '2026-01-10T00:00:00.000Z', reason: 'Late' })).rejects.toThrow(/unexpired/);
  await expect(c.services.containment.confirmDeployment(ctx, action.id, { environment: 'production', revision: 'abc', evidence: 'run-1' })).rejects.toThrow(/not active/);
});

it('reminders are deduplicated per action and expiry; renewed protection gets a new reminder', async () => {
  const { c, ctx, advance, activateApproved } = await setup({ roles: ['org_admin'] });
  const action = await activateApproved();
  advance(7 * 24 * 60 * 60_000 - 60 * 60_000);
  await c.services.containment.expireDue('2026-01-07T23:00:00.000Z');
  await c.services.containment.expireDue('2026-01-07T23:00:00.000Z');
  const reminders = () => c.dbClient.db.select().from(notificationOutbox).where(and(eq(notificationOutbox.orgId, ctx.orgId), eq(notificationOutbox.eventKind, 'containment_expiring')));
  expect(await reminders()).toHaveLength(1);
  await c.services.containment.renew(ctx, action.id, { expectedExpiresAt: action.expiresAt, expiresAt: '2026-01-09T00:00:00.000Z', reason: 'Wait for release' });
  advance(24 * 60 * 60_000);
  await c.services.containment.expireDue('2026-01-08T23:00:00.000Z');
  expect(await reminders()).toHaveLength(2);
  advance(60 * 60_000);
  await c.services.containment.expireDue('2026-01-09T00:00:00.000Z');
  const expired = await c.dbClient.db.select().from(notificationOutbox).where(and(eq(notificationOutbox.orgId, ctx.orgId), eq(notificationOutbox.eventKind, 'containment_expired')));
  expect(expired).toHaveLength(1);
});

it('manual deployment attestation is distinct from merge and normal removal requires it', async () => {
  const { c, ctx, incident, activateApproved } = await setup({ roles: ['org_admin'] });
  const action = await activateApproved();
  const input = { environment: 'production', revision: 'release-42', evidence: 'CI run 123', note: 'Confirmed by release owner' };
  await expect(c.services.containment.lift(ctx, action.id, 'Merged')).rejects.toThrow(/deployment/);
  await expect(c.services.containment.confirmDeployment(ctx, action.id, input)).rejects.toThrow(/merged/);
  const finding = await c.services.incidents.attachFinding(ctx, incident.id, { findingKey: 'V1', title: 'Issue', vulnClass: 'injection', severity: 'HIGH' });
  // Model the publisher's independently verified merge result, without contacting GitHub.
  await c.dbClient.db.update(securityFindings).set({ status: 'merged' }).where(and(eq(securityFindings.orgId, ctx.orgId), eq(securityFindings.id, finding.id)));
  await c.services.incidents.transition(ctx, incident.id, 'pr_opened', { reason: 'PR opened' });
  await c.services.incidents.transition(ctx, incident.id, 'resolved', { reason: 'PR merged' });
  expect(c.gateway.activeRuleIds(ctx.orgId, 'mb')).toEqual(['sig_test']);
  const confirmed = await c.services.containment.confirmDeployment(ctx, action.id, input);
  expect(confirmed.deployment?.confirmedBy).toBe(ctx.actorId);
  expect(confirmed.deployment?.revision).toBe('release-42');
  expect(c.gateway.activeRuleIds(ctx.orgId, 'mb')).toEqual(['sig_test']);
  const lifted = await c.services.containment.lift(ctx, action.id, 'Release confirmed; remove protection');
  expect(lifted.status).toBe('lifted');
  expect(lifted.history.map(e => e.kind)).toEqual(['activated', 'deployment_confirmed', 'lifted']);
});

it('expiry does not resolve an incident or remove other rules on the same target', async () => {
  const { c, ctx, incident, advance, activateApproved } = await setup({ roles: ['org_admin'] });
  const first = await activateApproved();
  advance(24 * 60 * 60_000);
  const pending = await c.services.containment.activate(ctx, { incidentId: incident.id, rule: { ...rule, id: 'second-rule', path: '/another' } });
  await c.services.containment.decide(ctx, pending.id, 'approved');
  advance(6 * 24 * 60 * 60_000);
  await c.services.containment.expireDue(first.expiresAt);
  expect(c.gateway.activeRuleIds(ctx.orgId, 'mb')).toEqual(['second-rule']);
  expect((await c.services.incidents.get(ctx, incident.id)).incident.status).toBe('contained_remediating');
});
