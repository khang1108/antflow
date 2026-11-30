import { afterEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '../../container';
import { createSkillVersionsRepository, skillOverrideResolver } from './skillVersions.repository';

/** Design §10.2 invariant: an improver's proposal never reaches `load_skill` until a human approves it. */
describe('skill version gate', () => {
  let container: AppContainer | undefined;
  afterEach(async () => {
    await container?.close();
    container = undefined;
  });

  it('serves only the latest approved, regression-passed version; proposals and rejections are never served', async () => {
    container = createContainer();
    const signed = await container.services.auth.signUp(
      { orgName: 'Skills', email: 'skills@example.com', displayName: 'Skills', password: 'StrongPassword!123' },
      { correlationId: 'seed' },
    );
    const orgId = signed.session.organization.id;
    const repo = createSkillVersionsRepository(container.dbClient);
    const resolve = skillOverrideResolver(repo, orgId);
    const propose = (body: string) =>
      repo.propose({
        orgId,
        skillId: 'owasp-deep',
        team: 'red',
        body,
        rationale: 'Generalizes a confirmed technique',
        proposedByAgent: 'skill-improver',
        triggerKind: 'finding_confirmed',
        triggerRef: 'cand-1',
        targetId: 'test',
        nowIso: new Date().toISOString(),
      });

    const now = () => new Date().toISOString();
    const passRegression = async (id: string) => {
      await repo.startRegression(orgId, id);
      await repo.finishRegression(orgId, id, { status: 'passed', report: null, error: null }, now());
    };

    const v2 = await propose('version two');
    expect(v2.version).toBe(2);
    expect(await resolve('owasp-deep')).toBeNull();

    // Design §10.2: no approval before the answer-key regression has passed.
    await expect(repo.approve(orgId, v2.id, 'human-1', now())).rejects.toThrow(/not been run/);
    await repo.startRegression(orgId, v2.id);
    await expect(repo.approve(orgId, v2.id, 'human-1', now())).rejects.toThrow(/running/);
    await repo.finishRegression(orgId, v2.id, { status: 'failed', report: null, error: null }, now());
    await expect(repo.approve(orgId, v2.id, 'human-1', now())).rejects.toThrow(/failed/);
    await passRegression(v2.id);

    await repo.approve(orgId, v2.id, 'human-1', new Date().toISOString());
    expect(await resolve('owasp-deep')).toBe('version two');

    const v3 = await propose('version three');
    await repo.reject(orgId, v3.id, 'human-1', new Date().toISOString());
    expect(await resolve('owasp-deep')).toBe('version two');
    await expect(repo.approve(orgId, v3.id, 'human-1', new Date().toISOString())).rejects.toThrow(/already rejected/);

    const v4 = await propose('version four');
    await passRegression(v4.id);
    await repo.approve(orgId, v4.id, 'human-1', new Date().toISOString());
    expect(await resolve('owasp-deep')).toBe('version four');
    expect((await repo.get(orgId, v2.id)).status).toBe('superseded');
  });
});
