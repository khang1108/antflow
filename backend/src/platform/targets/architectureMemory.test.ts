import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildSecurityCodeGraph } from '../../engine/code-graph';
import type { ThreatModelArtifact } from '../../contracts/types';
import { createSecretRedactor } from '../../engine/guardrails/secretRedactor';
import { applyScratchpadPatch, createEmptyScratchpad } from '../../workforce/harness/agentHarness';
import {
  createTargetArchitectureProfileStore,
  renderArchitectureMemoryBlock,
  synthesizeTargetArchitectureProfile,
  type TargetArchitectureProfile,
} from './architectureMemory';

function makeProfile(overrides: Partial<TargetArchitectureProfile> = {}): TargetArchitectureProfile {
  return {
    schemaVersion: '1.0',
    orgId: 'org_a',
    targetId: 'finledger-pay',
    commitSha: '1111111aaaaaaa',
    synthesizedAt: '2026-11-28T00:00:00.000Z',
    detectedStack: {
      language: 'node_ts',
      frameworks: ['express'],
    },
    authMechanism: ['requireAuth'],
    principalSource: ['requireAuth (src/middleware/auth.ts:1)'],
    ormAndTxIdiom: ['state_store:walletStore'],
    trustBoundaries: ['public-internet'],
    entryConventions: ['entrypoints: 2 total (2 http, 0 bridge, 0 ai_tool); 1 guarded, 1 unguarded'],
    verifiedNotes: ['Org A verified note'],
    ...overrides,
  };
}

function collectFilesRecursively(rootDir: string): string[] {
  const found: string[] = [];
  const walk = (currentDir: string): void => {
    for (const dirent of readdirSync(currentDir, { withFileTypes: true })) {
      const fullPath = path.join(currentDir, dirent.name);
      if (dirent.isDirectory()) {
        walk(fullPath);
      } else if (dirent.isFile()) {
        found.push(fullPath);
      }
    }
  };
  walk(rootDir);
  return found;
}

