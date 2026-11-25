import { describe, expect, it } from 'vitest';
import {
  assessChange,
  classifyChange,
  decideAutonomyLevel,
  DEFAULT_PROTECTED_PATHS,
  type AutonomyPolicyView,
  type DiffFile,
} from './changeClassifier';

const NOW = '2026-11-23T10:00:00.000Z';
const MANIFEST = { statePaths: ['src/store.ts'] };
const MANIFEST_WITH_DEPLOYMENT = { ...MANIFEST, deployment: { adapter: 'local_docker' } };

const POLICY: AutonomyPolicyView = {
  policyId: 'ap_1',
  level2Enabled: true,
  effectiveFrom: '2026-11-01T00:00:00.000Z',
  expiresAt: '2026-12-01T00:00:00.000Z',
  revokedAt: null,
  protectedPaths: [],
};

function patch(removed: string[], added: string[]): string {
  return [
    `@@ -1,${removed.length + 1} +1,${added.length + 1} @@`,
    ' const context = true;',
    ...removed.map((line) => `-${line}`),
    ...added.map((line) => `+${line}`),
  ].join('\n');
}

function source(path: string, added: string[], removed: string[] = [], status: DiffFile['status'] = 'M'): DiffFile {
  return { path, status, mode: '100644', oldMode: status === 'A' ? '000000' : '100644', binary: false, patch: patch(removed, added) };
}

function json(path: string, before: unknown, after: unknown): DiffFile {
  return {
    path,
    status: 'M',
    mode: '100644',
    oldMode: '100644',
    binary: false,
    patch: patch(['(json before)'], ['(json after)']),
    before: JSON.stringify(before, null, 2),
    after: JSON.stringify(after, null, 2),
  };
}

const PKG_BEFORE = { name: 'app', version: '1.0.0', scripts: { start: 'node dist/server.js' }, dependencies: { lodash: '4.17.20', express: '^4.19.2' } };
const PKG_AFTER = { ...PKG_BEFORE, dependencies: { lodash: '4.17.21', express: '^4.19.2' } };

function lock(lodash: { version: string; resolved: string; integrity: string }, extra: Record<string, unknown> = {}): unknown {
  return {
    name: 'app',
    version: '1.0.0',
    lockfileVersion: 3,
    requires: true,
    packages: {
      '': { name: 'app', version: '1.0.0', dependencies: { lodash: lodash.version, express: '^4.19.2' } },
      'node_modules/express': { version: '4.19.2', resolved: 'https://registry.npmjs.org/express/-/express-4.19.2.tgz', integrity: 'sha512-express' },
      'node_modules/lodash': { ...lodash, license: 'MIT' },
      ...extra,
    },
  };
}

const LOCK_BEFORE = lock({ version: '4.17.20', resolved: 'https://registry.npmjs.org/lodash/-/lodash-4.17.20.tgz', integrity: 'sha512-old' });
const LOCK_AFTER = lock({ version: '4.17.21', resolved: 'https://registry.npmjs.org/lodash/-/lodash-4.17.21.tgz', integrity: 'sha512-new' });

function classify(files: DiffFile[], advisoryPackage: string | null = 'lodash') {
  return classifyChange({ files, manifest: MANIFEST, advisoryPackage, protectedPaths: DEFAULT_PROTECTED_PATHS });
}

