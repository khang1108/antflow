import { afterEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '../../container';
import { targetManifestSchema } from '../../contracts/types';

/**
 * Phase 8 invariants: a human non-TP verdict stops an open incident (no Draft PR follows), and an
 * engineer can only approve an invariant whose check the Arbiter has actually frozen.
 */
describe('engineer-in-the-loop invariants', () => {
  let container: AppContainer | undefined;
  afterEach(async () => {
    await container?.close();
    container = undefined;
  });

  async function seed() {
    container = createContainer();
    const c = container;
    const signed = await c.services.auth.signUp(
      { orgName: 'Feedback', email: 'feedback@example.com', displayName: 'Feedback', password: 'StrongPassword!123' },
      { correlationId: 'seed' },
    );
    const ctx = { orgId: signed.session.organization.id, actorId: signed.session.principal.id, correlationId: 'feedback-test' };
    await c.repositories.securityTargets.create(ctx, {
      ownerPrincipalId: ctx.actorId,
      nowIso: new Date().toISOString(),
      manifest: targetManifestSchema.parse({
        targetId: 'test',
        displayName: 'Test',
        repoRef: 'https://github.com/example/test',
        runtime: { language: 'node_ts', startCommand: 'node index.js', testCommand: 'npm test' },
        businessInvariants: ['A wallet balance never goes negative'],
      }),
    });
    return { c, ctx };
  }

  it('a false-positive verdict cancels an open incident and is recorded', async () => {
    const { c, ctx } = await seed();
    const incident = await c.services.incidents.open(ctx, { source: 'audit', targetId: 'test', accountableHumanId: ctx.actorId, severity: 'HIGH' });
    await c.services.incidents.transition(ctx, incident.id, 'triaging', { reason: 'Triage' });

    await expect(c.services.findingFeedback.record(ctx, incident.id, { verdict: 'false_positive' })).rejects.toThrow();
    await c.services.findingFeedback.record(ctx, incident.id, { verdict: 'false_positive', note: 'Public by design' });

    const { incident: after } = await c.services.incidents.get(ctx, incident.id);
    expect(after.status).toBe('cancelled');
    expect((await c.services.findingFeedback.list(ctx, incident.id)).map((f) => f.verdict)).toEqual(['false_positive']);
  });

  it('a manifest invariant is seeded once and cannot be reviewed before a check is frozen', async () => {
    const { c, ctx } = await seed();
    const first = await c.services.businessInvariants.list(ctx, 'test');
    const second = await c.services.businessInvariants.list(ctx, 'test');
    expect(first).toHaveLength(1);
    expect(second.map((inv) => inv.id)).toEqual(first.map((inv) => inv.id));
    expect(first[0]!.declaredBy).toBe('manifest');

    await expect(c.services.businessInvariants.review(ctx, first[0]!.id)).rejects.toThrow(/no frozen check/i);
    expect(await c.services.businessInvariants.listReviewed(ctx.orgId, 'test')).toEqual([]);
  });
});
