import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildSecurityCodeGraph } from '../../../engine/code-graph/index';
import type { SecurityCodeGraph } from '../../../engine/code-graph/types';
import { targetManifestSchema, type TargetManifest } from '../../../contracts/types';
import { createReachabilityStep } from '../../pipeline/02-reachability.step';
import type { SecurityTargetRecord } from '../../../platform/targets/targets.repository';
import {
  assessContextualAdvisoryImpact,
  scoreStructuralTargetSensitivity,
} from './contextualRisk';
import { assessExposure } from './exposure';
import { parseOsvAdvisory, type OsvAdvisoryCore } from './osv';

const tempDirs: string[] = [];
afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

function makeWorkspace(files: Record<string, string>): { fixturesRoot: string; targetRoot: string } {
  const fixturesRoot = mkdtempSync(path.join(tmpdir(), 'antflow-ctx-risk-'));
  tempDirs.push(fixturesRoot);
  const targetRoot = path.join(fixturesRoot, 'checkout-service');
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(targetRoot, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content, 'utf-8');
  }
  return { fixturesRoot, targetRoot };
}

function makeManifest(overrides: Partial<TargetManifest> = {}): TargetManifest {
  return targetManifestSchema.parse({
    targetId: 'checkout-service',
    displayName: 'Checkout Service',
    repoRef: 'https://github.com/acme/checkout-service.git',
    runtime: {
      language: 'node_ts',
      startCommand: 'node dist/server.js',
      testCommand: 'npm test',
    },
    dependencyManifests: [{ ecosystem: 'npm', lockfilePath: 'package-lock.json' }],
    ...overrides,
  });
}

function makeAdvisory(
  pkg: string,
  opts: {
    id?: string;
    ecosystem?: string;
    cvssVector?: string;
    labelSeverity?: string;
    fixed?: string;
  } = {},
): OsvAdvisoryCore {
  return parseOsvAdvisory({
    id: opts.id ?? `GHSA-${pkg}`,
    summary: `Security issue in ${pkg}`,
    published: '2026-10-01T00:00:00Z',
    ...(opts.cvssVector ? { severity: [{ type: 'CVSS_V3', score: opts.cvssVector }] } : {}),
    ...(opts.labelSeverity ? { database_specific: { severity: opts.labelSeverity } } : {}),
    affected: [
      {
        package: { ecosystem: opts.ecosystem ?? 'npm', name: pkg },
        ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: opts.fixed ?? '9.9.9' }] }],
      },
    ],
  });
}

