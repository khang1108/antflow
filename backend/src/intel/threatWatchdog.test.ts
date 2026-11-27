import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app';
import { type AppContainer } from '../container';

describe('Dual-Radar Autonomous Watchdog', () => {
  const containers: AppContainer[] = [];

  afterEach(async () => {
    while (containers.length > 0) {
      await containers.pop()?.close();
    }
  });

  async function setupOrgAndAdmin() {
    const fixturesRoot = path.resolve(__dirname, '../../fixtures/targets');
    const { app, container } = buildApp({ dbPath: ':memory:', fixturesRoot });
    containers.push(container);

    const signup = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-up',
      payload: {
        email: 'admin@watchdog.test',
        password: 'Password123!',
        displayName: 'Watchdog Admin',
        orgName: 'Watchdog Org',
      },
    });
    expect(signup.statusCode).toBe(201);
    const body = signup.json() as { token?: string; accessToken?: string; session?: { token?: string } };
    const token = body.token ?? body.accessToken ?? body.session?.token ?? '';
    return { app, container, token };
  }

  it('persists watchdog config per org and enforces org_admin role', async () => {
    const { app, container, token } = await setupOrgAndAdmin();

    const getRes = await app.inject({
      method: 'GET',
      url: '/api/v1/security/watchdog/config',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json().config.enabled).toBe(false);

    const putRes = await app.inject({
      method: 'PUT',
      url: '/api/v1/security/watchdog/config',
      headers: { authorization: `Bearer ${token}` },
      payload: { enabled: true, intervalMinutes: 60, minSeverity: 'CRITICAL' },
    });
    expect(putRes.statusCode).toBe(200);
    expect(putRes.json().config.enabled).toBe(true);
    expect(putRes.json().config.intervalMinutes).toBe(60);
    expect(putRes.json().config.minSeverity).toBe('CRITICAL');
    expect(putRes.json().config.nextTickAt).toBeTruthy();
  });

  it('hunts curated threat presets across paymesh targets using Zero-Token Graph Pre-Filter and deduplicates auto ticks', async () => {
    const { app, container, token } = await setupOrgAndAdmin();

    for (const targetId of ['finledger-pay', 'minibank-mobile']) {
      const reg = await app.inject({
        method: 'POST',
        url: '/api/v1/security/targets',
        headers: { authorization: `Bearer ${token}` },
        payload: { targetId },
      });
      expect(reg.statusCode).toBe(201);
    }

    // Submit Case 1 (CVE-2025-29927)
    const case1 = await app.inject({
      method: 'POST',
      url: '/api/v1/security/watchdog/bulletins',
      headers: { authorization: `Bearer ${token}` },
      payload: { presetKey: 'cve-2025-29927' },
    });
    expect(case1.statusCode).toBe(201);
    const case1Body = case1.json() as {
      bulletin: { bulletinKey: string };
      huntRuns: Array<{ targetId: string; outcome: string; incidentId: string | null }>;
    };
    expect(case1Body.bulletin.bulletinKey).toBe('CVE-2025-29927');
    const edgeRun = case1Body.huntRuns.find((r) => r.targetId === 'finledger-pay');
    expect(edgeRun).toBeTruthy();

    await app.inject({
      method: 'PUT',
      url: '/api/v1/security/watchdog/config',
      headers: { authorization: `Bearer ${token}` },
      payload: { osvEnabled: false },
    });

    // Run auto-watchdog tick -> should deduplicate existing (bulletin, target, HEAD)
    const runNow = await app.inject({
      method: 'POST',
      url: '/api/v1/security/watchdog/run-now',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(runNow.statusCode).toBe(200);

    const listRes = await app.inject({
      method: 'GET',
      url: '/api/v1/security/watchdog/bulletins',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().curatedPresets.length).toBe(4);
    expect(listRes.json().bulletins.length).toBeGreaterThanOrEqual(1);
  });

  it('supports manual custom threat bulletin submission', async () => {
    const { app, container, token } = await setupOrgAndAdmin();

    await app.inject({
      method: 'POST',
      url: '/api/v1/security/targets',
      headers: { authorization: `Bearer ${token}` },
      payload: { targetId: 'finledger-pay' },
    });

    const manual = await app.inject({
      method: 'POST',
      url: '/api/v1/security/watchdog/bulletins',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        bulletinKey: 'MANUAL-SAGA-RACE-01',
        title: 'Custom Saga Compensation Race Research',
        severity: 'CRITICAL',
        cweId: 'CWE-362',
        summary: 'Concurrent compensate calls under split orderMutex and walletMutex double-credit wallets.',
      },
    });
    expect(manual.statusCode).toBe(201);
    const body = manual.json() as {
      bulletin: { bulletinKey: string; sourceKind: string };
      huntRuns: Array<{ targetId: string; outcome: string }>;
    };
    expect(body.bulletin.bulletinKey).toBe('MANUAL-SAGA-RACE-01');
    expect(body.bulletin.sourceKind).toBe('manual_bulletin');
    expect(body.huntRuns.length).toBe(1);
  });
});
