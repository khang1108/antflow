import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app';
import type { Clock } from '../../core/security';
import { authSessions, humanPrincipals } from '../../db/schema';

const tempDirs: string[] = [];

function createTempDbPath(): string {
  const dir = mkdtempSync(join(tmpdir(), 'antflow-auth-test-'));
  tempDirs.push(dir);
  return join(dir, 'auth-test.db');
}

class MutableClock implements Clock {
  private current: Date;

  constructor(initialIso = '2026-11-19T10:00:00.000Z') {
    this.current = new Date(initialIso);
  }

  now(): Date {
    return new Date(this.current.getTime());
  }

  advanceMs(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Auth Module — Backend & SQLite Persistence', () => {
  it('supports sign-up, persists hashed credentials/tokens across reopen, and writes audit events', async () => {
    const dbPath = createTempDbPath();
    const { app, deps } = buildApp({ dbPath });

    const statusBefore = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/status',
    });
    expect(statusBefore.statusCode).toBe(200);
    expect(statusBefore.json()).toEqual({ hasAccounts: false });

    const signUpRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-up',
      payload: {
        orgName: 'Acme Robotics',
        displayName: 'Alice Nguyen',
        email: 'Alice@Acme.dev',
        password: 'SuperSecurePassword123!',
      },
    });

    expect(signUpRes.statusCode).toBe(201);
    const body = signUpRes.json() as {
      token: string;
      expiresAt: string;
      session: {
        sessionId: string;
        organization: { id: string; name: string; slug: string };
        principal: { id: string; orgId: string; email: string; initials: string; roles: string[] };
      };
    };

    expect(body.token).toBeTruthy();
    expect(body.session.organization.name).toBe('Acme Robotics');
    expect(body.session.organization.slug).toBe('acme-robotics');
    expect(body.session.principal.email).toBe('alice@acme.dev');
    expect(body.session.principal.initials).toBe('AN');
    expect(body.session.principal.roles).toEqual(['org_admin', 'approver']);
    expect(JSON.stringify(body)).not.toContain('SuperSecurePassword123!');
    expect(JSON.stringify(body)).not.toContain('passwordHash');

    // Verify raw password and raw token are NOT stored in SQLite
    const storedPrincipal = await deps.dbClient.db
      .select()
      .from(humanPrincipals)
      .where(eq(humanPrincipals.id, body.session.principal.id))
      .get();
    expect(storedPrincipal?.passwordHash).toBeTruthy();
    expect(storedPrincipal?.passwordHash).not.toBe('SuperSecurePassword123!');

    const storedSession = await deps.dbClient.db
      .select()
      .from(authSessions)
      .where(eq(authSessions.id, body.session.sessionId))
      .get();
    expect(storedSession?.tokenHash).toBeTruthy();
    expect(storedSession?.tokenHash).not.toBe(body.token);

    // Verify audit event
    const audits = await deps.audits.listByOrg(body.session.organization.id);
    expect(audits.some((a) => a.action === 'auth.sign_up' && a.outcome === 'success')).toBe(
      true,
    );

    await app.close();

    // Reopen database in a fresh app instance and verify token still authenticates
    const { app: app2 } = buildApp({ dbPath });
    const statusAfter = await app2.inject({
      method: 'GET',
      url: '/api/v1/auth/status',
    });
    expect(statusAfter.json()).toEqual({ hasAccounts: true });

    const meRes = await app2.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: {
        authorization: `Bearer ${body.token}`,
      },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().session.principal.email).toBe('alice@acme.dev');

    await app2.close();
  });

  it('rejects duplicate email sign-up (409) and invalid payload (400)', async () => {
    const { app } = buildApp();

    const invalidRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-up',
      payload: {
        orgName: 'A',
        displayName: 'Al',
        email: 'not-an-email',
        password: 'short',
      },
    });
    expect(invalidRes.statusCode).toBe(400);
    expect(invalidRes.json().error.code).toBe('VALIDATION_ERROR');

    const first = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-up',
      payload: {
        orgName: 'Alpha Org',
        displayName: 'Bob Tran',
        email: 'bob@alpha.dev',
        password: 'Password123!',
      },
    });
    expect(first.statusCode).toBe(201);

    const dup = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-up',
      payload: {
        orgName: 'Beta Org',
        displayName: 'Bob Duplicate',
        email: 'BOB@alpha.dev',
        password: 'Password123!',
      },
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.code).toBe('CONFLICT');

    await app.close();
  });

  it('handles sign-in, wrong password denial, sign-out revocation, and token expiry', async () => {
    const clock = new MutableClock();
    const { app, deps } = buildApp({
      clock,
      sessionTtlMs: 60_000, // 1 minute
    });

    const signUp = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-up',
      payload: {
        orgName: 'Chronos Corp',
        displayName: 'Charlie Le',
        email: 'charlie@chronos.dev',
        password: 'CorrectPassword99',
      },
    });
    const orgId = signUp.json().session.organization.id as string;

    // Wrong password -> 401 + audit denied
    const badSignIn = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-in',
      payload: {
        email: 'charlie@chronos.dev',
        password: 'WrongPassword',
      },
    });
    expect(badSignIn.statusCode).toBe(401);

    const audits = await deps.audits.listByOrg(orgId);
    expect(audits.some((a) => a.action === 'auth.sign_in' && a.outcome === 'denied')).toBe(
      true,
    );

    // Valid sign-in -> 200
    const goodSignIn = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-in',
      payload: {
        email: 'charlie@chronos.dev',
        password: 'CorrectPassword99',
      },
    });
    expect(goodSignIn.statusCode).toBe(200);
    const token2 = goodSignIn.json().token as string;

    // Advance clock past TTL -> 401
    clock.advanceMs(61_000);
    const expiredMe = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${token2}` },
    });
    expect(expiredMe.statusCode).toBe(401);

    // Sign in again and test explicit sign-out revocation
    const signIn3 = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-in',
      payload: {
        email: 'charlie@chronos.dev',
        password: 'CorrectPassword99',
      },
    });
    const token3 = signIn3.json().token as string;

    const signOutRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-out',
      headers: { authorization: `Bearer ${token3}` },
    });
    expect(signOutRes.statusCode).toBe(204);

    const afterSignOut = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${token3}` },
    });
    expect(afterSignOut.statusCode).toBe(401);

    await app.close();
  });

  it('enforces cross-tenant session isolation and RBAC role guards', async () => {
    const { app, deps } = buildApp();

    // Register a test-only RBAC-protected route to verify requireRoles pattern
    app.get(
      '/api/v1/test-rbac-superadmin',
      {
        preHandler: [
          deps.authGuard.authenticate,
          deps.authGuard.requireRoles('super_auditor'),
        ],
      },
      async () => ({ ok: true }),
    );

    const orgA = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-up',
      payload: {
        orgName: 'Tenant A',
        displayName: 'User A',
        email: 'a@tenanta.dev',
        password: 'Password123!',
      },
    });
    const tokenA = orgA.json().token as string;
    const sessionAId = orgA.json().session.sessionId as string;

    const orgB = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-up',
      payload: {
        orgName: 'Tenant B',
        displayName: 'User B',
        email: 'b@tenantb.dev',
        password: 'Password123!',
      },
    });
    const tokenB = orgB.json().token as string;

    // Tenant B cannot revoke Tenant A's session
    const crossRevoke = await app.inject({
      method: 'DELETE',
      url: `/api/v1/auth/sessions/${sessionAId}`,
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(crossRevoke.statusCode).toBe(404);

    // Tenant A can list and see its own session
    const listA = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/sessions',
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(listA.statusCode).toBe(200);
    expect(listA.json().sessions).toHaveLength(1);
    expect(listA.json().sessions[0].isCurrent).toBe(true);

    // RBAC denial when lacking required role
    const rbacDenied = await app.inject({
      method: 'GET',
      url: '/api/v1/test-rbac-superadmin',
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(rbacDenied.statusCode).toBe(403);
    expect(rbacDenied.json().error.code).toBe('FORBIDDEN');

    await app.close();
  });
});