describe('T-2: ChangeClassifier fails closed (spec §3.7, AC-08)', () => {
  describe('§3.7 example table', () => {
    const level = (files: DiffFile[]) => {
      const { changeClass } = classify(files);
      return {
        changeClass,
        level: decideAutonomyLevel({ verified: true, changeClass, policy: POLICY, manifest: MANIFEST_WITH_DEPLOYMENT, nowIso: NOW }).level,
      };
    };

    it('lodash 4.17.20 -> 4.17.21 is stateless -> level 2', () => {
      expect(level([json('package.json', PKG_BEFORE, PKG_AFTER), json('package-lock.json', LOCK_BEFORE, LOCK_AFTER)])).toEqual({
        changeClass: 'stateless',
        level: 2,
      });
    });

    it('an input check in src/routes/profile.ts is stateless -> level 2', () => {
      const files = [
        source('src/routes/profile.ts', [
          "  if (typeof body.displayName !== 'string' || body.displayName.length > 80) {",
          "    return reply.code(400).send({ error: 'invalid displayName' });",
          '  }',
        ]),
      ];
      expect(level(files)).toEqual({ changeClass: 'stateless', level: 2 });
    });

    it('editing src/ledger/transfer.ts hits protectedPaths -> level 3', () => {
      const files = [source('src/ledger/transfer.ts', ['  if (amount <= 0) throw new Error("invalid amount");'])];
      expect(level(files)).toEqual({ changeClass: 'stateful', level: 3 });
      expect(classify(files).reasons.join(' ')).toMatch(/protectedPaths/);
    });

    it('adding a column to the accounts table is stateful -> level 3', () => {
      const files = [
        source('migrations/0007_accounts_nickname.sql', ['ALTER TABLE accounts ADD COLUMN nickname TEXT;'], [], 'A'),
        source('src/routes/accounts.ts', ['  nickname: row.nickname,']),
      ];
      expect(level(files)).toEqual({ changeClass: 'stateful', level: 3 });
    });

    it('adding a new package to package.json matches no rule -> level 3', () => {
      const after = { ...PKG_BEFORE, dependencies: { ...PKG_BEFORE.dependencies, 'left-pad': '^1.3.0' } };
      expect(level([json('package.json', PKG_BEFORE, after)])).toEqual({ changeClass: 'stateful', level: 3 });
    });
  });

  it('a lockfile change outside version/resolved/integrity is stateful', () => {
    const withScript = lock(
      { version: '4.17.21', resolved: 'https://registry.npmjs.org/lodash/-/lodash-4.17.21.tgz', integrity: 'sha512-new' },
    ) as { packages: Record<string, Record<string, unknown>> };
    withScript.packages['node_modules/lodash']!.hasInstallScript = true;
    expect(classify([json('package-lock.json', LOCK_BEFORE, withScript)]).changeClass).toBe('stateful');

    const otherPackage = lock(
      { version: '4.17.20', resolved: 'https://registry.npmjs.org/lodash/-/lodash-4.17.20.tgz', integrity: 'sha512-old' },
    ) as { packages: Record<string, Record<string, unknown>> };
    otherPackage.packages['node_modules/express']!.version = '4.19.3';
    expect(classify([json('package-lock.json', LOCK_BEFORE, otherPackage)]).changeClass).toBe('stateful');

    const added = lock(
      { version: '4.17.21', resolved: 'https://registry.npmjs.org/lodash/-/lodash-4.17.21.tgz', integrity: 'sha512-new' },
      { 'node_modules/evil': { version: '1.0.0', resolved: 'https://registry.npmjs.org/evil/-/evil-1.0.0.tgz', integrity: 'sha512-evil' } },
    );
    expect(classify([json('package-lock.json', LOCK_BEFORE, added)]).changeClass).toBe('stateful');

    // The lodash bump itself is only stateless for the advisory package.
    expect(classify([json('package-lock.json', LOCK_BEFORE, LOCK_AFTER)], 'express').changeClass).toBe('stateful');
    expect(classify([json('package-lock.json', LOCK_BEFORE, LOCK_AFTER)], null).changeClass).toBe('stateful');
    // Unparseable lockfile content fails closed.
    expect(classify([{ ...json('package-lock.json', LOCK_BEFORE, LOCK_AFTER), after: '{ not json' }]).changeClass).toBe('stateful');
    // package.json install scripts are not a version field.
    const scripted = { ...PKG_AFTER, scripts: { ...PKG_AFTER.scripts, postinstall: 'node steal.js' } };
    expect(classify([json('package.json', PKG_BEFORE, scripted)]).changeClass).toBe('stateful');
  });

  it('a file matching statePaths or protectedPaths is stateful', () => {
    const benign = ['  const trimmed = value.trim();'];
    expect(classify([source('src/store.ts', benign)]).changeClass).toBe('stateful');
    expect(classify([source('src/store.ts', benign)]).reasons.join(' ')).toMatch(/statePaths/);
    for (const protectedPath of ['src/auth/session.ts', 'src/transfer/limits.ts', 'migrations/0001_init.ts', '.env.production']) {
      expect(classify([source(protectedPath, benign)]).changeClass).toBe('stateful');
    }
    // A caller-provided protectedPaths list is honoured.
    expect(
      classifyChange({
        files: [source('src/routes/profile.ts', benign)],
        manifest: MANIFEST,
        advisoryPackage: null,
        protectedPaths: ['src/routes/**'],
      }).changeClass,
    ).toBe('stateful');
  });

  it('a rename, delete, copy, type change, unknown status or binary file is stateful', () => {
    const benign = ['  return true;'];
    expect(classify([{ ...source('src/routes/profile.ts', benign), status: 'R', oldPath: 'src/routes/old.ts' }]).changeClass).toBe('stateful');
    expect(classify([source('src/routes/profile.ts', [], ['  return true;'], 'D')]).changeClass).toBe('stateful');
    expect(classify([{ ...source('src/routes/profile.ts', benign), status: 'C' }]).changeClass).toBe('stateful');
    expect(classify([{ ...source('src/routes/profile.ts', benign), status: 'T' }]).changeClass).toBe('stateful');
    expect(classify([{ ...source('src/routes/profile.ts', benign), status: 'X' }]).changeClass).toBe('stateful');
    expect(classify([{ path: 'src/assets/logo.png', status: 'M', mode: '100644', oldMode: '100644', binary: true, patch: '' }]).changeClass).toBe('stateful');
    expect(classify([{ ...source('src/routes/profile.ts', benign), binary: true }]).changeClass).toBe('stateful');
  });

  it('a .ts diff containing ALTER TABLE (or another data marker) is stateful', () => {
    expect(classify([source('src/routes/profile.ts', ["  db.exec('ALTER TABLE accounts ADD COLUMN nickname TEXT');"])]).changeClass).toBe('stateful');
    expect(classify([source('src/routes/profile.ts', ["  db.exec('create table audit (id text)');"])]).changeClass).toBe('stateful');
    expect(classify([source('src/routes/profile.ts', ["export const notes = sqliteTable('notes', {});"])]).changeClass).toBe('stateful');
    // Removed lines count as changed lines too.
    expect(classify([source('src/routes/profile.ts', ['  return 1;'], ["  db.exec('ALTER TABLE accounts DROP COLUMN x');"])]).changeClass).toBe('stateful');
  });

  it('fails closed on an empty diff, an unknown file type, a source file outside the source dir, or an empty hunk', () => {
    expect(classify([]).changeClass).toBe('stateful');
    expect(classify([source('src/config/limits.yaml', ['max: 10'])]).changeClass).toBe('stateful');
    expect(classify([source('scripts/fix.ts', ['  return true;'])]).changeClass).toBe('stateful');
    expect(classify([{ path: 'src/routes/profile.ts', status: 'M', mode: '100644', oldMode: '100644', binary: false, patch: '' }]).changeClass).toBe('stateful');
    // One failing file makes the whole patch stateful.
    expect(
      classify([source('src/routes/profile.ts', ['  return true;']), source('src/store.ts', ['  return true;'])]).changeClass,
    ).toBe('stateful');
  });

  it("Blue's declared changeKind never changes the result (mismatch only adds a warning)", () => {
    const statefulFiles = [source('src/store.ts', ['  balance += amount;'])];
    const statelessFiles = [source('src/routes/profile.ts', ['  if (!body) return reply.code(400).send();'])];
    const base = { manifest: MANIFEST_WITH_DEPLOYMENT, advisoryPackage: 'lodash', protectedPaths: DEFAULT_PROTECTED_PATHS, verified: true, policy: POLICY, nowIso: NOW };

    for (const declaredChangeKind of ['stateless', 'stateful', null] as const) {
      const stateful = assessChange({ ...base, files: statefulFiles, declaredChangeKind });
      expect(stateful.changeClass).toBe('stateful');
      expect(stateful.autonomyLevel).toBe(3);
      const stateless = assessChange({ ...base, files: statelessFiles, declaredChangeKind });
      expect(stateless.changeClass).toBe('stateless');
      expect(stateless.autonomyLevel).toBe(2);
    }
    expect(assessChange({ ...base, files: statefulFiles, declaredChangeKind: 'stateless' }).warnings.join(' ')).toMatch(/changeKind/);
    expect(assessChange({ ...base, files: statefulFiles, declaredChangeKind: 'stateful' }).warnings).toEqual([]);
  });
});

