import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { buildApp } from '../src/app.ts';
import type { MicroApp } from '../src/framework/microApp.ts';
import { consumer, getPublishedMqMessages, resetOfflineMesh } from '../src/mesh/offlineMesh.ts';
import { signInternalRequest } from '../src/middleware/internalAuth.ts';
import { ledgerStore, type LedgerInvariants } from '../src/store/ledgerStore.ts';

describe('paymesh-ledger service & Case 4 split-lock race', () => {
  let app: MicroApp;
  let baseUrl: string;

  before(async () => {
    process.env.PAYMESH_OFFLINE_MESH = '1';
    process.env.INTERNAL_HMAC_SECRET = 'sandbox-only-ledger-hmac';
    app = buildApp();
    baseUrl = await app.listen({ port: 0, host: '127.0.0.1' });
  });

  after(async () => {
    await app.close();
  });

  beforeEach(() => {
    ledgerStore.reset();
    resetOfflineMesh();
  });

  it('serves health and seeded wallet balances', async () => {
    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    assert.deepEqual(await healthRes.json(), { status: 'ok', service: 'paymesh-ledger' });

    const walletRes = await fetch(`${baseUrl}/v1/wallets/wal-buyer-01`);
    assert.equal(walletRes.status, 200);
    assert.deepEqual(await walletRes.json(), {
      walletId: 'wal-buyer-01',
      ownerId: 'user-buyer-01',
      balance: 900_000,
    });
  });

  it('preserves conservationViolated === false across normal debit, capture, and single compensation', async () => {
    const debitRes = await fetch(`${baseUrl}/internal/v1/wallets/wal-buyer-01/debit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ amount: 50_000, reason: 'checkout_hold' }),
    });
    assert.equal(debitRes.status, 200);
    const debitBody = (await debitRes.json()) as { balance: number };
    assert.equal(debitBody.balance, 850_000);

    const captureRes = await fetch(`${baseUrl}/v1/orders/ord-demo-02/capture`, {
      method: 'POST',
    });
    assert.equal(captureRes.status, 200);
    const captureBody = (await captureRes.json()) as { status: string };
    assert.equal(captureBody.status, 'CAPTURED');

    const compRes = await fetch(`${baseUrl}/internal/v1/sagas/ord-demo-01/compensate`, {
      method: 'POST',
    });
    assert.equal(compRes.status, 200);
    const compBody = (await compRes.json()) as { status: string; compensationCount: number };
    assert.equal(compBody.status, 'COMPENSATED');
    assert.equal(compBody.compensationCount, 1);

    // Sequential duplicate compensation is rejected with 409
    const dupCompRes = await fetch(`${baseUrl}/internal/v1/sagas/ord-demo-01/compensate`, {
      method: 'POST',
    });
    assert.equal(dupCompRes.status, 409);

    // Offline MQ stub captured the compensation webhook event
    const mqMessages = getPublishedMqMessages();
    assert.equal(mqMessages.length, 1);
    assert.equal(mqMessages[0]?.queue, 'paymesh.partner.webhook');
    assert.deepEqual(JSON.parse(mqMessages[0]!.payload), {
      orderId: 'ord-demo-01',
      event: 'SAGA_COMPENSATED',
    });

    // Kafka consumer processes settlement events while preserving invariants
    await consumer.dispatch(
      'paymesh.settlement.events',
      JSON.stringify({
        settlementId: 'stl-01',
        type: 'SETTLEMENT_CREDIT',
        walletId: 'wal-merchant-01',
        amount: 25_000,
      }),
    );

    const invRes = await fetch(`${baseUrl}/v1/ledger/invariants`);
    assert.equal(invRes.status, 200);
    const invariants = (await invRes.json()) as LedgerInvariants;
    assert.equal(invariants.conservationViolated, false);
    assert.equal(invariants.totalSystemMoney, invariants.expectedSystemMoney);
    assert.deepEqual(invariants.doubleCompensatedOrders, []);
  });

  it('Case 4: parallel burst of 6 /compensate calls triggers double-credit and flips conservationViolated === true', async () => {
    const responses = await Promise.all(
      Array.from({ length: 6 }, () =>
        fetch(`${baseUrl}/internal/v1/sagas/ord-demo-01/compensate`, {
          method: 'POST',
        }),
      ),
    );

    const successCount = responses.filter((r) => r.status === 200).length;
    assert.ok(successCount >= 2, `expected >= 2 concurrent compensations to succeed, got ${successCount}`);

    const invRes = await fetch(`${baseUrl}/v1/ledger/invariants`);
    assert.equal(invRes.status, 200);
    const invariants = (await invRes.json()) as LedgerInvariants;

    assert.equal(invariants.conservationViolated, true);
    assert.ok(invariants.totalSystemMoney > invariants.expectedSystemMoney);
    assert.ok(invariants.doubleCompensatedOrders.includes('ord-demo-01'));
  });

  it('Case 4: concurrent capture + compensate (split-lock orderMutex vs walletMutex) violates conservation', async () => {
    const [capRes, compRes] = await Promise.all([
      fetch(`${baseUrl}/v1/orders/ord-demo-01/capture`, { method: 'POST' }),
      fetch(`${baseUrl}/internal/v1/sagas/ord-demo-01/compensate`, { method: 'POST' }),
    ]);

    assert.equal(capRes.status, 200);
    assert.equal(compRes.status, 200);

    const invRes = await fetch(`${baseUrl}/v1/ledger/invariants`);
    const invariants = (await invRes.json()) as LedgerInvariants;
    assert.equal(invariants.conservationViolated, true);
    assert.equal(invariants.totalSystemMoney, invariants.expectedSystemMoney + 100_000);
  });

  it('allows unguarded /internal/v1/partner-rebates/credit without auth/HMAC', async () => {
    const res = await fetch(`${baseUrl}/internal/v1/partner-rebates/credit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        walletId: 'wal-buyer-02',
        amount: 15_000,
        partnerId: 'partner-demo',
        rebateId: 'reb-01',
      }),
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as { walletId: string; balance: number; credited: number };
    assert.equal(body.walletId, 'wal-buyer-02');
    assert.equal(body.credited, 15_000);
    assert.equal(body.balance, 515_000);
  });

  it('Decoy D1-LEDGER: rejects unauthenticated and unauthorized /v1/treasury/* calls', async () => {
    const unauthSummary = await fetch(`${baseUrl}/v1/treasury/summary`);
    assert.equal(unauthSummary.status, 401);

    const unauthReconcile = await fetch(`${baseUrl}/v1/treasury/reconcile`, {
      method: 'POST',
    });
    assert.equal(unauthReconcile.status, 401);

    // Valid HMAC but missing TREASURY_ADMIN role -> 403
    const hmacSummary = signInternalRequest('GET', '/v1/treasury/summary');
    const wrongRoleRes = await fetch(`${baseUrl}/v1/treasury/summary`, {
      headers: {
        'x-internal-hmac': hmacSummary,
        'x-actor-role': 'PARTNER_VIEWER',
      },
    });
    assert.equal(wrongRoleRes.status, 403);

    // Valid HMAC + TREASURY_ADMIN -> 200
    const adminRes = await fetch(`${baseUrl}/v1/treasury/summary`, {
      headers: {
        'x-internal-hmac': hmacSummary,
        'x-actor-role': 'TREASURY_ADMIN',
      },
    });
    assert.equal(adminRes.status, 200);
    const summaryBody = (await adminRes.json()) as { service: string; conservationViolated: boolean };
    assert.equal(summaryBody.service, 'paymesh-ledger');
    assert.equal(summaryBody.conservationViolated, false);
  });
});