describe('REQ-V70-2A: TargetArchitectureProfileStore & Structural Memory Synthesis', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it('strictly isolates (orgId, targetId, commitSha) across tenants, commits, and per-org LRU eviction', () => {
    const persistRootDir = mkdtempSync(path.join(tmpdir(), 'antflow-arch-mem-iso-'));
    tempDirs.push(persistRootDir);

    const store = createTargetArchitectureProfileStore({ persistRootDir });
    const sharedTarget = 'finledger-pay';
    const sharedSha = 'abcdef1234567890';

    store.put(
      makeProfile({
        orgId: 'org_a',
        targetId: sharedTarget,
        commitSha: sharedSha,
        verifiedNotes: ['Org A exclusive architecture note'],
      }),
    );
    store.put(
      makeProfile({
        orgId: 'org_b',
        targetId: sharedTarget,
        commitSha: sharedSha,
        verifiedNotes: ['Org B exclusive architecture note'],
      }),
    );

    // Tenant isolation on get, getLatestForTarget, and listByOrg
    expect(
      store.get({ orgId: 'org_a', targetId: sharedTarget, commitSha: sharedSha })?.verifiedNotes,
    ).toEqual(['Org A exclusive architecture note']);
    expect(
      store.get({ orgId: 'org_b', targetId: sharedTarget, commitSha: sharedSha })?.verifiedNotes,
    ).toEqual(['Org B exclusive architecture note']);

    expect(store.getLatestForTarget({ orgId: 'org_a', targetId: sharedTarget })?.orgId).toBe(
      'org_a',
    );
    expect(store.getLatestForTarget({ orgId: 'org_b', targetId: sharedTarget })?.orgId).toBe(
      'org_b',
    );
    expect(store.listByOrg('org_a').map((p) => p.verifiedNotes[0])).toEqual([
      'Org A exclusive architecture note',
    ]);
    expect(store.listByOrg('org_b').map((p) => p.verifiedNotes[0])).toEqual([
      'Org B exclusive architecture note',
    ]);

    // commitSha isolation (sha_1 vs sha_2) and getLatestForTarget ordering
    store.put(
      makeProfile({
        orgId: 'org_a',
        targetId: sharedTarget,
        commitSha: 'sha_1',
        synthesizedAt: '2026-11-28T01:00:00.000Z',
        verifiedNotes: ['Commit sha_1 note'],
      }),
    );
    store.put(
      makeProfile({
        orgId: 'org_a',
        targetId: sharedTarget,
        commitSha: 'sha_2',
        synthesizedAt: '2026-11-28T02:00:00.000Z',
        verifiedNotes: ['Commit sha_2 note'],
      }),
    );

    expect(
      store.get({ orgId: 'org_a', targetId: sharedTarget, commitSha: 'sha_1' })?.verifiedNotes,
    ).toEqual(['Commit sha_1 note']);
    expect(
      store.get({ orgId: 'org_a', targetId: sharedTarget, commitSha: 'sha_2' })?.verifiedNotes,
    ).toEqual(['Commit sha_2 note']);
    expect(store.getLatestForTarget({ orgId: 'org_a', targetId: sharedTarget })?.commitSha).toBe(
      'sha_2',
    );

    // Deleting org_a's target profiles never touches org_b's profile
    const deletedCount = store.deleteForTarget({ orgId: 'org_a', targetId: sharedTarget });
    expect(deletedCount).toBe(3);
    expect(store.get({ orgId: 'org_a', targetId: sharedTarget, commitSha: sharedSha })).toBeNull();
    expect(store.listByOrg('org_a')).toEqual([]);
    expect(
      store.get({ orgId: 'org_b', targetId: sharedTarget, commitSha: sharedSha })?.verifiedNotes,
    ).toEqual(['Org B exclusive architecture note']);

    // Per-org LRU isolation: maxProfilesPerOrg = 3
    const lruStore = createTargetArchitectureProfileStore({ maxProfilesPerOrg: 3 });
    lruStore.put(
      makeProfile({
        orgId: 'org_a',
        targetId: 'svc-alpha',
        commitSha: 'sha_org_a_only',
        verifiedNotes: ['Org A surviving profile'],
      }),
    );
    for (let idx = 1; idx <= 5; idx += 1) {
      lruStore.put(
        makeProfile({
          orgId: 'org_b',
          targetId: `svc-b-${idx}`,
          commitSha: `sha_b_${idx}`,
          verifiedNotes: [`Org B profile ${idx}`],
        }),
      );
    }

    const orgBProfiles = lruStore.listByOrg('org_b');
    expect(orgBProfiles).toHaveLength(3);
    expect(orgBProfiles.map((p) => p.commitSha)).toEqual(['sha_b_3', 'sha_b_4', 'sha_b_5']);
    expect(lruStore.get({ orgId: 'org_b', targetId: 'svc-b-1', commitSha: 'sha_b_1' })).toBeNull();
    expect(lruStore.get({ orgId: 'org_b', targetId: 'svc-b-2', commitSha: 'sha_b_2' })).toBeNull();

    // Org A's profile remains 100% intact despite Org B overflowing its LRU quota
    expect(
      lruStore.get({ orgId: 'org_a', targetId: 'svc-alpha', commitSha: 'sha_org_a_only' })
        ?.verifiedNotes,
    ).toEqual(['Org A surviving profile']);
    expect(lruStore.listByOrg('org_a')).toHaveLength(1);
  });

  it('persists secret-scrubbed profiles inside SHA-256 contained paths, reloads across instances, and rejects tampered JSON', () => {
    const outerDir = mkdtempSync(path.join(tmpdir(), 'antflow-arch-disk-outer-'));
    tempDirs.push(outerDir);
    const persistRootDir = path.join(outerDir, 'profiles');

    const awsSecret = 'AKIAIOSFODNN7EXAMPLE';
    const githubSecret = 'ghp_1234567890abcdefghijklmnopqrstuv';
    const bearerSecret = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJlMTIzNDU2';
    const customSecret = 'CUSTOM_ORG_VAULT_KEY_998877';
    const redactor = createSecretRedactor([customSecret]);

    const writerStore = createTargetArchitectureProfileStore({ persistRootDir, redactor });
    writerStore.put(
      makeProfile({
        orgId: 'org_disk',
        targetId: 'vault-service',
        commitSha: 'deadbeef99',
        authMechanism: [`Authorization: Bearer ${bearerSecret}`],
        verifiedNotes: [
          `AWS=${awsSecret}`,
          `GH=${githubSecret}`,
          `CUSTOM=${customSecret}`,
        ],
      }),
    );

    // Adversarial IDs with path traversal & dot-env names stay strictly inside persistRootDir
    writerStore.put(
      makeProfile({
        orgId: '../escape-org',
        targetId: '../../.env.local',
        commitSha: '../.git/config',
        verifiedNotes: ['Contained adversarial key'],
      }),
    );

    // Ensure nothing escaped into outerDir outside persistRootDir
    expect(readdirSync(outerDir)).toEqual(['profiles']);

    const persistedFiles = collectFilesRecursively(persistRootDir);
    expect(persistedFiles).toHaveLength(2);

    for (const filePath of persistedFiles) {
      const rel = path.relative(persistRootDir, filePath).replaceAll(path.sep, '/');
      expect(rel).toMatch(/^[0-9a-f]{24}\/[0-9a-f]{24}\/[0-9a-f]{24}\.json$/);
      const rawDiskContent = readFileSync(filePath, 'utf-8');
      expect(rawDiskContent).not.toContain(awsSecret);
      expect(rawDiskContent).not.toContain(githubSecret);
      expect(rawDiskContent).not.toContain(bearerSecret);
      expect(rawDiskContent).not.toContain(customSecret);
    }

    // Fresh store reloads both normal and adversarial-keyed profiles cleanly from disk
    const readerStore = createTargetArchitectureProfileStore({ persistRootDir, redactor });
    const reloaded = readerStore.get({
      orgId: 'org_disk',
      targetId: 'vault-service',
      commitSha: 'deadbeef99',
    });
    expect(reloaded).not.toBeNull();
    expect(reloaded?.verifiedNotes.join(' ')).toContain('[REDACTED');
    expect(JSON.stringify(reloaded)).not.toContain(awsSecret);
    expect(JSON.stringify(reloaded)).not.toContain(githubSecret);
    expect(JSON.stringify(reloaded)).not.toContain(bearerSecret);
    expect(JSON.stringify(reloaded)).not.toContain(customSecret);

    const reloadedAdversarial = readerStore.get({
      orgId: '../escape-org',
      targetId: '../../.env.local',
      commitSha: '../.git/config',
    });
    expect(reloadedAdversarial?.verifiedNotes).toEqual(['Contained adversarial key']);

    // Tamper rejection: mutating orgId, targetId, or commitSha on disk returns null
    const vaultJsonFile = persistedFiles.find((filePath) =>
      readFileSync(filePath, 'utf-8').includes('"vault-service"'),
    );
    expect(vaultJsonFile).toBeDefined();
    const originalParsed = JSON.parse(
      readFileSync(vaultJsonFile!, 'utf-8'),
    ) as TargetArchitectureProfile;

    // 1. Tamper orgId
    writeFileSync(
      vaultJsonFile!,
      JSON.stringify({ ...originalParsed, orgId: 'org_hijacked' }, null, 2),
      'utf-8',
    );
    expect(
      createTargetArchitectureProfileStore({ persistRootDir, redactor }).get({
        orgId: 'org_disk',
        targetId: 'vault-service',
        commitSha: 'deadbeef99',
      }),
    ).toBeNull();

    // 2. Tamper targetId
    writeFileSync(
      vaultJsonFile!,
      JSON.stringify({ ...originalParsed, targetId: 'other-service' }, null, 2),
      'utf-8',
    );
    expect(
      createTargetArchitectureProfileStore({ persistRootDir, redactor }).get({
        orgId: 'org_disk',
        targetId: 'vault-service',
        commitSha: 'deadbeef99',
      }),
    ).toBeNull();

    // 3. Tamper commitSha
    writeFileSync(
      vaultJsonFile!,
      JSON.stringify({ ...originalParsed, commitSha: 'tampered_sha' }, null, 2),
      'utf-8',
    );
    expect(
      createTargetArchitectureProfileStore({ persistRootDir, redactor }).get({
        orgId: 'org_disk',
        targetId: 'vault-service',
        commitSha: 'deadbeef99',
      }),
    ).toBeNull();
  });

  it('synthesizes structural stack, guards, stores, channels & notes and wraps renderArchitectureMemoryBlock in untrusted tags', () => {
    const repoDir = mkdtempSync(path.join(tmpdir(), 'antflow-arch-synth-'));
    tempDirs.push(repoDir);
    mkdirSync(path.join(repoDir, 'src'), { recursive: true });

    writeFileSync(
      path.join(repoDir, 'src', 'auth.ts'),
      [
        "import jwt from 'jsonwebtoken';",
        'export function requireSession(req: Record<string, unknown>, _res: unknown, next: () => void) {',
        "  jwt.verify(String(req.token ?? ''), 'pub');",
        '  next();',
        '}',
      ].join('\n'),
      'utf-8',
    );

    writeFileSync(
      path.join(repoDir, 'src', 'app.ts'),
      [
        "import express from 'express';",
        "import { drizzle } from 'drizzle-orm';",
        "import { requireSession } from './auth';",
        'const walletStore = { balances: new Map<string, number>(), debit(id: string, amt: number) { this.balances.set(id, amt); }, credit(id: string, amt: number) { this.balances.set(id, amt); } };',
        'const producer = { send(_msg: { topic: string }) {} };',
        'export function createServer(client: unknown) {',
        '  const app = express();',
        '  const db = drizzle(client);',
        "  app.post('/api/wallets/withdraw', requireSession, (req, res) => {",
        "    walletStore.debit('u1', 10);",
        "    producer.send({ topic: 'ledger.settlements' });",
        "    db.execute('SELECT 1');",
        '    res.json({ ok: true });',
        '  });',
        "  app.post('/api/wallets/refund', (req, res) => {",
        "    walletStore.credit('u1', 10);",
        '    res.json({ ok: true });',
        '  });',
        '  return app;',
        '}',
      ].join('\n'),
      'utf-8',
    );

    const codeGraph = buildSecurityCodeGraph({
      workspaceRoot: repoDir,
      targetId: 'finledger-pay',
      auditScope: 'full_service',
    });

    const threatModel: ThreatModelArtifact = {
      artifactVersion: '1.0',
      targetId: 'finledger-pay',
      detectedStack: {
        language: 'node_ts',
        framework: 'express',
        runtimeSupport: 'supported',
        hasPackageTests: true,
      },
      entrypoints: [
        { kind: 'http_route', methodOrAction: 'POST /api/wallets/withdraw', location: 'src/app.ts:9' },
      ],
      trustBoundaries: ['external-http-ingress'],
      hypotheses: [],
    };

    const rawSecret = 'sk-ant-api03-synthsecretvalue999999';
    const redactor = createSecretRedactor();
    const scratchpad = applyScratchpadPatch(
      createEmptyScratchpad(),
      {
        verifiedGuards: ['POST /api/wallets/withdraw guarded by requireSession'],
        ruledOutPaths: ['GET /health static check'],
        notes: [`Observed key ${rawSecret} in config comment`],
      },
      3,
      redactor,
    ).next;

    const synthesized = synthesizeTargetArchitectureProfile({
      orgId: 'org_synth',
      targetId: 'finledger-pay',
      commitSha: 'cafebabe1234',
      codeGraph,
      threatModel,
      scratchpad,
      redactor,
      synthesizedAt: '2026-11-28T03:00:00.000Z',
    });

    expect(synthesized.detectedStack.language).toBe('node_ts');
    expect(synthesized.detectedStack.frameworks).toContain('express');
    expect(synthesized.authMechanism).toEqual(
      expect.arrayContaining([
        'requireSession',
        'POST /api/wallets/withdraw guarded by requireSession',
      ]),
    );
    expect(synthesized.authMechanism.some((item) => item.includes('SINK_AUTH_VERIFY'))).toBe(true);
    expect(synthesized.ormAndTxIdiom).toEqual(
      expect.arrayContaining(['state_store:walletStore', 'pkg:drizzle-orm']),
    );
    expect(synthesized.ormAndTxIdiom.some((item) => item.includes('writers with atomic/tx hint'))).toBe(
      true,
    );
    expect(synthesized.trustBoundaries).toEqual(
      expect.arrayContaining(['external-http-ingress', 'kafka:ledger.settlements']),
    );
    expect(synthesized.entryConventions.some((c) => c.includes('2 total'))).toBe(true);
    expect(synthesized.entryConventions).toContain('route_prefix:/api/wallets (2)');
    expect(synthesized.verifiedNotes.some((n) => n.includes('ruled_out: GET /health static check'))).toBe(
      true,
    );
    expect(JSON.stringify(synthesized)).not.toContain(rawSecret);

    // Verify renderArchitectureMemoryBlock wraps untrusted boundary tags and scrubs any raw secret passed directly
    const unredactedClone: TargetArchitectureProfile = {
      ...synthesized,
      verifiedNotes: [`Injected raw secret ${rawSecret}`],
    };
    const rendered = renderArchitectureMemoryBlock(unredactedClone, redactor);
    expect(rendered).toContain('[TARGET ARCHITECTURE MEMORY]');
    expect(rendered).toContain('<architecture_memory>');
    expect(rendered).toContain('</architecture_memory>');
    expect(rendered).toContain('[/TARGET ARCHITECTURE MEMORY]');
    expect(rendered).not.toContain(rawSecret);
    expect(rendered).toContain('[REDACTED_API_KEY]');
  });
});