describe('T-2 (fix round 1): classifier evasions are closed', () => {
  const benign = ['  const trimmed = value.trim();'];
  const FIX = source('src/routes/profile.ts', ['  if (!body) return reply.code(400).send();']);

  it('a dot segment anywhere in the path is stateful (globs do not cross dot dirs)', () => {
    expect(classify([source('src/.x/migrations/001.ts', benign)]).changeClass).toBe('stateful');
    expect(classify([source('src/.x/db/a.ts', benign)]).changeClass).toBe('stateful');
    expect(classify([source('src/.hidden.ts', benign)]).changeClass).toBe('stateful');
  });

  it('data, query, storage and file writes in changed lines are stateful (incl. split statements)', () => {
    const writes = [
      ["  db.prepare('select 1').get();"],
      ['  await prisma.account.update({ where: { id }, data });'],
      ['  await repo.save(entity);'],
      ["  db.run('x');"],
      ['  await redis.set(key, value);'],
      ['  await accounts.insertOne(doc);'],
      ["  fs.writeFileSync('/data/x.json', body);"],
      ["  await rm('/data/x', { force: true });"],
      ['  const q = `alter table accounts add c int`;'],
      ["  const q = 'DELETE", "    FROM accounts';"],
    ];
    for (const lines of writes) {
      expect(classify([source('src/routes/profile.ts', lines)]).changeClass, lines.join(' / ')).toBe('stateful');
    }
  });

  it('statePaths/protectedPaths match case-insensitively', () => {
    expect(classify([source('src/Ledger/transfer.ts', benign)]).changeClass).toBe('stateful');
    expect(classify([source('src/STORE.ts', benign)]).changeClass).toBe('stateful');
  });

  it('a non-regular file mode (symlink, submodule, missing) is stateful', () => {
    for (const mode of ['120000', '160000', '']) {
      expect(classify([{ ...source('src/routes/profile.ts', benign), mode }]).changeClass, mode).toBe('stateful');
    }
    expect(classify([{ ...source('src/routes/profile.ts', benign), oldMode: '120000' }]).changeClass).toBe('stateful');
  });

  it('the advisory range in package.json must stay a plain semver range', () => {
    for (const range of ['github:lodash/lodash#4.17.21', 'file:../lodash', 'https://x.test/lodash.tgz', 'link:../lodash', 'workspace:*', 'git+ssh://git@github.com/lodash/lodash.git', 'npm:lodash-fork@4.17.21', 'latest']) {
      const after = { ...PKG_BEFORE, dependencies: { ...PKG_BEFORE.dependencies, lodash: range } };
      expect(classify([json('package.json', PKG_BEFORE, after)]).changeClass, range).toBe('stateful');
    }
    for (const range of ['^4.17.21', '~4.17.21', '4.17.21', '>=4.17.21 <5']) {
      const after = { ...PKG_BEFORE, dependencies: { ...PKG_BEFORE.dependencies, lodash: range } };
      expect(classify([json('package.json', PKG_BEFORE, after)]).changeClass, range).toBe('stateless');
    }
  });

  it('neutral added test files: ignored for the class, but never enough on their own', () => {
    const neutral = source('tests/profile.test.ts', ["  expect(res.statusCode).toBe(400);"], [], 'A');
    expect(classify([neutral]).changeClass).toBe('stateful');
    expect(classify([FIX, neutral]).changeClass).toBe('stateless');
    expect(classify([FIX, source('tests/x.test.ts', ["  db.exec('ALTER TABLE accounts ADD COLUMN x');"], [], 'A')]).changeClass).toBe('stateful');
    // Under src/ a test file is judged as source, never as neutral.
    expect(classify([source('src/foo.test.ts', benign, [], 'A')]).reasons.join(' ')).not.toMatch(/neutral|test file/);
    // Modified (not added) or executable test files are not neutral.
    expect(classify([FIX, source('tests/profile.test.ts', benign)]).changeClass).toBe('stateful');
    expect(classify([FIX, { ...source('tests/x.test.ts', benign, [], 'A'), mode: '100755' }]).changeClass).toBe('stateful');
  });
});

