import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app';
import { type AppContainer } from '../../../container';
import { buildSecurityCodeGraph } from '../../../engine/code-graph';
import { targetManifestSchema } from '../../../contracts/types';
import { createThreatWatchdogService } from './threatWatchdog.service';
import { createWatchdogRepository } from './watchdogConfig.repository';
import { createAuditRunsRepository } from '../audit/audits.repository';
import type { CuratedThreatPreset } from './curatedBulletins';
import type { AuditFocus } from '../audit/audits.service';
import { campaignKindFor } from '../audit/audits.service';
import { bulletinIncidentSource } from './threatPatternEngine';

describe('Dual-Radar Autonomous Watchdog (Zero-Leakage)', () => {
  const containers: AppContainer[] = [];
  const tempDirs: string[] = [];
  const targetsRoot = mkdtempSync(path.join(tmpdir(), 'antflow-watchdog-'));

  afterEach(async () => {
    while (containers.length > 0) {
      await containers.pop()?.close();
    }
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  async function setupApp() {
    const { app, container } = buildApp({ dbPath: ':memory:', targetsRoot });
    containers.push(container);
    return { app, container };
  }

  async function signUpOrg(
    app: Awaited<ReturnType<typeof setupApp>>['app'],
    email: string,
    orgName: string,
  ): Promise<{ token: string; orgId: string; principalId: string }> {
    const signup = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-up',
      payload: {
        email,
        password: 'Password123!',
        displayName: orgName,
        orgName,
      },
    });
    expect(signup.statusCode).toBe(201);
    const body = signup.json() as {
      token?: string;
      accessToken?: string;
      session: { token?: string; principal: { id: string; orgId: string } };
    };
    return {
      token: body.token ?? body.accessToken ?? body.session.token ?? '',
      orgId: body.session.principal.orgId,
      principalId: body.session.principal.id,
    };
  }

  it('persists watchdog config per org, enforces org_admin RBAC, and isolates orgId state', async () => {
    const { app, container } = await setupApp();
    const orgA = await signUpOrg(app, 'admin-a@watchdog.test', 'Watchdog Org A');
    const orgB = await signUpOrg(app, 'admin-b@watchdog.test', 'Watchdog Org B');

    // Run-now before any PUT /config still persists lastTickAt onto watchdog_configs
    const firstRunRes = await app.inject({
      method: 'POST',
      url: '/api/v1/security/watchdog/run-now',
      headers: { authorization: `Bearer ${orgA.token}` },
    });
    expect(firstRunRes.statusCode).toBe(200);

    const getARes = await app.inject({
      method: 'GET',
      url: '/api/v1/security/watchdog/config',
      headers: { authorization: `Bearer ${orgA.token}` },
    });
    expect(getARes.statusCode).toBe(200);
    expect(getARes.json().config.enabled).toBe(false);
    expect(getARes.json().config.maxCampaignsPerTick).toBe(4);
    expect(getARes.json().config.lastTickAt).toBeTruthy();

    // Org B remains completely isolated (lastTickAt still null, bulletins empty)
    const getBRes = await app.inject({
      method: 'GET',
      url: '/api/v1/security/watchdog/config',
      headers: { authorization: `Bearer ${orgB.token}` },
    });
    expect(getBRes.statusCode).toBe(200);
    expect(getBRes.json().config.lastTickAt).toBeNull();

    const listBRes = await app.inject({
      method: 'GET',
      url: '/api/v1/security/watchdog/bulletins',
      headers: { authorization: `Bearer ${orgB.token}` },
    });
    expect(listBRes.statusCode).toBe(200);
    expect(listBRes.json().bulletins).toEqual([]);

    const putRes = await app.inject({
      method: 'PUT',
      url: '/api/v1/security/watchdog/config',
      headers: { authorization: `Bearer ${orgA.token}` },
      payload: { enabled: true, intervalMinutes: 60, minSeverity: 'CRITICAL' },
    });
    expect(putRes.statusCode).toBe(200);
    expect(putRes.json().config.enabled).toBe(true);
    expect(putRes.json().config.intervalMinutes).toBe(60);
    expect(putRes.json().config.minSeverity).toBe('CRITICAL');
    const firstNextTickAt = putRes.json().config.nextTickAt as string;
    expect(firstNextTickAt).toBeTruthy();

    // Changing intervalMinutes recomputes nextTickAt; pausing sets nextTickAt to null
    const intervalUpdateRes = await app.inject({
      method: 'PUT',
      url: '/api/v1/security/watchdog/config',
      headers: { authorization: `Bearer ${orgA.token}` },
      payload: { intervalMinutes: 5 },
    });
    expect(intervalUpdateRes.statusCode).toBe(200);
    expect(intervalUpdateRes.json().config.nextTickAt).not.toBe(firstNextTickAt);

    const pauseRes = await app.inject({
      method: 'PUT',
      url: '/api/v1/security/watchdog/config',
      headers: { authorization: `Bearer ${orgA.token}` },
      payload: { paused: true },
    });
    expect(pauseRes.statusCode).toBe(200);
    expect(pauseRes.json().config.nextTickAt).toBeNull();

    // Downgrade Org B principal to non-admin ('member') and verify 403 on mutating routes
    container.dbClient.raw
      .prepare('UPDATE human_principals SET roles_json = ? WHERE email = ?')
      .run(JSON.stringify(['member']), 'admin-b@watchdog.test');

    const forbiddenPut = await app.inject({
      method: 'PUT',
      url: '/api/v1/security/watchdog/config',
      headers: { authorization: `Bearer ${orgB.token}` },
      payload: { enabled: true },
    });
    expect(forbiddenPut.statusCode).toBe(403);

    const forbiddenRun = await app.inject({
      method: 'POST',
      url: '/api/v1/security/watchdog/run-now',
      headers: { authorization: `Bearer ${orgB.token}` },
    });
    expect(forbiddenRun.statusCode).toBe(403);

    const forbiddenBulletin = await app.inject({
      method: 'POST',
      url: '/api/v1/security/watchdog/bulletins',
      headers: { authorization: `Bearer ${orgB.token}` },
      payload: { presetKey: 'cve-2025-29927' },
    });
    expect(forbiddenBulletin.statusCode).toBe(403);
  });

  it('Radar 2: elevates sub-threshold LOW bulletins hitting HIGH/CRITICAL structural sensitivity, suppresses LOW/MEDIUM hits, and sorts by systemImpactScore DESC', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'antflow-radar2-ctx-'));
    tempDirs.push(root);
    mkdirSync(path.join(root, 'unauth-svc', 'src'), { recursive: true });
    mkdirSync(path.join(root, 'guarded-svc', 'src'), { recursive: true });

    // Unauthenticated stateful sink target -> HIGH/CRITICAL structural sensitivity (>= 80).
    writeFileSync(
      path.join(root, 'unauth-svc', 'src', 'server.ts'),
      [
        'import { execFile } from "node:child_process";',
        'const stateMap = new Map<string, number>();',
        'export function register(app: { post: Function }) {',
        '  app.post("/jobs/run", async (req: { headers: Record<string, string>; body: { cmd: string } }) => {',
        '    if (req.headers["x-subreq-bypass"] === "1") {',
        '      const prev = stateMap.get("runs") ?? 0;',
        '      await Promise.resolve();',
        '      stateMap.set("runs", prev + 1);',
        '      execFile("echo", [req.body.cmd]);',
        '    }',
        '    return { ok: true };',
        '  });',
        '}',
        '',
      ].join('\n'),
    );

    // Guarded read-only target -> MEDIUM structural sensitivity (60..64, below HIGH threshold 65).
    writeFileSync(
      path.join(root, 'guarded-svc', 'src', 'server.ts'),
      [
        'const requireAuth = (_req: unknown, _res: unknown, next: () => void) => next();',
        'export function register(app: { get: Function }) {',
        '  app.get("/health-check", requireAuth, (req: { headers: Record<string, string> }) => {',
        '    return { probe: req.headers["x-guarded-probe"] ?? "ok" };',
        '  });',
        '}',
        '',
      ].join('\n'),
    );

    const { container } = await setupApp();
    const signup = await container.services.auth.signUp(
      {
        email: 'radar2@ctx.test',
        password: 'Password123!',
        displayName: 'Radar2 Admin',
        orgName: 'Radar2 Org',
      },
      { correlationId: 'corr-radar2' },
    );
    const ctx = {
      orgId: signup.session.organization.id,
      actorId: signup.session.principal.id,
      correlationId: 'corr-radar2',
    };

    const mkTarget = async (targetId: string) =>
      container.repositories.securityTargets.create(ctx, {
        ownerPrincipalId: ctx.actorId,
        nowIso: '2026-11-28T00:00:00Z',
        manifest: targetManifestSchema.parse({
          targetId,
          displayName: targetId,
          repoRef: `https://github.com/acme/${targetId}.git`,
          runtime: { language: 'node_ts', startCommand: 'node server.js', testCommand: 'npm test' },
          dependencyManifests: [],
        }),
      });
    await mkTarget('unauth-svc');
    await mkTarget('guarded-svc');

    const presets: CuratedThreatPreset[] = [
      {
        presetKey: 'crit-guarded-only',
        bulletinKey: 'CRIT-GUARDED-01',
        sourceKind: 'cve_advisory',
        title: 'CRITICAL issue on guarded GET route',
        severity: 'CRITICAL',
        cweId: 'CWE-284',
        sourceUrl: 'https://example.com/crit',
        rawSummary: 'Affects x-guarded-probe header.',
        patternCard: {
          patternSummary: 'Matches x-guarded-probe',
          mechanism: 'Header inspection',
          graphSignals: ['http_middleware_auth_bypass'],
          codeIndicators: ['x-guarded-probe'],
          guardIndicators: [],
          attackVector: 'Send x-guarded-probe',
        },
      },
      {
        presetKey: 'low-guarded-suppressed',
        bulletinKey: 'LOW-SUPPRESSED-01',
        sourceKind: 'cve_advisory',
        title: 'LOW issue on guarded GET route (stays below CRITICAL)',
        severity: 'LOW',
        cweId: 'CWE-200',
        sourceUrl: 'https://example.com/low-suppressed',
        rawSummary: 'Affects x-guarded-probe low signal.',
        patternCard: {
          patternSummary: 'Matches x-guarded-probe',
          mechanism: 'Minor info exposure',
          graphSignals: ['http_middleware_auth_bypass'],
          codeIndicators: ['x-guarded-probe'],
          guardIndicators: [],
          attackVector: 'Send x-guarded-probe',
        },
      },
      {
        presetKey: 'low-elevated-unauth',
        bulletinKey: 'LOW-ELEVATED-01',
        sourceKind: 'cve_advisory',
        title: 'LOW bulletin hitting unauthenticated stateful sink',
        severity: 'LOW',
        cweId: 'CWE-287',
        sourceUrl: 'https://example.com/low-elevated',
        rawSummary: 'Matches x-subreq-bypass on unauthenticated sink.',
        patternCard: {
          patternSummary: 'Matches x-subreq-bypass',
          mechanism: 'Bypass header on stateful endpoint',
          graphSignals: ['http_middleware_auth_bypass'],
          codeIndicators: ['x-subreq-bypass'],
          guardIndicators: [],
          attackVector: 'Send x-subreq-bypass header',
        },
      },
    ];

    const watchdogRepo = createWatchdogRepository(container.dbClient);
    const focused: string[] = [];
    const focuses: AuditFocus[] = [];
    const svc = createThreatWatchdogService({
      repo: watchdogRepo,
      targets: container.repositories.securityTargets,
      incidents: container.services.incidents,
      pipeline: { enqueue: () => true, runNow: async () => {}, isQueued: () => false },
      audits: container.repositories.audits,
      clock: container.security.clock,
      targetsRoot: root,
      worktreesRoot: path.join(root, '.wt'),
      triggerOsvPoll: async () => ({
        packagesQueried: 0,
        advisoriesFetched: 0,
        incidentsOpened: 0,
        skippedKnown: 0,
        truncated: false,
      }),
      resolveTargetContext: async (_orgId, tgt, targetRoot) => ({
        targetId: tgt.targetId,
        targetRoot,
        manifest: tgt.manifest,
        graph: buildSecurityCodeGraph({
          workspaceRoot: targetRoot,
          targetId: tgt.targetId,
          auditScope: 'full_service',
        }),
      }),
      presets,
      startFocusedRun: async (runCtx, input) => {
        focused.push(input.targetId);
        focuses.push(input.focus);
        const run = await createAuditRunsRepository(container.dbClient).create({
          orgId: runCtx.orgId,
          targetId: input.targetId,
          auditScope: 'full_service',
          baseRef: null,
          requestedBy: runCtx.actorId,
          startedAt: new Date().toISOString(),
          trigger: 'watchdog',
        });
        return { auditRunId: run.id };
      },
    });

    // minSeverity = CRITICAL, maxCampaignsPerTick = 1:
    // LOW-ELEVATED-01 is elevated (>= HIGH/CRITICAL) AND outscores CRIT-GUARDED-01!
    await svc.updateConfig(ctx, {
      osvEnabled: false,
      minSeverity: 'CRITICAL',
      maxCampaignsPerTick: 1,
    });
    const tick1 = await svc.runNow(ctx);
    expect(tick1.bulletinsProcessed).toBe(1);
    // Plan 6.10: a contextual match starts a focused campaign, never an incident directly.
    expect(tick1.campaignsStarted).toBe(1);
    expect(tick1.incidentsOpened).toBe(0);
    expect(focused).toEqual(['unauth-svc']);

    const { bulletins } = await svc.listBulletins(ctx.orgId);
    const elevated = bulletins.find((b) => b.bulletinKey === 'LOW-ELEVATED-01');
    expect(elevated).toBeDefined();
    const started = elevated!.huntRuns.find((r) => r.targetId === 'unauth-svc');
    expect(started?.outcome).toBe('campaign_started');
    // Input -> campaign: an imported CVE starts a `cve` campaign tagged with its key, and the hunt
    // run is linked to the audit run it started.
    expect(focuses[0]).toMatchObject({ incidentSource: 'cve', originRef: 'LOW-ELEVATED-01' });
    expect(started?.auditRunId).toEqual(expect.stringMatching(/^audit_/));
    expect(started?.campaign).toMatchObject({ auditRunId: started?.auditRunId, status: 'running', incidentIds: [] });
    expect(elevated!.huntRuns.find((r) => r.targetId === 'unauth-svc')?.prefilterReason).toContain(
      'Contextual elevation',
    );
    // LOW-SUPPRESSED-01 never hit HIGH/CRITICAL on guarded-svc, so it stays suppressed even on Tick 2!
    const tick2 = await svc.runNow(ctx);
    expect(tick2.bulletinsProcessed).toBe(1);
    const after2 = (await svc.listBulletins(ctx.orgId)).bulletins;
    expect(after2.find((b) => b.bulletinKey === 'CRIT-GUARDED-01')).toBeDefined();
    expect(after2.find((b) => b.bulletinKey === 'LOW-SUPPRESSED-01')).toBeUndefined();
  });
});

