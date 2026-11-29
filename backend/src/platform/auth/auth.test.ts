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

  it('persists displayName and initials updates across GET /api/v1/auth/me and database reopen', async () => {
    const dbPath = createTempDbPath();
    const { app, deps } = buildApp({ dbPath });

    const signUp = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-up',
      payload: {
        orgName: 'Acme Security',
        displayName: 'Alice Nguyen',
        email: 'alice.profile@acme.dev',
        password: 'SuperSecurePassword123!',
      },
    });
    expect(signUp.statusCode).toBe(201);
    const token = signUp.json().token as string;
    const orgId = signUp.json().session.organization.id as string;
    const principalId = signUp.json().session.principal.id as string;

    const patchRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        displayName: '  Alice Pham  ',
      },
    });
    expect(patchRes.statusCode).toBe(200);
    const patchedSession = patchRes.json().session as {
      organization: { name: string; slug: string };
      principal: { displayName: string; initials: string };
    };
    expect(patchedSession.principal.displayName).toBe('Alice Pham');
    expect(patchedSession.principal.initials).toBe('AP');
    expect(patchedSession.organization.name).toBe('Acme Security');

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().session.principal.displayName).toBe('Alice Pham');
    expect(meRes.json().session.principal.initials).toBe('AP');

    const audits = await deps.audits.listByOrg(orgId);
    const profileAudit = audits.find(
      (a) => a.action === 'auth.profile.updated' && a.targetId === principalId,
    );
    expect(profileAudit).toBeDefined();
    expect(profileAudit?.targetType).toBe('human_principal');
    expect(profileAudit?.outcome).toBe('success');
    expect(profileAudit?.evidence).toEqual({ updatedFields: ['displayName'] });

    await app.close();

    // Verify persistence across database reopen
    const { app: app2 } = buildApp({ dbPath });
    const meAfterReopen = await app2.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(meAfterReopen.statusCode).toBe(200);
    expect(meAfterReopen.json().session.principal.displayName).toBe('Alice Pham');
    expect(meAfterReopen.json().session.principal.initials).toBe('AP');
    await app2.close();
  });

  it('allows org_admin to rename organization, updates slug, and logs auth.profile.updated audit event', async () => {
    const { app, deps } = buildApp();

    const signUp = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-up',
      payload: {
        orgName: 'Initial Org',
        displayName: 'Admin One',
        email: 'admin@initial.dev',
        password: 'SuperSecurePassword123!',
      },
    });
    expect(signUp.statusCode).toBe(201);
    const token = signUp.json().token as string;
    const orgId = signUp.json().session.organization.id as string;
    const principalId = signUp.json().session.principal.id as string;

    const patchRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        orgName: 'MoMo ShieldOps Studio',
      },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().session.organization.name).toBe('MoMo ShieldOps Studio');
    expect(patchRes.json().session.organization.slug).toBe('momo-shieldops-studio');

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().session.organization.name).toBe('MoMo ShieldOps Studio');
    expect(meRes.json().session.organization.slug).toBe('momo-shieldops-studio');

    const audits = await deps.audits.listByOrg(orgId);
    const profileAudit = audits.find(
      (a) => a.action === 'auth.profile.updated' && a.targetId === principalId,
    );
    expect(profileAudit).toBeDefined();
    expect(profileAudit?.targetType).toBe('human_principal');
    expect(profileAudit?.outcome).toBe('success');
    expect(profileAudit?.evidence).toEqual({ updatedFields: ['orgName'] });
    expect(JSON.stringify(profileAudit?.evidence)).not.toContain('password');

    await app.close();
  });

  it('denies non-admin orgName rename with 403 while allowing own displayName updates', async () => {
    const { app, container, deps } = buildApp();

    const adminSignUp = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-up',
      payload: {
        orgName: 'Protected Org',
        displayName: 'Org Owner',
        email: 'owner@protected.dev',
        password: 'SuperSecurePassword123!',
      },
    });
    expect(adminSignUp.statusCode).toBe(201);
    const orgId = adminSignUp.json().session.organization.id as string;

    const { saltHex, hashHex } = container.security.passwordHasher.hash(
      'MemberPassword123!',
    );
    const nowIso = new Date().toISOString();
    await deps.authRepo.createPrincipal({
      id: 'human_member_1',
      orgId,
      email: 'member@protected.dev',
      displayName: 'Regular Member',
      initials: 'RM',
      roles: ['approver'],
      authSource: 'local_session',
      passwordSalt: saltHex,
      passwordHash: hashHex,
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    const memberSignIn = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-in',
      payload: {
        email: 'member@protected.dev',
        password: 'MemberPassword123!',
      },
    });
    expect(memberSignIn.statusCode).toBe(200);
    const memberToken = memberSignIn.json().token as string;

    // Attempting to change orgName as non-admin must return 403 Forbidden
    const deniedRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${memberToken}` },
      payload: {
        displayName: 'Should Not Apply',
        orgName: 'Hijacked Org',
      },
    });
    expect(deniedRes.statusCode).toBe(403);
    expect(deniedRes.json().error.code).toBe('FORBIDDEN');

    // Verify neither orgName nor displayName was mutated after 403
    const meAfterDenied = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(meAfterDenied.statusCode).toBe(200);
    expect(meAfterDenied.json().session.organization.name).toBe('Protected Org');
    expect(meAfterDenied.json().session.principal.displayName).toBe('Regular Member');

    // Non-admin can still update their own displayName
    const allowedRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${memberToken}` },
      payload: {
        displayName: 'Linh Vo',
      },
    });
    expect(allowedRes.statusCode).toBe(200);
    expect(allowedRes.json().session.principal.displayName).toBe('Linh Vo');
    expect(allowedRes.json().session.principal.initials).toBe('LV');
    expect(allowedRes.json().session.organization.name).toBe('Protected Org');

    await app.close();
  });

  it('rejects empty, invalid, and unknown-field PATCH /api/v1/auth/me payloads with 400', async () => {
    const { app } = buildApp();

    const signUp = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-up',
      payload: {
        orgName: 'Validation Org',
        displayName: 'Validator User',
        email: 'val@org.dev',
        password: 'SuperSecurePassword123!',
      },
    });
    const token = signUp.json().token as string;

    // Empty object
    const emptyRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${token}` },
      payload: {},
    });
    expect(emptyRes.statusCode).toBe(400);
    expect(emptyRes.json().error.code).toBe('VALIDATION_ERROR');

    // Too-short displayName (after trimming)
    const shortNameRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${token}` },
      payload: { displayName: ' A ' },
    });
    expect(shortNameRes.statusCode).toBe(400);
    expect(shortNameRes.json().error.code).toBe('VALIDATION_ERROR');

    // Too-short orgName
    const shortOrgRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${token}` },
      payload: { orgName: 'X' },
    });
    expect(shortOrgRes.statusCode).toBe(400);
    expect(shortOrgRes.json().error.code).toBe('VALIDATION_ERROR');

    // Unknown property blocked by .strict()
    const extraFieldRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${token}` },
      payload: { displayName: 'Valid Name', roles: ['org_admin'] },
    });
    expect(extraFieldRes.statusCode).toBe(400);
    expect(extraFieldRes.json().error.code).toBe('VALIDATION_ERROR');

    // Unauthenticated request -> 401
    const unauthRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/auth/me',
      payload: { displayName: 'Anon User' },
    });
    expect(unauthRes.statusCode).toBe(401);

    await app.close();
  });
});