describe('T-3: decideAutonomyLevel', () => {
  const ok = { verified: true, changeClass: 'stateless' as const, policy: POLICY, manifest: MANIFEST_WITH_DEPLOYMENT, nowIso: NOW };

  it('level 2 only when verified + stateless + active level2Enabled policy + deployment block', () => {
    expect(decideAutonomyLevel(ok).level).toBe(2);
  });

  it('any missing condition falls back to level 3 with a reason', () => {
    const cases = [
      { ...ok, verified: false },
      { ...ok, changeClass: 'stateful' as const },
      { ...ok, changeClass: null },
      { ...ok, policy: null },
      { ...ok, policy: { ...POLICY, level2Enabled: false } },
      { ...ok, policy: { ...POLICY, effectiveFrom: '2026-11-24T00:00:00.000Z' } },
      { ...ok, policy: { ...POLICY, expiresAt: '2026-11-23T09:59:59.000Z' } },
      { ...ok, policy: { ...POLICY, expiresAt: NOW } },
      { ...ok, policy: { ...POLICY, revokedAt: '2026-11-20T00:00:00.000Z' } },
      { ...ok, policy: { ...POLICY, expiresAt: 'not-a-date' } },
      { ...ok, manifest: MANIFEST },
      { ...ok, manifest: { ...MANIFEST, deployment: null } },
      { ...ok, nowIso: 'garbage' },
    ];
    for (const input of cases) {
      const decision = decideAutonomyLevel(input);
      expect(decision.level).toBe(3);
      expect(decision.reason.length).toBeGreaterThan(0);
    }
    expect(decideAutonomyLevel({ ...ok, policy: null }).reason).toMatch(/policy/i);
    expect(decideAutonomyLevel({ ...ok, manifest: MANIFEST }).reason).toMatch(/deployment/);
    expect(decideAutonomyLevel({ ...ok, verified: false }).reason).toMatch(/verified/);
  });

  it('supports configurable manifest.sourceRoots (FastAPI app/ & monorepos) while rejecting wildcard root "."', () => {
    const fastApiManifest = { statePaths: ['app/db.py'], sourceRoots: ['app'] };
    const monorepoManifest = { statePaths: [], sourceRoots: ['packages/api/src', 'packages/shared/src'] };
    const wildcardManifest = { statePaths: [], sourceRoots: ['.'] };

    expect(
      classifyChange({
        files: [source('app/routes/vault.py', ['    if not payload: raise ValueError("bad")'])],
        manifest: fastApiManifest,
        advisoryPackage: null,
        protectedPaths: DEFAULT_PROTECTED_PATHS,
      }).changeClass,
    ).toBe('stateless');

    expect(
      classifyChange({
        files: [source('packages/api/src/handler.ts', ['  if (!ok) return;'])],
        manifest: monorepoManifest,
        advisoryPackage: null,
        protectedPaths: DEFAULT_PROTECTED_PATHS,
      }).changeClass,
    ).toBe('stateless');

    // Wildcard '.' must never allow arbitrary scripts/fix.ts to slip through as stateless Level 2
    expect(
      classifyChange({
        files: [source('scripts/fix.ts', ['  return true;'])],
        manifest: wildcardManifest,
        advisoryPackage: null,
        protectedPaths: DEFAULT_PROTECTED_PATHS,
      }).changeClass,
    ).toBe('stateful');
  });
});