describe('Contextual Risk Engine (v7.0 structural scoring & zero-leakage)', () => {
  it('contains zero fixture-specific domain names in contextualRisk.ts', () => {
    const source = readFileSync(path.join(__dirname, 'contextualRisk.ts'), 'utf-8');
    expect(source).not.toMatch(/paymesh|finledger|minibank|wallet|ledger/i);
  });

  it('scores LOW/MEDIUM CVE on unauthenticated stateful sink strictly above CRITICAL guarded helper, uncalled prod, and dev_only deps', () => {
    const lockfile = {
      lockfileVersion: 3,
      packages: {
        '': {
          name: 'checkout-service',
          dependencies: {
            'fast-parser': '1.0.0',
            'safe-format': '1.0.0',
            'dormant-lib': '1.0.0',
          },
          devDependencies: {
            'test-runner': '1.0.0',
          },
        },
        'node_modules/fast-parser': { version: '1.0.0' },
        'node_modules/safe-format': { version: '1.0.0' },
        'node_modules/dormant-lib': { version: '1.0.0' },
        'node_modules/test-runner': { version: '1.0.0', dev: true },
      },
    };

    const { targetRoot } = makeWorkspace({
      'package-lock.json': JSON.stringify(lockfile),
      'src/server.ts': `
        import express from 'express';
        import { parseOrder } from 'fast-parser';
        import { formatLabel } from 'safe-format';
        const app = express();
        const orderStore = new Map<string, number>();

        function requireAuth(_req: any, _res: any, next: any) { next(); }

        async function verifyRemote(_id: string) {
          return fetch('https://billing.internal/check');
        }

        app.post('/orders', async (req: any, res: any) => {
          const parsed = parseOrder(req.body);
          const current = orderStore.get(parsed.id) ?? 0;
          await verifyRemote(parsed.id);
          orderStore.set(parsed.id, current + 1);
          res.json({ ok: true });
        });

        app.get('/health', requireAuth, (_req: any, res: any) => {
          res.json({ label: formatLabel('ok') });
        });
      `,
    });

    const manifest = makeManifest();
    const graph = buildSecurityCodeGraph({
      workspaceRoot: targetRoot,
      targetId: manifest.targetId,
      auditScope: 'full_service',
    });

    const lowOnUnauthSink = makeAdvisory('fast-parser', {
      labelSeverity: 'LOW',
      cvssVector: 'CVSS:3.1/AV:L/AC:H/PR:H/UI:R/S:U/C:L/I:N/A:N',
    });
    const critOnGuardedHelper = makeAdvisory('safe-format', {
      cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H',
    });
    const critUncalled = makeAdvisory('dormant-lib', {
      cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H',
    });
    const critDevOnly = makeAdvisory('test-runner', {
      cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H',
    });

    const expUnauth = assessExposure(lowOnUnauthSink, manifest, targetRoot);
    const expGuarded = assessExposure(critOnGuardedHelper, manifest, targetRoot);
    const expUncalled = assessExposure(critUncalled, manifest, targetRoot);
    const expDev = assessExposure(critDevOnly, manifest, targetRoot);

    expect(expUnauth.affected && expGuarded.affected && expUncalled.affected && expDev.affected).toBe(true);
    if (!expUnauth.affected || !expGuarded.affected || !expUncalled.affected || !expDev.affected) return;

    const rUnauth = assessContextualAdvisoryImpact(lowOnUnauthSink, expUnauth, {
      targetId: manifest.targetId,
      targetRoot,
      manifest,
      graph,
      crossServiceTrustGapCount: 1,
      recentGatewayRequests: 25,
    });
    const rGuarded = assessContextualAdvisoryImpact(critOnGuardedHelper, expGuarded, {
      targetId: manifest.targetId,
      targetRoot,
      manifest,
      graph,
    });
    const rUncalled = assessContextualAdvisoryImpact(critUncalled, expUncalled, {
      targetId: manifest.targetId,
      targetRoot,
      manifest,
      graph,
    });
    const rDev = assessContextualAdvisoryImpact(critDevOnly, expDev, {
      targetId: manifest.targetId,
      targetRoot,
      manifest,
      graph,
    });

    expect(rUnauth.reachabilityTier).toBe('entrypoint_reachable');
    expect(rUnauth.hasAuthGuard).toBe(false);
    expect(rUnauth.shouldOpenIncident).toBe(true);
    expect(rUnauth.systemImpactLevel).toBe('CRITICAL');
    expect(rUnauth.structuralSignals).toEqual(
      expect.arrayContaining([
        'unauthenticated_entrypoint',
        'state_mutation_or_contention',
        'sensitive_sink_io',
        'cross_service_blast_radius',
        'active_gateway_traffic',
      ]),
    );

    expect(rGuarded.reachabilityTier).toBe('entrypoint_reachable');
    expect(rGuarded.hasAuthGuard).toBe(true);
    expect(rGuarded.structuralSignals).toContain('guarded_entrypoint');
    expect(rGuarded.systemImpactLevel).toBe('MEDIUM');

    expect(rUncalled.reachabilityTier).toBe('uncalled_prod_dep');
    expect(rUncalled.systemImpactLevel).toBe('LOW');
    expect(rUncalled.shouldOpenIncident).toBe(false);
    expect(rUncalled.systemImpactScore).toBe(16);

    expect(rDev.reachabilityTier).toBe('dev_only_dep');
    expect(rDev.dependencyScope).toBe('dev_only');
    expect(rDev.systemImpactLevel).toBe('NONE');
    expect(rDev.shouldOpenIncident).toBe(false);
    expect(rDev.systemImpactScore).toBe(9);

    expect(rUnauth.systemImpactScore).toBeGreaterThan(rGuarded.systemImpactScore);
    expect(rGuarded.systemImpactScore).toBeGreaterThan(rUncalled.systemImpactScore);
    expect(rUncalled.systemImpactScore).toBeGreaterThan(rDev.systemImpactScore);
  });

  it('traces transitive lockfile importers in assessContextualAdvisoryImpact and 02-reachability.step.ts', async () => {
    const lockfile = {
      lockfileVersion: 3,
      packages: {
        '': {
          name: 'checkout-service',
          dependencies: { axios: '^1.6.0' },
        },
        'node_modules/axios': {
          version: '1.6.0',
          dependencies: { 'follow-redirects': '^1.15.0' },
        },
        'node_modules/follow-redirects': { version: '1.15.4' },
      },
    };

    const { fixturesRoot, targetRoot } = makeWorkspace({
      'package-lock.json': JSON.stringify(lockfile),
      'src/routes.ts': `
        import express from 'express';
        import axios from 'axios';
        const app = express();
        app.post('/webhooks', async (req: any, res: any) => {
          const resp = await axios.post(req.body.url, { ok: true });
          res.json({ status: resp.status });
        });
      `,
    });

    const manifest = makeManifest();
    const graph = buildSecurityCodeGraph({
      workspaceRoot: targetRoot,
      targetId: manifest.targetId,
      auditScope: 'full_service',
    });
    const advisory = makeAdvisory('follow-redirects', {
      cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N',
      fixed: '1.15.6',
    });
    const exposure = assessExposure(advisory, manifest, targetRoot);
    expect(exposure.affected).toBe(true);
    if (!exposure.affected) return;

    const assessed = assessContextualAdvisoryImpact(advisory, exposure, {
      targetId: manifest.targetId,
      targetRoot,
      manifest,
      graph,
    });
    expect(assessed.reachabilityTier).toBe('entrypoint_reachable');
    expect(assessed.directImporters).toEqual(['axios']);
    expect(assessed.matchedEntrypoints).toEqual(['POST /webhooks']);
    expect(assessed.structuralSignals).toContain('transitive_importer_reachability');

    // Pipeline step 02-reachability must resolve via direct lockfile importer instead of closing not_reachable
    const patches: Array<Record<string, unknown>> = [];
    const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
    const step = createReachabilityStep({
      fixturesRoot,
      targets: {
        getByTargetId: async () => ({ manifest }) as unknown as SecurityTargetRecord,
      },
    });

    const outcome = await step.run({
      ctx: { orgId: 'org_1', actorId: 'usr_1', correlationId: 'corr_trans' },
      incident: {
        id: 'inc_transitive',
        targetId: 'checkout-service',
        source: 'cve',
        status: 'triaging',
        detail: {
          digest: {
            advisoryId: advisory.advisoryId,
            aliases: [],
            ecosystem: 'npm',
            package: 'follow-redirects',
            affectedRanges: advisory.affectedRanges,
            fixedVersions: ['1.15.6'],
            vulnerableSymbols: [],
            symbolsVerified: false,
            vulnClass: 'ssrf',
            severity: 'HIGH',
            publishedAt: advisory.publishedAt,
            summary: advisory.summary,
          },
          exposure: {
            incidentId: 'inc_transitive',
            targetId: 'checkout-service',
            package: 'follow-redirects',
            resolvedVersion: '1.15.4',
            lockfilePath: 'package-lock.json',
            reachablePaths: [],
            businessFunctions: [],
          },
        },
      } as unknown as Parameters<typeof step.run>[0]['incident'],
      incidents: {
        patchDetail: async (_ctx: unknown, _id: string, patch: Record<string, unknown>) => {
          patches.push(patch);
        },
        emitEvent: async (
          _ctx: unknown,
          _id: string,
          type: string,
          payload: Record<string, unknown>,
        ) => {
          events.push({ type, payload });
        },
      } as unknown as Parameters<typeof step.run>[0]['incidents'],
    });

    expect(outcome.kind).toBe('continue');
    expect(events[0]?.type).toBe('REACHABILITY_ASSESSED');
    expect(events[0]?.payload.matchMode).toBe('transitive_importer');
    expect(events[0]?.payload.directImporters).toEqual(['axios']);
    expect(events[0]?.payload.pathCount).toBeGreaterThan(0);
    expect(patches).toHaveLength(1);
  });

  it('classifies internal_code_called and ungraphable_prod_dep accurately', () => {
    const { targetRoot } = makeWorkspace({
      'package-lock.json': JSON.stringify({
        lockfileVersion: 3,
        packages: {
          '': { name: 'checkout-service', dependencies: { 'internal-client': '1.0.0' } },
          'node_modules/internal-client': { version: '1.0.0' },
        },
      }),
      'src/jobs/sync.ts': `
        import { pushData } from 'internal-client';
        export async function runSync(payload: unknown) {
          return pushData(payload);
        }
      `,
    });

    const manifest = makeManifest();
    const graph = buildSecurityCodeGraph({
      workspaceRoot: targetRoot,
      targetId: manifest.targetId,
      auditScope: 'full_service',
    });

    const advisory = makeAdvisory('internal-client', { labelSeverity: 'HIGH' });
    const exposure = assessExposure(advisory, manifest, targetRoot);
    expect(exposure.affected).toBe(true);
    if (!exposure.affected) return;

    const internalResult = assessContextualAdvisoryImpact(advisory, exposure, {
      targetId: manifest.targetId,
      targetRoot,
      manifest,
      graph,
    });
    expect(internalResult.reachabilityTier).toBe('internal_code_called');
    expect(internalResult.shouldOpenIncident).toBe(true);
    expect(internalResult.structuralSignals).toContain('internal_code_called');

    const mavenAdvisory = makeAdvisory('com.example:core', {
      ecosystem: 'Maven',
      labelSeverity: 'HIGH',
    });
    const ungraphableResult = assessContextualAdvisoryImpact(
      mavenAdvisory,
      { package: 'com.example:core', resolvedVersion: '1.0.0', lockfilePath: 'pom.xml' },
      {
        targetId: manifest.targetId,
        targetRoot,
        manifest: makeManifest({
          runtime: {
            language: 'other',
            startCommand: 'java -jar app.jar',
            testCommand: 'mvn test',
            envFile: '.env.sandbox',
          },
          dependencyManifests: [{ ecosystem: 'maven', lockfilePath: 'pom.xml' }],
        }),
        graph: null,
      },
    );
    expect(ungraphableResult.reachabilityTier).toBe('ungraphable_prod_dep');
    expect(ungraphableResult.systemImpactLevel).toBe('MEDIUM');
    expect(ungraphableResult.systemImpactScore).toBe(48);
    expect(ungraphableResult.shouldOpenIncident).toBe(true);
  });

  it('elevates LOW/MEDIUM Radar 2 patterns via scoreStructuralTargetSensitivity on unauthenticated stateful targets', () => {
    const graph: SecurityCodeGraph = {
      artifact: {
        targetId: 'billing-service',
        auditScope: 'full_service',
        stats: {
          files: 2,
          symbols: 3,
          entrypoints: 2,
          sinks: 1,
          attackPaths: 2,
          sharedStateContentions: 1,
        },
        godNodes: [],
        attackPaths: [
          {
            entrypoint: 'POST /checkout',
            sink: 'SINK_DB_QUERY:db.run',
            sinkCategory: 'SINK_DB_QUERY',
            guards: [],
            sharedStateWith: ['POST /refund'],
            filesInPath: ['src/checkout.ts'],
            txScoped: false,
            ioEffects: ['DB_READ', 'DB_WRITE'],
          },
          {
            entrypoint: 'GET /status',
            sink: '',
            guards: ['requireAuth'],
            sharedStateWith: [],
            filesInPath: ['src/status.ts'],
          },
        ],
        sharedStateContention: [],
        surprisingConnections: [],
        diffBlastRadiusFiles: [],
      },
      nodes: [
        {
          id: 'entry:checkout',
          label: 'POST /checkout',
          kind: 'entry_http',
          sourceFile: 'src/checkout.ts',
          line: 10,
          metadata: { txScoped: false, hasAwaitBetweenReadAndWrite: true, ioEffects: ['DB_WRITE'] },
        },
        {
          id: 'entry:status',
          label: 'GET /status',
          kind: 'entry_http',
          sourceFile: 'src/status.ts',
          line: 5,
        },
        { id: 'mw:auth', label: 'requireAuth', kind: 'middleware', sourceFile: 'src/status.ts', line: 1 },
      ],
      edges: [
        { source: 'entry:status', target: 'mw:auth', relation: 'guarded_by', confidence: 'EXTRACTED' },
      ],
      externalCalls: [],
    };

    const elevated = scoreStructuralTargetSensitivity({
      graph,
      candidateFiles: ['src/checkout.ts'],
      entrypoints: [{ methodOrAction: 'POST /checkout', location: 'src/checkout.ts:10' }],
      crossServiceTrustGapCount: 1,
      recentGatewayRequests: 10,
      baseSeverity: 'MEDIUM',
    });
    expect(elevated.hasUnauthenticatedEntrypoint).toBe(true);
    expect(elevated.systemImpactLevel).toBe('CRITICAL');
    expect(elevated.systemImpactScore).toBeGreaterThanOrEqual(80);

    const guarded = scoreStructuralTargetSensitivity({
      graph,
      candidateFiles: ['src/status.ts'],
      entrypoints: [{ methodOrAction: 'GET /status', location: 'src/status.ts:5' }],
      baseSeverity: 'MEDIUM',
    });
    expect(guarded.hasUnauthenticatedEntrypoint).toBe(false);
    expect(guarded.systemImpactScore).toBeLessThan(elevated.systemImpactScore);
    expect(guarded.systemImpactLevel).toBe('MEDIUM');
  });
});
