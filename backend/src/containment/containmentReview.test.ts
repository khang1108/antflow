import { sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import type { RequestContext } from '../core/context';
import { createDatabaseClient } from '../db/client';
import { organizations, trafficEvents } from '../db/schema';
import type { GatewayRule } from '../engine/contracts/incident';
import { createSecretRedactor } from '../engine/guardrails/secretRedactor';
import { buildRequestExcerpt, sliceRequest } from '../monitoring/requestExcerpt';
import { createContainmentRepository } from './containment.repository';
import { createContainmentReviewer, type ContainmentOfficerPort } from './containmentReview';

const ctx: RequestContext = { orgId: 'org1', actorId: 'usr_1', correlationId: 'c1' };
const redactor = createSecretRedactor();
const rule: GatewayRule = {
  id: 'r-proto',
  kind: 'block_signature',
  method: 'PATCH',
  path: '/me/preferences',
  matchers: [{ location: 'body', pattern: 'isPremium' }],
  description: 'Block isPremium writes on preferences',
};

function excerpt(body: string) {
  return buildRequestExcerpt(
    sliceRequest({ query: '', contentType: 'application/json', body: Buffer.from(body), authorization: undefined, clientIp: '10.0.0.1', salt: 's' }),
    redactor,
  );
}

async function setup() {
  const dbClient = createDatabaseClient(':memory:');
  // The action's incident chain is irrelevant to the review; skip it.
  await dbClient.db.run(sql`PRAGMA foreign_keys = OFF`);
  await dbClient.db.insert(organizations).values({ id: 'org1', name: 'Org', createdAt: 'now', updatedAt: 'now' });
  const rows: Array<{ demoActor: string | null; status: number; body: string; blocked?: string }> = [
    { demoActor: 'legit', status: 200, body: '{"theme":"dark"}' },
    { demoActor: 'legit', status: 200, body: '{"theme":"light","isPremium":false}' }, // legit but matched: a false positive
    { demoActor: null, status: 204, body: '{"lang":"vi"}' },
    { demoActor: null, status: 500, body: '{"isPremium":true}' }, // unlabeled non-2xx: not counted as legit
    { demoActor: 'attacker', status: 200, body: '{"isPremium":true}' }, // attacker: never part of the sample
    { demoActor: 'legit', status: 403, body: '{"isPremium":true}', blocked: 'r-proto' }, // already blocked: excluded
  ];
  await dbClient.db.insert(trafficEvents).values(rows.map((row, i) => ({
    id: `te_${i}`, orgId: 'org1', targetId: 'finledger-pay', variant: 'stable', method: 'PATCH', path: '/me/preferences',
    status: row.status, latencyMs: 5, blockedByRuleId: row.blocked ?? null, demoActor: row.demoActor, attackSucceeded: null,
    requestExcerpt: excerpt(row.body), occurredAt: `2026-11-25T10:00:0${i}.000Z`, expiresAt: '2026-12-25T00:00:00.000Z',
  })));
  const repo = createContainmentRepository(dbClient);
  const action = await repo.create('org1', {
    incidentId: 'inc_1', targetId: 'finledger-pay', status: 'pending_approval', rule, policyId: null,
    approvalRequestId: 'apr_1', expiresAt: '2026-11-26T00:00:00.000Z', nowIso: '2026-11-25T10:00:00.000Z',
  });
  return { dbClient, repo, action };
}

describe('I-7 — the Containment Officer review cannot change the rule or its state', () => {
  it('attaches the replayed false-positive rate and rationale; rule, status and expiry are unchanged', async () => {
    const { dbClient, repo, action } = await setup();
    const officer: ContainmentOfficerPort = {
      authorize: vi.fn(async () => 'wrk_officer'),
      explain: vi.fn(async () => 'Blocks premium-toggle saves for some users; 1 of 3 legit requests matched.'),
    };
    const reviewer = createContainmentReviewer({ dbClient, repo, officer, clock: { now: () => new Date('2026-11-25T11:00:00Z') } });

    const review = await reviewer.reviewContainment(ctx, action);
    expect(review).toMatchObject({ sampledLegitRequests: 3, matchedLegitRequests: 1, reviewedBy: 'wrk_officer' });
    expect(review.falsePositiveRate).toBeCloseTo(1 / 3);
    expect(review.rationale).toMatch(/premium-toggle/);

    const stored = (await repo.findById('org1', action.id))!;
    expect(stored.review).toEqual(review);
    expect(JSON.stringify(stored.rule)).toBe(JSON.stringify(action.rule));
    expect(stored.status).toBe('pending_approval');
    expect(stored.expiresAt).toBe(action.expiresAt);
    expect(stored.approvalRequestId).toBe(action.approvalRequestId);

    // A later lifecycle write (status change) keeps the review: the merge never drops it.
    const activated = await repo.updateStatus('org1', action.id, ['pending_approval'], {
      status: 'active', activatedAt: '2026-11-25T12:00:00.000Z', lifecycle: { deployment: null, history: [] }, nowIso: '2026-11-25T12:00:00.000Z',
    });
    expect(activated?.review).toEqual(review);
  });

  it('a model or gate failure leaves rationale null but still attaches the deterministic rate', async () => {
    const { dbClient, repo, action } = await setup();
    const officer: ContainmentOfficerPort = {
      authorize: vi.fn(async () => { throw new Error('denied'); }),
      explain: vi.fn(async () => 'never'),
    };
    const reviewer = createContainmentReviewer({ dbClient, repo, officer, clock: { now: () => new Date('2026-11-25T11:00:00Z') } });
    const review = await reviewer.reviewContainment(ctx, action);
    expect(review.rationale).toBeNull();
    expect(review.reviewedBy).toBeNull();
    expect(review.sampledLegitRequests).toBe(3);
    expect(officer.explain).not.toHaveBeenCalled();
    expect((await repo.findById('org1', action.id))?.status).toBe('pending_approval');
  });
});
