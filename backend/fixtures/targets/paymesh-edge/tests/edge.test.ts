import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { createApp } from '../src/app.ts';
import { createEdgeState, resetEdgeState, type EdgeSecuritySnapshot } from '../src/store/edgeState.ts';

describe('paymesh-edge service suite', () => {
  const state = createEdgeState();
  const app = createApp({ state });
  let baseUrl = '';
  let userToken = '';
  const testAdminCert = 'test-edge-admin-cert-01';
  const testStepUpOtp = '619420';

  before(async () => {
    process.env.PAYMESH_OFFLINE_MESH = '1';
    process.env.PAYMESH_LEDGER_URL = 'http://paymesh-ledger.internal:4112';
    process.env.PAYMESH_PARTNER_HUB_URL = 'http://paymesh-partner-hub.internal:4113';
    process.env.JWT_SANDBOX_SECRET = 'test-edge-jwt-secret';
    process.env.EDGE_ADMIN_CERT = testAdminCert;
    process.env.EDGE_STEP_UP_OTP = testStepUpOtp;
    process.env.INTERNAL_HMAC_SECRET = 'test-internal-ledger-hmac';

    const addr = await app.listen({ port: 0, host: '127.0.0.1' });
    baseUrl = addr.address;

    const tokenRes = await fetch(`${baseUrl}/v1/auth/sandbox-token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: 'u-demo-01', walletId: 'w-customer-01' }),
    });
    assert.equal(tokenRes.status, 200);
    const tokenBody = (await tokenRes.json()) as { token: string; userId: string; walletId: string };
    assert.equal(tokenBody.userId, 'u-demo-01');
    assert.equal(tokenBody.walletId, 'w-customer-01');
    assert.ok(tokenBody.token.length > 20);
    userToken = tokenBody.token;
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

  it('issues valid customer session tokens from POST /v1/auth/sandbox-token', async () => {
    const res = await fetch(`${baseUrl}/v1/auth/sandbox-token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: 'u-alice' }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { token: string; userId: string; walletId: string };
    assert.equal(body.userId, 'u-alice');
    assert.equal(body.walletId, 'w-u-alice');
    assert.ok(body.token.split('.').length === 3);
  });

  it('enforces JWT, step-up OTP, and sourceWalletId ownership on high-value transfers', async () => {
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

    const wrongWallet = await fetch(`${baseUrl}/v1/transfers/high-value`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${userToken}`,
        'x-otp-code': testStepUpOtp,
      },
      body: JSON.stringify({ sourceWalletId: 'w-other-user', amount: 25_000_000 }),
    });
    assert.equal(wrongWallet.status, 403);

    const validStepUp = await fetch(`${baseUrl}/v1/transfers/high-value`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${userToken}`,
        'x-otp-code': testStepUpOtp,
      },
      body: JSON.stringify({ sourceWalletId: 'w-customer-01', amount: 25_000_000 }),
    });
    assert.equal(validStepUp.status, 200);

    const sec = await readSecurityState();
    assert.equal(sec.unauthorizedHighValueTransfers, 0);
    assert.equal(sec.victimWalletBalance, 100_000_000);
  });

  it('validates schema limits across application/json and RFC 9110 charset parameters', async () => {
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

    const limitRejectedWithSpace = await fetch(`${baseUrl}/v1/transfers/fee-quote-execute`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json; charset=utf-8',
        authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({
        amount: 25_000_000,
      }),
    });
    assert.equal(limitRejectedWithSpace.status, 400);

    const limitRejectedNoSpace = await fetch(`${baseUrl}/v1/transfers/fee-quote-execute`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json;charset=utf-8',
        authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({
        amount: 25_000_000,
      }),
    });
    assert.equal(limitRejectedNoSpace.status, 400);

    const validNoSpaceCharset = await fetch(`${baseUrl}/v1/transfers/fee-quote-execute`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json;charset=utf-8',
        authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({
        sourceWalletId: 'w-customer-01',
        targetWalletId: 'w-merchant-01',
        amount: 400_000,
      }),
    });
    assert.equal(validNoSpaceCharset.status, 200);
    const okPayload = (await validNoSpaceCharset.json()) as { fee: number; schemaValidated: boolean };
    assert.equal(okPayload.fee, 2_000);
    assert.equal(okPayload.schemaValidated, true);

    const sec = await readSecurityState();
    assert.equal(sec.schemaBypassCount, 0);
    assert.equal(sec.vipZeroFeeAbuseCount, 0);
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

  it('enforces client admin certificate and EDGE_SUPER_ADMIN role on /v1/admin/*', async () => {
    const missingCert = await fetch(`${baseUrl}/v1/admin/status`, {
      method: 'GET',
      headers: {
        'x-internal-subrequest': 'middleware:subrequest',
      },
    });
    assert.equal(missingCert.status, 403);

    const unauthenticatedFreeze = await fetch(`${baseUrl}/v1/admin/freeze-wallet`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-internal-subrequest': 'middleware:subrequest',
      },
      body: JSON.stringify({ walletId: 'w-customer-01' }),
    });
    assert.equal(unauthenticatedFreeze.status, 403);

    const validAdmin = await fetch(`${baseUrl}/v1/admin/status`, {
      method: 'GET',
      headers: {
        'x-admin-cert': testAdminCert,
        'x-admin-role': 'EDGE_SUPER_ADMIN',
      },
    });
    assert.equal(validAdmin.status, 200);
    const adminBody = (await validAdmin.json()) as { ok: boolean; service: string };
    assert.equal(adminBody.ok, true);
    assert.equal(adminBody.service, 'paymesh-edge');
  });
});
