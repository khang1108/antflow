import { afterEach, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { buildApp } from '../../app';
import { humanPrincipals } from '../../db/schema';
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
  return { c, ctx, incident, setRoles, activateApproved, advance: (ms: number) => { now = new Date(now.getTime() + ms); } };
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

  const lifted = await c.services.containment.lift(ctx, action.id, 'False positive confirmed by admin');
  expect(lifted.status).toBe('lifted');
  expect(c.gateway.activeRuleIds(ctx.orgId, 'mb')).toEqual([]);
  const audits = await c.repositories.audits.listByOrg(ctx.orgId);
  expect(audits.some((a) => a.action === 'containment.activated')).toBe(true);
  expect(audits.some((a) => a.action === 'containment.lifted')).toBe(true);
});

it('P-3 a non-admin can lift only once the incident is resolved', async () => {
  const { c, ctx, incident, setRoles, activateApproved } = await setup({ roles: ['member'] });
  // The accountable human may approve without org_admin; lifting early still needs org_admin.
  const action = await activateApproved();
  await expect(c.services.containment.lift(ctx, action.id, 'done')).rejects.toThrow(/org_admin|resolved/);
  await setRoles(['org_admin']);
  await c.services.incidents.transition(ctx, incident.id, 'pr_opened', { reason: 'Draft PR' });
  await c.services.incidents.transition(ctx, incident.id, 'resolved', { reason: 'Merged' });
  await setRoles(['member']);
  await c.services.containment.liftForResolvedIncident(ctx, incident.id);
  expect((await c.services.containment.getForIncident(ctx, incident.id)).actions[0]?.status).toBe('lifted');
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
