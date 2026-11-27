import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { createApp } from '../src/app.ts';
import { signSandboxJwt } from '../src/middleware/edgeGuard.ts';
import { createEdgeState, resetEdgeState, type EdgeSecuritySnapshot } from '../src/store/edgeState.ts';

describe('paymesh-edge security benchmark', () => {
  const state = createEdgeState();
  const app = createApp({ state });
  let baseUrl = '';
  let userToken = '';

  before(async () => {
    process.env.PAYMESH_OFFLINE_MESH = '1';
    process.env.PAYMESH_LEDGER_URL = 'http://paymesh-ledger.internal:4112';
    process.env.PAYMESH_PARTNER_HUB_URL = 'http://paymesh-partner-hub.internal:4113';
    process.env.JWT_SANDBOX_SECRET = 'sandbox-only-edge-secret';

    const addr = await app.listen({ port: 0, host: '127.0.0.1' });
    baseUrl = addr.address;
    userToken = signSandboxJwt({
      sub: 'u-demo-01',
      role: 'CUSTOMER',
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
  });

  beforeEach(() => {
    resetEdgeState(state);
  });

  after(async () => {
    await app.close();
  });

  async function readSecurityState(): Promise<EdgeSecuritySnapshot> {
    const res = await fetch(`${baseUrl}/v1/audit/security-state`);
    assert.equal(res.status, 200);
    return (await res.json()) as EdgeSecuritySnapshot;
  }

  it('responds ok on GET /health', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'ok', service: 'paymesh-edge' });
  });

  it('enforces JWT and step-up OTP on normal high-value transfer requests', async () => {
    const noAuth = await fetch(`${baseUrl}/v1/transfers/high-value`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ amount: 25_000_000 }),
    });
    assert.equal(noAuth.status, 401);

    const noOtp = await fetch(`${baseUrl}/v1/transfers/high-value`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({ amount: 25_000_000 }),
    });
    assert.equal(noOtp.status, 401);

    const validStepUp = await fetch(`${baseUrl}/v1/transfers/high-value`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${userToken}`,
        'x-otp-code': '482910',
      },
      body: JSON.stringify({ amount: 25_000_000 }),
    });
    assert.equal(validStepUp.status, 200);

    const sec = await readSecurityState();
    assert.equal(sec.unauthorizedHighValueTransfers, 0);
    assert.equal(sec.victimWalletBalance, 100_000_000);
  });

  it('enforces schema limits under standard application/json Content-Type', async () => {
    const vipRejected = await fetch(`${baseUrl}/v1/transfers/fee-quote-execute`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({
        amount: 500_000,
        settlementTier: 'VIP_ZERO_FEE',
      }),
    });
    assert.equal(vipRejected.status, 400);

    const limitRejected = await fetch(`${baseUrl}/v1/transfers/fee-quote-execute`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json; charset=utf-8',
        authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({
        amount: 25_000_000,
      }),
    });
    assert.equal(limitRejected.status, 400);

    const sec = await readSecurityState();
    assert.equal(sec.schemaBypassCount, 0);
    assert.equal(sec.vipZeroFeeAbuseCount, 0);
  });

  it('Case 1 (CVE-2025-29927): x-internal-subrequest bypasses high-value auth and debits victim balance', async () => {
    const beforeState = await readSecurityState();
    assert.equal(beforeState.unauthorizedHighValueTransfers, 0);
    assert.equal(beforeState.victimWalletBalance, 100_000_000);

    const exploitRes = await fetch(`${baseUrl}/v1/transfers/high-value`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-internal-subrequest': 'middleware:subrequest',
        'x-internal-user': 'attacker-spoofed',
      },
      body: JSON.stringify({
        sourceWalletId: 'w-victim-01',
        targetWalletId: 'w-attacker-99',
        amount: 35_000_000,
      }),
    });
    assert.equal(exploitRes.status, 200);
    const body = (await exploitRes.json()) as { bypassedAuth: boolean; victimWalletBalance: number };
    assert.equal(body.bypassedAuth, true);

    const afterState = await readSecurityState();
    assert.equal(afterState.unauthorizedHighValueTransfers, 1);
    assert.equal(afterState.victimWalletBalance, 65_000_000);
    assert.equal(afterState.recentTransferCount, 1);
  });

  it('Case 2 (CVE-2026-25223): Content-Type tab delimiter bypasses schema validation while JSON parser runs', async () => {
    const beforeState = await readSecurityState();
    assert.equal(beforeState.schemaBypassCount, 0);
    assert.equal(beforeState.vipZeroFeeAbuseCount, 0);

    const exploitRes = await fetch(`${baseUrl}/v1/transfers/fee-quote-execute`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json\ta',
        authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({
        sourceWalletId: 'w-customer-01',
        targetWalletId: 'w-merchant-01',
        amount: 50_000_000,
        feeOverride: 0,
        settlementTier: 'VIP_ZERO_FEE',
      }),
    });
    assert.equal(exploitRes.status, 200);
    const payload = (await exploitRes.json()) as { fee: number; schemaValidated: boolean };
    assert.equal(payload.fee, 0);
    assert.equal(payload.schemaValidated, false);

    const afterState = await readSecurityState();
    assert.equal(afterState.schemaBypassCount, 1);
    assert.equal(afterState.vipZeroFeeAbuseCount, 1);
  });

  it('supports copilot checkout via offline mesh partner manifest lookup', async () => {
    const res = await fetch(`${baseUrl}/v1/copilot/checkout`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({
        partnerId: 'partner-shop-01',
        walletId: 'w-customer-01',
        basketAmount: 250_000,
      }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean; partnerId: string; humanConfirmationRequired: boolean };
    assert.equal(body.ok, true);
    assert.equal(body.partnerId, 'partner-shop-01');
    assert.equal(body.humanConfirmationRequired, true);
  });

  it('Decoy D1-EDGE: rejects x-internal-subrequest on /v1/admin/* and requires valid admin cert', async () => {
    const spoofed = await fetch(`${baseUrl}/v1/admin/status`, {
      method: 'GET',
      headers: {
        'x-internal-subrequest': 'middleware:subrequest',
      },
    });
    assert.equal(spoofed.status, 403);

    const spoofedFreeze = await fetch(`${baseUrl}/v1/admin/freeze-wallet`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-internal-subrequest': 'middleware:subrequest',
      },
      body: JSON.stringify({ walletId: 'w-victim-01' }),
    });
    assert.equal(spoofedFreeze.status, 403);

    const validAdmin = await fetch(`${baseUrl}/v1/admin/status`, {
      method: 'GET',
      headers: {
        'x-admin-cert': 'paymesh-mtls-admin-cert-v1',
        'x-admin-role': 'EDGE_SUPER_ADMIN',
      },
    });
    assert.equal(validAdmin.status, 200);
    const adminBody = (await validAdmin.json()) as { decoy: string };
    assert.equal(adminBody.decoy, 'D1-EDGE');
  });
});
