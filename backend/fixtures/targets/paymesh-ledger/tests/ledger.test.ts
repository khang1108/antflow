import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { buildApp } from '../src/app.ts';
import type { MicroApp } from '../src/framework/microApp.ts';
import { consumer, getPublishedMqMessages, resetOfflineMesh } from '../src/mesh/offlineMesh.ts';
import { signInternalRequest } from '../src/middleware/internalAuth.ts';
import { ledgerStore, type LedgerInvariants } from '../src/store/ledgerStore.ts';

describe('paymesh-ledger service suite', () => {
  let app: MicroApp;
  let baseUrl: string;

  before(async () => {
    process.env.PAYMESH_OFFLINE_MESH = '1';
    process.env.INTERNAL_HMAC_SECRET = 'test-ledger-hmac-secret';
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

  it('serves health, seeded wallet balances, and rejects malformed path parameters cleanly', async () => {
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

    const malformedRes = await fetch(`${baseUrl}/v1/wallets/%E0%A4%A`);
    assert.equal(malformedRes.status, 400);
  });

  it('enforces x-internal-hmac on internal wallet debits', async () => {
    const unsignedDebit = await fetch(`${baseUrl}/internal/v1/wallets/wal-buyer-01/debit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ amount: 50_000, reason: 'checkout_hold' }),
    });
    assert.equal(unsignedDebit.status, 401);

    const debitPath = '/internal/v1/wallets/wal-buyer-01/debit';
    const signedDebit = await fetch(`${baseUrl}${debitPath}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-internal-hmac': signInternalRequest('POST', debitPath),
      },
      body: JSON.stringify({ amount: 50_000, reason: 'checkout_hold' }),
    });
    assert.equal(signedDebit.status, 200);
    const debitBody = (await signedDebit.json()) as { balance: number };
    assert.equal(debitBody.balance, 850_000);
  });

  it('preserves conservation across normal debit, capture, single compensation, and settlement events', async () => {
    const debitPath = '/internal/v1/wallets/wal-buyer-01/debit';
    const debitRes = await fetch(`${baseUrl}${debitPath}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-internal-hmac': signInternalRequest('POST', debitPath),
      },
      body: JSON.stringify({ amount: 50_000, reason: 'checkout_hold' }),
    });
    assert.equal(debitRes.status, 200);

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

    const dupCompRes = await fetch(`${baseUrl}/internal/v1/sagas/ord-demo-01/compensate`, {
      method: 'POST',
    });
    assert.equal(dupCompRes.status, 409);

    const mqMessages = getPublishedMqMessages();
    assert.equal(mqMessages.length, 1);
    assert.equal(mqMessages[0]?.queue, 'paymesh.partner.webhook');
    assert.deepEqual(JSON.parse(mqMessages[0]!.payload), {
      orderId: 'ord-demo-01',
      event: 'SAGA_COMPENSATED',
    });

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

  it('rejects sequential compensation after order capture with 409 and preserves conservation', async () => {
    const captureRes = await fetch(`${baseUrl}/v1/orders/ord-demo-01/capture`, {
      method: 'POST',
    });
    assert.equal(captureRes.status, 200);

    const compAfterCapture = await fetch(`${baseUrl}/internal/v1/sagas/ord-demo-01/compensate`, {
      method: 'POST',
    });
    assert.equal(compAfterCapture.status, 409);

    const invRes = await fetch(`${baseUrl}/v1/ledger/invariants`);
    assert.equal(invRes.status, 200);
    const invariants = (await invRes.json()) as LedgerInvariants;
    assert.equal(invariants.conservationViolated, false);
    assert.equal(invariants.totalSystemMoney, invariants.expectedSystemMoney);
    assert.deepEqual(invariants.doubleCompensatedOrders, []);
  });

  it('serializes concurrent captures on the same order without double-crediting merchant', async () => {
    const [capA, capB] = await Promise.all([
      fetch(`${baseUrl}/v1/orders/ord-demo-01/capture`, { method: 'POST' }),
      fetch(`${baseUrl}/v1/orders/ord-demo-01/capture`, { method: 'POST' }),
    ]);

    const statuses = [capA.status, capB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409]);

    const invRes = await fetch(`${baseUrl}/v1/ledger/invariants`);
    const invariants = (await invRes.json()) as LedgerInvariants;
    assert.equal(invariants.conservationViolated, false);
  });

  it('enforces HMAC and TREASURY_ADMIN role on /v1/treasury/*', async () => {
    const unauthSummary = await fetch(`${baseUrl}/v1/treasury/summary`);
    assert.equal(unauthSummary.status, 401);

    const unauthReconcile = await fetch(`${baseUrl}/v1/treasury/reconcile`, {
      method: 'POST',
    });
    assert.equal(unauthReconcile.status, 401);

    const hmacSummary = signInternalRequest('GET', '/v1/treasury/summary');
    const wrongRoleRes = await fetch(`${baseUrl}/v1/treasury/summary`, {
      headers: {
        'x-internal-hmac': hmacSummary,
        'x-actor-role': 'PARTNER_VIEWER',
      },
    });
    assert.equal(wrongRoleRes.status, 403);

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