describe('CVE signal source', () => {
  it('labels an imported CVE/GHSA as the cve signal and an engineer report as a manual audit', () => {
    expect(bulletinIncidentSource({ sourceKind: 'cve_advisory', bulletinKey: 'MCP-POISON-01' })).toBe('cve');
    expect(bulletinIncidentSource({ sourceKind: 'manual_bulletin', bulletinKey: 'CVE-2025-29927' })).toBe('cve');
    expect(bulletinIncidentSource({ sourceKind: 'manual_bulletin', bulletinKey: ' ghsa-f82v-jwr5-mffw ' })).toBe('cve');
    expect(bulletinIncidentSource({ sourceKind: 'manual_bulletin', bulletinKey: 'ENG-REPORT-2026-12-02-MCP' })).toBe('audit');
    expect(bulletinIncidentSource({ sourceKind: 'manual_bulletin', bulletinKey: 'CVE-2025-29927-and-more' })).toBe('audit');
    expect(bulletinIncidentSource({ sourceKind: 'security_research', bulletinKey: 'MANUAL-XYZ' })).toBe('audit');
  });

  it('gives a focused run the campaign kind of its signal and a plain run the kind of its trigger', () => {
    expect(campaignKindFor('watchdog', { incidentSource: 'cve' })).toBe('advisory');
    expect(campaignKindFor('watchdog', { incidentSource: 'audit' })).toBe('audit');
    expect(campaignKindFor('runtime', { incidentSource: 'runtime' })).toBe('runtime');
    expect(campaignKindFor('manual', undefined)).toBe('audit');
    expect(campaignKindFor('scheduled', undefined)).toBe('audit');
    expect(campaignKindFor('runtime', undefined)).toBe('runtime');
  });
});
