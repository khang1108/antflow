import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '../../container';
import { resolveBackendSrcPath } from '../../core/config/paths';

/**
 * Plan 6.9 / design §10 row 5 invariants: an edited playbook is validated like a shipped file and
 * keeps its id; campaigns keep the shipped version until a second person activates the edit.
 */
describe('playbook versions', () => {
  let container: AppContainer | undefined;
  afterEach(async () => {
    await container?.close();
    container = undefined;
  });

  it('serves an edited playbook only after a second person activates it', async () => {
    container = createContainer();
    const c = container;
    const signed = await c.services.auth.signUp(
      { orgName: 'Pbv', email: 'pbv@example.com', displayName: 'Pbv Admin', password: 'StrongPassword!123' },
      { correlationId: 'seed' },
    );
    const ctx = { orgId: signed.session.organization.id, actorId: signed.session.principal.id, correlationId: 'pbv-test' };
    const second = await c.services.members.create(
      { ...ctx, roles: ['org_admin'] },
      { email: 'pbv2@example.com', displayName: 'Second Engineer', password: 'StrongPassword!123', roles: ['security_engineer'] },
    );
    const ctx2 = { ...ctx, actorId: second.id };
    const shipped = readFileSync(resolveBackendSrcPath('workforce', 'playbooks', 'api1-bola.playbook.md'), 'utf-8');

    await expect(
      c.services.playbookVersions.propose(ctx, 'api1-bola', { markdown: shipped.replace('id: api1-bola', 'id: api9-other'), rationale: 'r' }),
    ).rejects.toThrow(/must stay 'api1-bola'/);
    await expect(c.services.playbookVersions.propose(ctx, 'api1-bola', { markdown: '---\nid: api1-bola\n---\n', rationale: 'r' })).rejects.toThrow();

    const edited = `${shipped}\nAlso try the legacy /v0 routes.\n`;
    const version = await c.services.playbookVersions.propose(ctx, 'api1-bola', { markdown: edited, rationale: 'legacy routes' });
    expect(version.version).toBe(2);
    expect(version.regression).toBe('not_available');
    const request = await c.services.activationRequests.propose(ctx, {
      subjectKind: 'playbook_version', subjectId: version.id, proposedBy: ctx.actorId, proposedByKind: 'human',
    });
    expect((await c.services.playbookVersions.effectivePlaybooks(ctx.orgId)).get('api1-bola')!.frontmatter.version).toBe(1);

    await expect(c.services.activationRequests.decide(ctx, request.id, { decision: 'approved' })).rejects.toThrow(/Four-eyes/);
    await c.services.activationRequests.decide(ctx2, request.id, { decision: 'approved' });
    const served = (await c.services.playbookVersions.effectivePlaybooks(ctx.orgId)).get('api1-bola')!;
    expect(served.frontmatter.version).toBe(2);
    expect(served.body).toContain('legacy /v0');

    // Another org still gets the shipped file.
    expect((await c.services.playbookVersions.effectivePlaybooks('org_other')).get('api1-bola')!.frontmatter.version).toBe(1);
  });
});
