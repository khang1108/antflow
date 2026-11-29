import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app';
import { type AppContainer } from '../../../container';
import { buildSecurityCodeGraph } from '../../../engine/code-graph';
import { targetManifestSchema } from '../../../contracts/types';
import { BACKEND_ROOT_DIR } from '../../../core/config/paths';
import { createThreatWatchdogService } from './threatWatchdog.service';
import { createWatchdogRepository } from './watchdogConfig.repository';
import type { CuratedThreatPreset } from './curatedBulletins';

describe('Dual-Radar Autonomous Watchdog (Zero-Leakage)', () => {
  const containers: AppContainer[] = [];
  const tempDirs: string[] = [];
  const fixturesRoot = path.join(BACKEND_ROOT_DIR, 'fixtures', 'targets');

  afterEach(async () => {
    while (containers.length > 0) {
      await containers.pop()?.close();
    }
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  async function setupApp() {
    const { app, container } = buildApp({ dbPath: ':memory:', fixturesRoot });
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

  async function seedFixtureTarget(
    container: AppContainer,
    owner: { orgId: string; principalId: string },
    targetId: string,
  ) {
    const rawManifest = JSON.parse(
      readFileSync(path.join(fixturesRoot, targetId, 'antflow.target.json'), 'utf-8'),
    ) as unknown;
    const manifest = targetManifestSchema.parse(rawManifest);
    await container.repositories.securityTargets.create(
      {
        orgId: owner.orgId,
        actorId: owner.principalId,
        correlationId: `seed-${targetId}`,
      },
      {
        manifest,
        ownerPrincipalId: owner.principalId,
        nowIso: new Date().toISOString(),
      },
    );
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

  it(
    'hunts all 4 curated presets across 5 targets with zero false positives and deduplicates manual/auto re-runs via real HEAD SHA',
    { timeout: 20_000 },
    async () => {
      const { app, container } = await setupApp();
      const admin = await signUpOrg(app, 'admin@paymesh-hunt.test', 'PayMesh Hunt Org');

      const allTargets = [
        'minibank-mobile',
        'finledger-pay',
        'paymesh-edge',
        'paymesh-ledger',
        'paymesh-partner-hub',
      ] as const;

      for (const targetId of allTargets) {
        await seedFixtureTarget(container, admin, targetId);
      }

      type HuntRunSummary = {
        targetId: string;
        headCommit: string;
        outcome: string;
        incidentId: string | null;
        matchedFiles: string[];
      };

      const runPreset = async (presetKey: string) => {
        const res = await app.inject({
          method: 'POST',
          url: '/api/v1/security/watchdog/bulletins',
          headers: { authorization: `Bearer ${admin.token}` },
          payload: { presetKey },
        });
        expect(res.statusCode).toBe(201);
        return res.json() as { bulletin: { bulletinKey: string }; huntRuns: HuntRunSummary[] };
      };

      // Case 1 (CVE-2025-29927): opens incident ONLY on paymesh-edge; HTTP peers are immune
      const case1 = await runPreset('cve-2025-29927');
      expect(case1.bulletin.bulletinKey).toBe('CVE-2025-29927');
      const case1Opened = case1.huntRuns.filter((r) => r.outcome === 'incident_opened');
      expect(case1Opened.map((r) => r.targetId)).toEqual(['paymesh-edge']);
      expect(case1Opened[0]?.headCommit).toMatch(/^[0-9a-f]{7,40}$/i);
      expect(
        case1.huntRuns
          .filter((r) => r.targetId !== 'paymesh-edge')
          .every((r) => r.outcome === 'immune'),
      ).toBe(true);

      // Re-running Case 1 manually on the same commit returns `already_open` with the same incidentId
      const case1Repeat = await runPreset('cve-2025-29927');
      const edgeRepeat = case1Repeat.huntRuns.find((r) => r.targetId === 'paymesh-edge');
      expect(edgeRepeat?.outcome).toBe('already_open');
      expect(edgeRepeat?.incidentId).toBe(case1Opened[0]?.incidentId);

      // Case 2 (CVE-2026-25223): opens incident ONLY on paymesh-edge (0 false positives on other HTTP services)
      const case2 = await runPreset('cve-2026-25223');
      expect(
        case2.huntRuns.filter((r) => r.outcome === 'incident_opened').map((r) => r.targetId),
      ).toEqual(['paymesh-edge']);

      // Case 3 (OWASP-MCP03-2025): opens incident ONLY on paymesh-partner-hub
      const case3 = await runPreset('owasp-mcp03-2025');
      expect(
        case3.huntRuns.filter((r) => r.outcome === 'incident_opened').map((r) => r.targetId),
      ).toEqual(['paymesh-partner-hub']);

      // Case 4 (RESEARCH-FIRST-SEQUENCE-SYNC): structural sharedStateContention matches contending-writer services only;
      // paymesh-partner-hub has PartnerHubStore with all state writers locked (txScoped: true) -> immune!
      const case4 = await runPreset('research-first-sequence-sync');
      expect(
        case4.huntRuns
          .filter((r) => r.outcome === 'incident_opened')
          .map((r) => r.targetId)
          .sort(),
      ).toEqual(['finledger-pay', 'paymesh-edge', 'paymesh-ledger']);
      expect(case4.huntRuns.find((r) => r.targetId === 'minibank-mobile')?.outcome).toBe(
        'not_applicable',
      );
      expect(case4.huntRuns.find((r) => r.targetId === 'paymesh-partner-hub')?.outcome).toBe(
        'immune',
      );
      const ledgerRun = case4.huntRuns.find((r) => r.targetId === 'paymesh-ledger');
      expect(ledgerRun?.matchedFiles).not.toContain('src/routes/internalRebates.ts');
      expect(ledgerRun?.matchedFiles).not.toContain('src/routes/internalWallets.ts');

      // Disable Track 1 OSV network poll in unit test and verify auto-tick deduplicates all 4 presets (0 new incidents)
      await app.inject({
        method: 'PUT',
        url: '/api/v1/security/watchdog/config',
        headers: { authorization: `Bearer ${admin.token}` },
        payload: { osvEnabled: false, maxCampaignsPerTick: 10 },
      });
      const runNow = await app.inject({
        method: 'POST',
        url: '/api/v1/security/watchdog/run-now',
        headers: { authorization: `Bearer ${admin.token}` },
      });
      expect(runNow.statusCode).toBe(200);
      expect(runNow.json().incidentsOpened).toBe(0);
    },
  );

  it('supports manual custom bulletins, rejects unsafe sourceUrl schemes, and reports unmatched bulletins as not_applicable', async () => {
    const { app, container } = await setupApp();
    const admin = await signUpOrg(app, 'manual@watchdog.test', 'Manual Bulletin Org');
    await seedFixtureTarget(container, admin, 'finledger-pay');

    const badUrl = await app.inject({
      method: 'POST',
      url: '/api/v1/security/watchdog/bulletins',
      headers: { authorization: `Bearer ${admin.token}` },
      payload: {
        bulletinKey: 'MANUAL-XSS-URL',
        title: 'Unsafe scheme test',
        sourceUrl: 'javascript:alert(1)',
        summary: 'Test unsafe URL rejection',
      },
    });
    expect(badUrl.statusCode).toBe(400);

    const unmatched = await app.inject({
      method: 'POST',
      url: '/api/v1/security/watchdog/bulletins',
      headers: { authorization: `Bearer ${admin.token}` },
      payload: {
        bulletinKey: 'MANUAL-UNRELATED-KERNEL-01',
        title: 'eBPFVerifier Ring Buffer Bounds Issue',
        severity: 'MEDIUM',
        cweId: 'CWE-119',
        summary: 'Linux kernel verifier miscalculates register bounds in privileged ringbuf program.',
      },
    });
    expect(unmatched.statusCode).toBe(201);
    expect(unmatched.json().huntRuns[0]?.outcome).toBe('not_applicable');

    const manualRace = await app.inject({
      method: 'POST',
      url: '/api/v1/security/watchdog/bulletins',
      headers: { authorization: `Bearer ${admin.token}` },
      payload: {
        bulletinKey: 'MANUAL-SAGA-RACE-01',
        title: 'Concurrent TOCTOU Double-Spend Research',
        severity: 'CRITICAL',
        cweId: 'CWE-362',
        sourceUrl: 'https://example.com/research/toctou',
        summary: 'Concurrent bursts trigger TOCTOU race across shared state writers.',
      },
    });
    expect(manualRace.statusCode).toBe(201);
    expect(manualRace.json().bulletin.sourceKind).toBe('manual_bulletin');
    expect(manualRace.json().huntRuns[0]?.outcome).toBe('incident_opened');
    const firstIncidentId = manualRace.json().huntRuns[0]?.incidentId as string;
    expect(firstIncidentId).toBeTruthy();

    // Once that incident reaches a terminal status (`cancelled`), a manual re-hunt opens a new incident
    await container.services.incidents.transition(
      { orgId: admin.orgId, actorId: admin.principalId, correlationId: 'close-inc' },
      firstIncidentId,
      'cancelled',
      { reason: 'closed for re-hunt test' },
    );

    const manualRehunt = await app.inject({
      method: 'POST',
      url: '/api/v1/security/watchdog/bulletins',
      headers: { authorization: `Bearer ${admin.token}` },
      payload: {
        bulletinKey: 'MANUAL-SAGA-RACE-01',
        title: 'Concurrent TOCTOU Double-Spend Research',
        severity: 'CRITICAL',
        cweId: 'CWE-362',
        summary: 'Concurrent bursts trigger TOCTOU race across shared state writers with sk-ant-api03-secretleak999999.',
      },
    });
    expect(manualRehunt.statusCode).toBe(201);
    expect(manualRehunt.json().huntRuns[0]?.outcome).toBe('incident_opened');
    expect(manualRehunt.json().huntRuns[0]?.incidentId).not.toBe(firstIncidentId);
    expect(manualRehunt.json().bulletin.rawSummary).not.toContain('sk-ant-api03-secretleak999999');
  });

  it('prioritizes highest systemImpactScore campaign on Tick 1 and processes remaining campaigns on Tick 2 without starvation', async () => {
    const { app, container } = await setupApp();
    const admin = await signUpOrg(app, 'starvation@watchdog.test', 'Non-Starvation Org');
    await seedFixtureTarget(container, admin, 'finledger-pay');

    await app.inject({
      method: 'PUT',
      url: '/api/v1/security/watchdog/config',
      headers: { authorization: `Bearer ${admin.token}` },
      payload: { osvEnabled: false, maxCampaignsPerTick: 2 },
    });

    // Tick 1 sorts candidate hunts by systemImpactScore DESC, so Preset #4 (matched on finledger-pay) runs on Tick 1!
    const tick1 = await app.inject({
      method: 'POST',
      url: '/api/v1/security/watchdog/run-now',
      headers: { authorization: `Bearer ${admin.token}` },
    });
    expect(tick1.statusCode).toBe(200);
    expect(tick1.json().bulletinsProcessed).toBe(2);
    expect(tick1.json().incidentsOpened).toBe(1);

    // Tick 2 skips the already-evaluated campaigns without charging maxCampaignsPerTick and clears the remaining 2 immune presets!
    const tick2 = await app.inject({
      method: 'POST',
      url: '/api/v1/security/watchdog/run-now',
      headers: { authorization: `Bearer ${admin.token}` },
    });
    expect(tick2.statusCode).toBe(200);
    expect(tick2.json().bulletinsProcessed).toBe(2);
    expect(tick2.json().incidentsOpened).toBe(0);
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
    const svc = createThreatWatchdogService({
      repo: watchdogRepo,
      targets: container.repositories.securityTargets,
      incidents: container.services.incidents,
      pipeline: { enqueue: () => true, runNow: async () => {}, isQueued: () => false },
      workers: container.services.workers,
      audits: container.repositories.audits,
      clock: container.security.clock,
      fixturesRoot: root,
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
    expect(tick1.incidentsOpened).toBe(1);

    const { bulletins } = await svc.listBulletins(ctx.orgId);
    const elevated = bulletins.find((b) => b.bulletinKey === 'LOW-ELEVATED-01');
    expect(elevated).toBeDefined();
    expect(elevated!.huntRuns.find((r) => r.targetId === 'unauth-svc')?.outcome).toBe('incident_opened');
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
