import { afterEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '../../container';
import type { FindingCandidate } from '../../contracts/campaign';
import { ACTIVATION_TRANSITIONS, fourEyesViolation } from '../../platform/governance/activationRequests';
import { routePatternFromPath, suppressionProposalFromFalsePositive } from './suppression';

/**
 * Plan 6.8 / design §10.1 invariants: a false positive only PROPOSES a narrow suppression rule; it
 * suppresses nothing until a second person activates it, the proposer can never decide their own
 * request, and an activation request is single-use.
 */
const candidate = (path: string, vulnClass = 'bola'): FindingCandidate =>
  ({
    id: 'c1',
    campaignId: 'camp',
    vulnClass,
    title: 'Read another wallet',
    exploit: { id: 's', description: 'd', requests: [{ method: 'GET', path }] },
  }) as unknown as FindingCandidate;

describe('suppression rules and four-eyes activation', () => {
  let container: AppContainer | undefined;
  afterEach(async () => {
    await container?.close();
    container = undefined;
  });

  it('derives a route-level, single-class rule from the winning exploit', () => {
    expect(routePatternFromPath('/wallets/123/tx/9f1c2b3a-1111-2222-3333-444455556666?x=1')).toBe('/wallets/:id/tx/:id');
    const proposal = suppressionProposalFromFalsePositive({
      incidentId: 'inc1',
      targetId: 'gw',
      vulnClass: 'bola',
      findingTitle: 't',
      firstRequest: { method: 'get', path: '/wallets/42', service: 'wallet' },
      note: null,
    });
    expect(proposal).toMatchObject({ targetId: 'wallet', vulnClass: 'bola', method: 'GET', pathPattern: '/wallets/:id' });
  });

  it('a human proposer cannot decide; requests are single-use', () => {
    expect(fourEyesViolation({ proposedBy: 'h1', proposedByKind: 'human', status: 'pending' }, 'h1')).toMatch(/Four-eyes/);
    expect(fourEyesViolation({ proposedBy: 'h1', proposedByKind: 'human', status: 'pending' }, 'h2')).toBeNull();
    expect(fourEyesViolation({ proposedBy: 'improver', proposedByKind: 'agent', status: 'pending' }, 'h1')).toBeNull();
    expect(ACTIVATION_TRANSITIONS.consumed).toEqual([]);
    expect(ACTIVATION_TRANSITIONS.rejected).toEqual([]);
    expect(ACTIVATION_TRANSITIONS.pending).not.toContain('consumed');
  });

  it('a proposed rule suppresses nothing until a second person activates it', async () => {
    container = createContainer();
    const c = container;
    const signed = await c.services.auth.signUp(
      { orgName: 'Sup', email: 'sup@example.com', displayName: 'Sup Admin', password: 'StrongPassword!123' },
      { correlationId: 'seed' },
    );
    const ctx = { orgId: signed.session.organization.id, actorId: signed.session.principal.id, correlationId: 'sup-test' };
    const second = await c.services.members.create(
      { ...ctx, roles: ['org_admin'] },
      { email: 'second@example.com', displayName: 'Second Engineer', password: 'StrongPassword!123', roles: ['security_engineer'] },
    );
    const ctx2 = { ...ctx, actorId: second.id };

    const rule = await c.services.suppressions.propose(ctx, {
      targetId: 'wallet', vulnClass: 'bola', method: 'GET', pathPattern: '/wallets/:id', reason: 'public by design', sourceIncidentId: null,
    });
    const request = await c.services.activationRequests.propose(ctx, {
      subjectKind: 'suppression_rule', subjectId: rule.id, proposedBy: ctx.actorId, proposedByKind: 'human',
    });
    expect(await c.services.suppressions.matchFor(ctx.orgId, 'wallet', candidate('/wallets/7'))).toBeNull();

    await expect(c.services.activationRequests.decide(ctx, request.id, { decision: 'approved' })).rejects.toThrow(/Four-eyes/);
    expect(await c.services.suppressions.matchFor(ctx.orgId, 'wallet', candidate('/wallets/7'))).toBeNull();

    const decided = await c.services.activationRequests.decide(ctx2, request.id, { decision: 'approved' });
    expect(decided.status).toBe('consumed');
    expect((await c.services.suppressions.matchFor(ctx.orgId, 'wallet', candidate('/wallets/7')))?.id).toBe(rule.id);
    // Narrow: another class or route is still judged.
    expect(await c.services.suppressions.matchFor(ctx.orgId, 'wallet', candidate('/wallets/7', 'sqli'))).toBeNull();
    expect(await c.services.suppressions.matchFor(ctx.orgId, 'wallet', candidate('/admin/7'))).toBeNull();
    await expect(c.services.activationRequests.decide(ctx2, request.id, { decision: 'approved' })).rejects.toThrow();

    await c.services.suppressions.setStatus(ctx2, rule.id, 'revoked');
    expect(await c.services.suppressions.matchFor(ctx.orgId, 'wallet', candidate('/wallets/7'))).toBeNull();
  });
});
