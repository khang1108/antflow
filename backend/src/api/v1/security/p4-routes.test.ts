import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../../app';
import { createAuditScheduler } from '../../../workflow/signals/audit/auditScheduler.job';
import type { RequestContext } from '../../../core/context';
import { targetManifestSchema } from '../../../contracts/types';

const tempDirs: string[] = [];
afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

function createFixtureDir(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'antflow-p4-routes-'));
  tempDirs.push(root);
  mkdirSync(path.join(root, 'svc-a', 'src'), { recursive: true });
  writeFileSync(
    path.join(root, 'svc-a', 'antflow.target.json'),
    JSON.stringify({
      targetId: 'svc-a',
      displayName: 'Service A',
      repoRef: 'backend/fixtures/targets/svc-a',
      runtime: { language: 'node_ts', startCommand: 'node index.js', testCommand: 'npm test' },
      dependencyManifests: [{ ecosystem: 'npm', lockfilePath: 'package-lock.json' }],
    }),
  );
  writeFileSync(
    path.join(root, 'svc-a', 'package-lock.json'),
    JSON.stringify({ lockfileVersion: 3, packages: { 'node_modules/lodash': { version: '4.17.21' } } }),
  );
  return root;
}

async function signUpAdmin(app: ReturnType<typeof buildApp>['app'], email: string, orgName: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/sign-up',
    payload: { email, password: 'Password123!', displayName: 'Admin', orgName },
  });
  expect(res.statusCode).toBe(201);
  return res.json() as { token: string; session: { principal: { id: string; orgId: string } } };
}

