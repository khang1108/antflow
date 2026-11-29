import { afterEach, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '../../container';
import Fastify from 'fastify';
import { securityRoutes } from '../../api/v1/security';
import { notificationOutbox, digitalWorkers } from '../../db/schema';
import { eq } from 'drizzle-orm';
import { createNotificationDispatcher } from './notifications.dispatcher';
import { createInAppChannel } from './channels/inAppChannel';
import { createOutboxDispatcherJob } from './outboxDispatcher.job';
import { targetManifestSchema } from '../../contracts/types';

let container: AppContainer;
let now = new Date('2026-01-01T00:00:00.000Z');
let needsClose = false;
afterEach(async () => { if (needsClose) await container.close(); needsClose = false; });
async function setup() {
  now = new Date('2026-01-01T00:00:00.000Z');
  container = createContainer({ clock: { now: () => now } });
  needsClose = true;
  await container.jobs.outboxDispatcher.stop();
  const signed = await container.services.auth.signUp({ orgName: 'Test', email: 'notify@example.com', displayName: 'Tester', password: 'StrongPassword!123' }, { correlationId: 'seed' });
  const ctx = { orgId: signed.session.organization.id, actorId: signed.session.principal.id, correlationId: 'test' };
  const created = await container.services.workers.createWorker(ctx, {
    displayName: 'Responder', roleTitle: 'Security', department: 'Security', summary: 'Responds', accentColor: 'teal',
    initialJd: { mission: 'Respond', responsibilities: ['Triage'], permittedOutcomes: ['Resolved'], capabilities: ['intel:advisory:read'], escalationPolicy: 'Escalate', kpis: ['MTTR'], policyRefs: [] },
    initialGrants: [],
  });
  await container.dbClient.db.update(digitalWorkers).set({ lifecycleState: 'active' }).where(eq(digitalWorkers.id, created.worker.id));
  const incident = await container.services.incidents.open(ctx, { source: 'audit', targetId: 'test', accountableHumanId: ctx.actorId, severity: 'HIGH', title: 'Incident' });
  return { ctx, incident };
}

it('I-9 enqueues routed channels atomically and deduplicates; rolls back with transition', async () => {
  const { ctx, incident } = await setup();
  await container.repositories.securityTargets.create(ctx, { ownerPrincipalId: ctx.actorId, nowIso: now.toISOString(), manifest: targetManifestSchema.parse({ targetId: 'test', displayName: 'Test', repoRef: 'https://github.com/example/test', runtime: { language: 'node_ts', startCommand: 'node index.js', healthUrl: 'http://localhost:3000', testCommand: 'npm test' }, notificationRoutes: [{ minSeverity: 'HIGH', channelIds: ['slack:alerts'] }, { minSeverity: 'CRITICAL', channelIds: ['teams:critical'] }] }) });
  await expect(container.dbClient.withTransaction(async () => {
    await container.services.incidents.transition(ctx, incident.id, 'failed', { reason: 'Failure' });
    throw new Error('rollback');
  })).rejects.toThrow('rollback');
  expect((await container.services.incidents.get(ctx, incident.id)).incident.status).toBe('received');
  expect(await container.dbClient.db.select().from(notificationOutbox).where(eq(notificationOutbox.orgId, ctx.orgId))).toHaveLength(0);
  await container.services.incidents.transition(ctx, incident.id, 'failed', { reason: 'Failure' });
  await container.services.notifications.enqueue(ctx, { incidentId: incident.id, targetId: 'test', eventKind: 'failed', severity: 'HIGH', title: 'Duplicate', summary: 'Duplicate' });
  const rows = await container.dbClient.db.select().from(notificationOutbox).where(eq(notificationOutbox.orgId, ctx.orgId));
  expect(rows.map(r => r.channelId).sort()).toEqual(['in_app', 'slack:alerts']);
});

it('redacts secrets, delivers in_app and isolates read/list by organization', async () => {
  const { ctx, incident } = await setup();
  const secret = `ghp_${'a'.repeat(36)}`;
  await container.services.notifications.enqueue(ctx, { incidentId: incident.id, targetId: 'test', eventKind: 'failed', severity: 'HIGH', title: secret, summary: `AKIAIOSFODNN7EXAMPLE ${secret}` });
  await container.jobs.outboxDispatcher.tick();
  const [row] = await container.services.notifications.listInAppNotifications(ctx.orgId);
  if (!row) throw new Error('Expected delivered notification');
  expect(row.title).not.toContain(secret);
  expect(row.summary).not.toContain('AKIAIOSFODNN7EXAMPLE');
  expect(row.status).toBe('sent');
  expect(row.sentAt).toBe(now.toISOString());
  expect(row.deepLink).toBe(`/incidents/${incident.id}`);
  const app = Fastify();
  await app.register(securityRoutes, {
    prefix: '/api/v1/security', notifications: container.services.notifications,
    policies: container.services.policies, githubPublisher: container.services.githubPublisher, containment: container.services.containment, rollouts: container.services.rollouts, metrics: container.services.metrics, trafficMonitor: container.services.trafficMonitor, canaryScenarios: null, bench: container.services.bench,
    requireRoles: container.guards.requireRoles,
    incidents: container.services.incidents, incidentsRepo: container.repositories.incidents,
    targetsRepo: container.repositories.securityTargets, orgRepo: container.repositories.organizations, audits: container.repositories.audits,
    intel: container.services.intel, auditRuns: container.services.auditRuns, pipeline: container.jobs.incidentPipeline,
    clock: container.security.clock, fixturesRoot: container.fixturesRoot,
    authenticate: async (request) => {
      request.authContext = { ...ctx, orgId: request.headers['x-test-org'] === 'other' ? 'other' : ctx.orgId, sessionId: 'test', roles: ['member'], email: 'notify@example.com' };
    },
  });
  try {
    expect((await app.inject({ url: '/api/v1/security/notifications' })).json().notifications).toHaveLength(1);
    expect((await app.inject({ url: '/api/v1/security/notifications', headers: { 'x-test-org': 'other' } })).json().notifications).toEqual([]);
    // Repository-level NotFound is intentionally propagated by this isolated route harness.
    expect((await app.inject({ method: 'POST', url: `/api/v1/security/notifications/${row.id}/read`, headers: { 'x-test-org': 'other' } })).statusCode).toBeGreaterThanOrEqual(400);
    expect((await app.inject({ method: 'POST', url: `/api/v1/security/notifications/${row.id}/read` })).statusCode).toBe(200);
    expect((await app.inject({ url: '/api/v1/security/notifications?limit=101' })).statusCode).toBeGreaterThanOrEqual(400);
  } finally { await app.close(); }
  expect(await container.services.notifications.listInAppNotifications('other')).toEqual([]);
  await expect(container.services.notifications.markNotificationRead('other', row.id, now.toISOString())).rejects.toThrow('Notification not found');
  await container.services.notifications.markNotificationRead(ctx.orgId, row.id, now.toISOString());
  expect(await container.services.notifications.listInAppNotifications(ctx.orgId, { unreadOnly: true })).toEqual([]);
});

it('retries delivery three times with backoff and fails unknown adapters immediately', async () => {
  const { ctx, incident } = await setup();
  await container.services.notifications.enqueue(ctx, { incidentId: incident.id, targetId: 'test', eventKind: 'failed', severity: 'HIGH', title: 'Failure', summary: 'Failed' });
  let calls = 0;
  const dispatcher = createNotificationDispatcher({ dbClient: container.dbClient, incidents: container.services.incidents, audits: container.repositories.audits, clock: container.security.clock, channels: [{ ...createInAppChannel(), async send() { calls++; throw new Error('Delivery failed'); } }] });
  const get = () => container.dbClient.db.select().from(notificationOutbox).where(eq(notificationOutbox.orgId, ctx.orgId)).get();
  await dispatcher.dispatchPending();
  expect((await get())?.nextAttemptAt).toBe('2026-01-01T00:00:05.000Z');
  await dispatcher.dispatchPending(); expect(calls).toBe(1);
  now = new Date(now.getTime() + 5000);
  await dispatcher.dispatchPending();
  expect((await get())?.nextAttemptAt).toBe('2026-01-01T00:00:25.000Z');
  now = new Date(now.getTime() + 20000);
  await dispatcher.dispatchPending();
  expect((await get())?.status).toBe('failed'); expect(calls).toBe(3);
  await container.dbClient.db.update(notificationOutbox).set({ status: 'pending', attempts: 0, channelId: 'unknown' }).where(eq(notificationOutbox.orgId, ctx.orgId));
  await container.jobs.outboxDispatcher.tick();
  expect((await get())?.status).toBe('failed');
  expect((await get())?.attempts).toBe(1);
  const events = await container.repositories.incidents.listRuntimeEvents(ctx.orgId, incident.sessionId, 0);
  expect(events.filter(e => e.eventType === 'NOTIFICATION_SENT_FAILED')).toHaveLength(4);
});

it('prevents overlapping job ticks and drains on stop', async () => {
  let release: (() => void) | undefined;
  let calls = 0;
  const job = createOutboxDispatcherJob({ dispatchPending: () => {
    calls++;
    return new Promise<void>(resolve => { release = resolve; });
  } });
  const first = job.tick();
  const second = job.tick();
  expect(calls).toBe(1);
  release?.();
  await Promise.all([first, second, job.stop()]);
});