describe('P4 completion routes — audit-schedule, runtime-status, monitoring/anomalies, watchdog/poll', () => {
  it('persists per-target auditSchedule (org_admin only, orgId isolated, audited, read by scheduler)', async () => {
    const fixturesRoot = createFixtureDir();
    const { app, container } = buildApp({ fixturesRoot });
    try {
      const admin1 = await signUpAdmin(app, 'a1@org1.test', 'Org One');
      const admin2 = await signUpAdmin(app, 'a2@org2.test', 'Org Two');

      await container.repositories.securityTargets.create(
        {
          orgId: admin1.session.principal.orgId,
          actorId: admin1.session.principal.id,
          correlationId: 'seed-svc-a',
        },
        {
          manifest: targetManifestSchema.parse({
            targetId: 'svc-a',
            displayName: 'Service A',
            repoRef: 'https://github.com/acme/svc-a.git',
            runtime: { language: 'node_ts', startCommand: 'node index.js', testCommand: 'npm test' },
            dependencyManifests: [{ ecosystem: 'npm', lockfilePath: 'package-lock.json' }],
          }),
          ownerPrincipalId: admin1.session.principal.id,
          nowIso: new Date().toISOString(),
        },
      );

      const getInitial = await app.inject({
        method: 'GET',
        url: '/api/v1/security/targets/svc-a/audit-schedule',
        headers: { authorization: `Bearer ${admin1.token}` },
      });
      expect(getInitial.statusCode).toBe(200);
      expect(getInitial.json()).toMatchObject({
        targetId: 'svc-a',
        auditSchedule: 'off',
        scheduledHour: 2,
        lastScheduledRun: null,
      });

      // Cross-org access is rejected with 404.
      const crossOrg = await app.inject({
        method: 'GET',
        url: '/api/v1/security/targets/svc-a/audit-schedule',
        headers: { authorization: `Bearer ${admin2.token}` },
      });
      expect(crossOrg.statusCode).toBe(404);

      // Non-admin member cannot mutate schedule.
      const member = await container.repositories.organizations.ensurePrincipal({
        id: 'mem_1',
        orgId: admin1.session.principal.orgId,
        email: 'mem@org1.test',
        displayName: 'Member',
        roles: ['member'],
        authSource: 'local',
      });
      const memberToken = container.security.tokenGenerator.generateToken();
      const nowIso = new Date().toISOString();
      await container.repositories.auth.createSession({
        id: container.security.tokenGenerator.generateId('sess'),
        principalId: member.id,
        orgId: admin1.session.principal.orgId,
        tokenHash: container.security.tokenGenerator.hashToken(memberToken),
        authSource: 'local_session',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        revokedAt: null,
        lastSeenAt: nowIso,
        createdAt: nowIso,
        userAgent: null,
        ipAddress: null,
      });
      const forbidden = await app.inject({
        method: 'POST',
        url: '/api/v1/security/targets/svc-a/audit-schedule',
        headers: { authorization: `Bearer ${memberToken}` },
        payload: { auditSchedule: 'nightly_diff' },
      });
      expect(forbidden.statusCode).toBe(403);

      // Org admin sets nightly_diff -> persisted, audited, and visible to auditScheduler.
      const updated = await app.inject({
        method: 'POST',
        url: '/api/v1/security/targets/svc-a/audit-schedule',
        headers: { authorization: `Bearer ${admin1.token}` },
        payload: { auditSchedule: 'nightly_diff' },
      });
      expect(updated.statusCode).toBe(200);
      expect(updated.json()).toEqual({ targetId: 'svc-a', auditSchedule: 'nightly_diff' });

      const getAfter = await app.inject({
        method: 'GET',
        url: '/api/v1/security/targets/svc-a/audit-schedule',
        headers: { authorization: `Bearer ${admin1.token}` },
      });
      expect(getAfter.json()).toMatchObject({ auditSchedule: 'nightly_diff' });

      const auditEvents = await container.repositories.audits.listByOrg(admin1.session.principal.orgId, 20);
      expect(auditEvents.some((e) => e.action === 'security:target:audit_schedule' && e.targetId === 'svc-a')).toBe(true);

      const startSpy = vi.fn(
        async (_ctx: RequestContext, _input: { targetId: string; auditScope: 'full_service' | 'diff_scoped'; baseRef?: string }) => ({
          auditRunId: 'run_1',
          status: 'running' as const,
        }),
      );
      const scheduler = createAuditScheduler({
        targets: container.repositories.securityTargets,
        runs: { list: async () => [] },
        audits: { start: startSpy },
        clock: { now: () => new Date(2026, 10, 30, 2, 10) },
      });
      await scheduler.tick();
      expect(startSpy).toHaveBeenCalledTimes(1);
      expect(startSpy.mock.calls[0]?.[1]).toEqual({ targetId: 'svc-a', auditScope: 'full_service' });
    } finally {
      await app.close();
    }
  });

  it('exposes secret-blind runtime-status, org-scoped monitoring/anomalies, and admin watchdog/poll', async () => {
    const fixturesRoot = createFixtureDir();
    const secretWebhook = 'https://hooks.slack.com/services/T00000000/B00000000/supersecrettoken123';
    const { app, container } = buildApp({
      fixturesRoot,
      anomalyEnabled: true,
      watchdog: { enabled: false, intervalMs: 900_000 },
      slackWebhookUrl: secretWebhook,
      osvClient: {
        queryBatch: async () => [],
        getVuln: async () => ({}),
      },
    });
    try {
      const admin1 = await signUpAdmin(app, 'r1@org1.test', 'Org One');
      const admin2 = await signUpAdmin(app, 'r2@org2.test', 'Org Two');

      await container.repositories.securityTargets.create(
        {
          orgId: admin1.session.principal.orgId,
          actorId: admin1.session.principal.id,
          correlationId: 'seed-svc-a-runtime',
        },
        {
          manifest: targetManifestSchema.parse({
            targetId: 'svc-a',
            displayName: 'Service A',
            repoRef: 'https://github.com/acme/svc-a.git',
            runtime: { language: 'node_ts', startCommand: 'node index.js', testCommand: 'npm test' },
            dependencyManifests: [{ ecosystem: 'npm', lockfilePath: 'package-lock.json' }],
          }),
          ownerPrincipalId: admin1.session.principal.id,
          nowIso: new Date().toISOString(),
        },
      );

      const statusRes = await app.inject({
        method: 'GET',
        url: '/api/v1/security/runtime-status',
        headers: { authorization: `Bearer ${admin1.token}` },
      });
      expect(statusRes.statusCode).toBe(200);
      const statusText = statusRes.body;
      expect(statusText).not.toContain(secretWebhook);
      expect(statusText).not.toContain('supersecrettoken123');
      expect(statusRes.json()).toMatchObject({
        watchdog: { enabled: false, intervalMs: 900_000, inFlight: false },
        anomaly: { enabled: true, windowSeconds: 120 },
        auditScheduler: { enabled: true, scheduledHour: 2 },
        gateway: { port: 4330, listening: false, servingTargetsCount: 0 },
        notifications: { inApp: true, slackConfigured: true },
        demoEnabled: false,
      });

      container.setGatewayListening(true);
      container.gateway.setUpstreams(admin1.session.principal.orgId, 'svc-a', {
        stable: new URL('http://127.0.0.1:4101'),
      });
      const listeningRes = await app.inject({
        method: 'GET',
        url: '/api/v1/security/runtime-status',
        headers: { authorization: `Bearer ${admin1.token}` },
      });
      expect(listeningRes.statusCode).toBe(200);
      expect(listeningRes.json().gateway).toEqual({
        port: 4330,
        listening: true,
        servingTargetsCount: 1,
      });
      // Cross-org isolation: org1's mounted route must not leak into org2's servingTargetsCount.
      const org2StatusRes = await app.inject({
        method: 'GET',
        url: '/api/v1/security/runtime-status',
        headers: { authorization: `Bearer ${admin2.token}` },
      });
      expect(org2StatusRes.statusCode).toBe(200);
      expect(org2StatusRes.json().gateway).toEqual({
        port: 4330,
        listening: true,
        servingTargetsCount: 0,
      });
      container.gateway.removeTarget(admin1.session.principal.orgId, 'svc-a');
      container.setGatewayListening(false);
      const stoppedRes = await app.inject({
        method: 'GET',
        url: '/api/v1/security/runtime-status',
        headers: { authorization: `Bearer ${admin1.token}` },
      });
      expect(stoppedRes.statusCode).toBe(200);
      expect(stoppedRes.json().gateway).toEqual({
        port: 4330,
        listening: false,
        servingTargetsCount: 0,
      });

      await container.repositories.anomalyClusters.observe(
        admin1.session.principal.orgId,
        {
          key: 'svc-a:error_spike:/transfers',
          targetId: 'svc-a',
          kind: 'error_spike',
          method: 'POST',
          path: '/transfers',
          eventCount: 15,
          firstSeenAt: '2026-11-25T10:00:00.000Z',
          lastSeenAt: '2026-11-25T10:01:00.000Z',
          sampleEventIds: ['ev_1'],
          evidence: { statusCounts: { '500': 15 }, windowErrorRatePct: 75, baselineErrorRatePct: 1 },
        },
        '2026-11-25T10:01:00.000Z',
      );

      const anom1 = await app.inject({
        method: 'GET',
        url: '/api/v1/security/monitoring/anomalies',
        headers: { authorization: `Bearer ${admin1.token}` },
      });
      expect(anom1.statusCode).toBe(200);
      expect(anom1.json().clusters).toHaveLength(1);
      expect(anom1.json().clusters[0]).toMatchObject({
        clusterKey: 'svc-a:error_spike:/transfers',
        kind: 'error_spike',
        eventCount: 15,
        evidence: { statusCounts: { '500': 15 }, windowErrorRatePct: 75, baselineErrorRatePct: 1 },
      });

      const anom2 = await app.inject({
        method: 'GET',
        url: '/api/v1/security/monitoring/anomalies',
        headers: { authorization: `Bearer ${admin2.token}` },
      });
      expect(anom2.statusCode).toBe(200);
      expect(anom2.json().clusters).toEqual([]);

      const pollRes = await app.inject({
        method: 'POST',
        url: '/api/v1/security/watchdog/poll',
        headers: { authorization: `Bearer ${admin1.token}` },
      });
      expect(pollRes.statusCode).toBe(200);
      expect(pollRes.json().tick).toMatchObject({ packagesQueried: 1, incidentsOpened: 0 });

      // Manual Flow C cluster re-triage: org-isolated, org_admin only, audited.
      const clusterId = anom1.json().clusters[0].id as string;
      const crossRetriage = await app.inject({
        method: 'POST',
        url: `/api/v1/security/monitoring/anomalies/${clusterId}/retriage`,
        headers: { authorization: `Bearer ${admin2.token}` },
      });
      expect(crossRetriage.statusCode).toBe(404);

      const okRetriage = await app.inject({
        method: 'POST',
        url: `/api/v1/security/monitoring/anomalies/${clusterId}/retriage`,
        headers: { authorization: `Bearer ${admin1.token}` },
      });
      expect(okRetriage.statusCode).toBe(200);
      expect(okRetriage.json()).toMatchObject({
        outcome: 'triage_unavailable',
        incidentId: null,
        cluster: { id: clusterId, status: 'triage_unavailable' },
      });
      const retriageAudits = await container.repositories.audits.listByOrg(admin1.session.principal.orgId, 20);
      expect(
        retriageAudits.some(
          (e) => e.action === 'security:anomaly:retriage' && e.targetId === clusterId,
        ),
      ).toBe(true);
    } finally {
      await app.close();
    }
  });

  it('exposes demoEnabled: true on runtime-status only when demo mode is enabled', async () => {
    const fixturesRoot = createFixtureDir();
    const { app } = buildApp({ fixturesRoot, demoEnabled: true });
    try {
      const admin = await signUpAdmin(app, 'demo-flag@org1.test', 'Demo Flag Org');
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/security/runtime-status',
        headers: { authorization: `Bearer ${admin.token}` },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().demoEnabled).toBe(true);
    } finally {
      await app.close();
    }
  });

  it('supports 1-click advisories/lookup, enriched GET /advisories, watchdog/history, watchdog/coverage, and target-scoped poll', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'antflow-ctx-routes-'));
    tempDirs.push(root);
    mkdirSync(path.join(root, 'svc-a', 'src'), { recursive: true });
    writeFileSync(
      path.join(root, 'svc-a', 'antflow.target.json'),
      JSON.stringify({
        targetId: 'svc-a',
        displayName: 'Service A',
        repoRef: 'https://github.com/acme/svc-a.git',
        runtime: { language: 'node_ts', startCommand: 'node index.js', testCommand: 'npm test' },
        dependencyManifests: [{ ecosystem: 'npm', lockfilePath: 'package-lock.json' }],
      }),
    );
    writeFileSync(
      path.join(root, 'svc-a', 'package-lock.json'),
      JSON.stringify({
        lockfileVersion: 3,
        packages: {
          '': {
            name: 'svc-a',
            dependencies: { lodash: '^4.17.11' },
            devDependencies: { jest: '^29.0.0' },
          },
          'node_modules/lodash': { version: '4.17.11' },
          'node_modules/jest': { version: '29.0.0', dev: true },
        },
      }),
    );
    writeFileSync(
      path.join(root, 'svc-a', 'src', 'index.ts'),
      [
        "import _ from 'lodash';",
        'export function register(app: { post: Function }) {',
        '  app.post("/apply", (req: { body: unknown }) => _.merge({}, req.body));',
        '}',
        '',
      ].join('\n'),
    );

    const lookedUpIds: string[] = [];
    const { app, container } = buildApp({
      fixturesRoot: root,
      osvClient: {
        queryBatch: async () => [],
        getVuln: async (id: string) => {
          lookedUpIds.push(id);
          return {
            id,
            summary: 'Prototype pollution in lodash merge',
            published: '2026-11-20T00:00:00Z',
            severity: [],
            affected: [
              {
                package: { ecosystem: 'npm', name: 'lodash' },
                ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '4.17.21' }] }],
              },
            ],
          };
        },
      },
    });
    try {
      const admin1 = await signUpAdmin(app, 'ctx1@org1.test', 'Ctx Org 1');
      const admin2 = await signUpAdmin(app, 'ctx2@org2.test', 'Ctx Org 2');

      await container.repositories.securityTargets.create(
        {
          orgId: admin1.session.principal.orgId,
          actorId: admin1.session.principal.id,
          correlationId: 'seed-ctx-a',
        },
        {
          manifest: targetManifestSchema.parse({
            targetId: 'svc-a',
            displayName: 'Service A',
            repoRef: 'https://github.com/acme/svc-a.git',
            runtime: { language: 'node_ts', startCommand: 'node index.js', testCommand: 'npm test' },
            dependencyManifests: [{ ecosystem: 'npm', lockfilePath: 'package-lock.json' }],
          }),
          ownerPrincipalId: admin1.session.principal.id,
          nowIso: new Date().toISOString(),
        },
      );
      await container.repositories.securityTargets.create(
        {
          orgId: admin1.session.principal.orgId,
          actorId: admin1.session.principal.id,
          correlationId: 'seed-ctx-broken',
        },
        {
          manifest: targetManifestSchema.parse({
            targetId: 'svc-missing',
            displayName: 'Missing Lockfile Service',
            repoRef: 'https://github.com/acme/svc-missing.git',
            runtime: { language: 'node_ts', startCommand: 'node index.js', testCommand: 'npm test' },
            dependencyManifests: [{ ecosystem: 'npm', lockfilePath: 'package-lock.json' }],
          }),
          ownerPrincipalId: admin1.session.principal.id,
          nowIso: new Date().toISOString(),
        },
      );

      // Invalid advisoryId rejected with 400.
      const invalidLookup = await app.inject({
        method: 'POST',
        url: '/api/v1/security/advisories/lookup',
        headers: { authorization: `Bearer ${admin1.token}` },
        payload: { advisoryId: 'not-a-valid-id' },
      });
      expect(invalidLookup.statusCode).toBe(400);

      // Non-admin member cannot call /advisories/lookup.
      const member = await container.repositories.organizations.ensurePrincipal({
        id: 'mem_lookup_1',
        orgId: admin1.session.principal.orgId,
        email: 'mem-lookup@org1.test',
        displayName: 'Member',
        roles: ['member'],
        authSource: 'local',
      });
      const memberToken = container.security.tokenGenerator.generateToken();
      const nowIso = new Date().toISOString();
      await container.repositories.auth.createSession({
        id: container.security.tokenGenerator.generateId('sess'),
        principalId: member.id,
        orgId: admin1.session.principal.orgId,
        tokenHash: container.security.tokenGenerator.hashToken(memberToken),
        authSource: 'local_session',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        revokedAt: null,
        lastSeenAt: nowIso,
        createdAt: nowIso,
        userAgent: null,
        ipAddress: null,
      });
      const forbiddenLookup = await app.inject({
        method: 'POST',
        url: '/api/v1/security/advisories/lookup',
        headers: { authorization: `Bearer ${memberToken}` },
        payload: { advisoryId: 'CVE-2026-12345' },
      });
      expect(forbiddenLookup.statusCode).toBe(403);

      // Normalizes lowercase CVE prefix -> uppercase CVE-YYYY-NNNN.
      const cveLookupRes = await app.inject({
        method: 'POST',
        url: '/api/v1/security/advisories/lookup',
        headers: { authorization: `Bearer ${admin1.token}` },
        payload: { advisoryId: 'cve-2026-99999', targetIds: ['svc-a'] },
      });
      expect(cveLookupRes.statusCode).toBe(200);
      expect(lookedUpIds).toEqual(['CVE-2026-99999']);

      // Normalizes GHSA-<lowercase> and supports unscored fallback (MEDIUM) + records contextual assessment.
      const lookupRes = await app.inject({
        method: 'POST',
        url: '/api/v1/security/advisories/lookup',
        headers: { authorization: `Bearer ${admin1.token}` },
        payload: { advisoryId: 'ghsa-JF85-CPCP-J695', targetIds: ['svc-a'] },
      });
      expect(lookupRes.statusCode).toBe(200);
      expect(lookedUpIds).toEqual(['CVE-2026-99999', 'GHSA-jf85-cpcp-j695']);
      expect(lookupRes.json().advisory).toMatchObject({
        advisoryId: 'GHSA-jf85-cpcp-j695',
        severity: 'MEDIUM',
      });
      expect(lookupRes.json().results[0]).toMatchObject({
        targetId: 'svc-a',
        outcome: 'incident_opened',
        resolvedVersion: '4.17.11',
      });

      // GET /advisories returns enriched contextual data for Org 1 and [] for Org 2.
      const advRes1 = await app.inject({
        method: 'GET',
        url: '/api/v1/security/advisories',
        headers: { authorization: `Bearer ${admin1.token}` },
      });
      expect(advRes1.statusCode).toBe(200);
      expect(advRes1.json().advisories).toHaveLength(2);
      const ghsaAdv = (advRes1.json().advisories as Array<Record<string, unknown>>).find(
        (a) => a.advisoryId === 'GHSA-jf85-cpcp-j695',
      ) as {
        advisoryId: string;
        summary: string;
        fixedVersions: string[];
        cvss: number | null;
        maxSystemImpactLevel: string | null;
        assessments: Array<Record<string, unknown>>;
      };
      expect(ghsaAdv).toMatchObject({
        advisoryId: 'GHSA-jf85-cpcp-j695',
        summary: 'Prototype pollution in lodash merge',
        fixedVersions: ['4.17.21'],
        cvss: null,
        maxSystemImpactLevel: 'HIGH',
      });
      expect(ghsaAdv.assessments[0]).toMatchObject({
        targetId: 'svc-a',
        packageName: 'lodash',
        resolvedVersion: '4.17.11',
        dependencyScope: 'prod',
        reachabilityTier: 'entrypoint_reachable',
        disposition: 'incident_opened',
        hasAuthGuard: false,
      });

      const advRes2 = await app.inject({
        method: 'GET',
        url: '/api/v1/security/advisories',
        headers: { authorization: `Bearer ${admin2.token}` },
      });
      expect(advRes2.json().advisories).toEqual([]);

      // Target-scoped poll + history + coverage.
      const pollRes = await app.inject({
        method: 'POST',
        url: '/api/v1/security/watchdog/poll',
        headers: { authorization: `Bearer ${admin1.token}` },
        payload: { targetIds: ['svc-a'] },
      });
      expect(pollRes.statusCode).toBe(200);
      expect(pollRes.json().tick).toMatchObject({
        packagesQueried: 2,
        incidentsOpened: 0,
      });

      const histRes1 = await app.inject({
        method: 'GET',
        url: '/api/v1/security/watchdog/history?limit=15',
        headers: { authorization: `Bearer ${admin1.token}` },
      });
      expect(histRes1.statusCode).toBe(200);
      expect(histRes1.json().pollRuns).toHaveLength(1);
      expect(histRes1.json().pollRuns[0]).toMatchObject({
        trigger: 'manual',
        targetIds: ['svc-a'],
        packagesQueried: 2,
      });

      const histRes2 = await app.inject({
        method: 'GET',
        url: '/api/v1/security/watchdog/history',
        headers: { authorization: `Bearer ${admin2.token}` },
      });
      expect(histRes2.json().pollRuns).toEqual([]);

      const covRes = await app.inject({
        method: 'GET',
        url: '/api/v1/security/watchdog/coverage',
        headers: { authorization: `Bearer ${admin1.token}` },
      });
      expect(covRes.statusCode).toBe(200);
      expect(covRes.json().totals).toEqual({
        targetsCount: 2,
        healthyTargetsCount: 1,
        prodPackagesCount: 1,
        devPackagesCount: 1,
        queuedAssessmentsCount: 0,
      });
      const missingCov = (covRes.json().targets as Array<{ targetId: string; healthy: boolean; lockfiles: Array<{ readable: boolean; error?: string }> }>).find(
        (t) => t.targetId === 'svc-missing',
      );
      expect(missingCov?.healthy).toBe(false);
      expect(missingCov?.lockfiles[0]?.readable).toBe(false);
      expect(missingCov?.lockfiles[0]?.error).toBeTruthy();

      // When watchdog is enabled + unpaused + osvEnabled, resync triggers a non-blocking background OSV scan.
      await app.inject({
        method: 'PUT',
        url: '/api/v1/security/watchdog/config',
        headers: { authorization: `Bearer ${admin1.token}` },
        payload: { enabled: true, paused: false, osvEnabled: true },
      });
      const resyncRes = await app.inject({
        method: 'POST',
        url: '/api/v1/security/targets/svc-a/resync',
        headers: { authorization: `Bearer ${admin1.token}` },
        payload: {},
      });
      expect(resyncRes.statusCode).toBe(200);
      await vi.waitFor(async () => {
        const hist = await app.inject({
          method: 'GET',
          url: '/api/v1/security/watchdog/history?limit=10',
          headers: { authorization: `Bearer ${admin1.token}` },
        });
        const runs = hist.json().pollRuns as Array<{ trigger: string; targetIds: string[] }>;
        expect(runs.some((r) => r.trigger === 'resync' && r.targetIds.includes('svc-a'))).toBe(true);
      });
    } finally {
      await app.close();
    }
  });
});
