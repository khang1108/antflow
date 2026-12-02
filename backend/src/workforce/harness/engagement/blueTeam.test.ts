import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { testFailsWithoutPatch } from './blueTeam';

/** Design §9: a regression test is only kept if it fails once the fix is reverted. */
describe('testFailsWithoutPatch', () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  function repo(): string {
    const root = mkdtempSync(path.join(tmpdir(), 'blue-regress-'));
    roots.push(root);
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root });
    git('init', '-q', '-b', 'main');
    writeFileSync(path.join(root, 'app.js'), 'const vulnerable = true;\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'base');
    git('checkout', '-q', '-b', 'fix');
    // Round 1 committed part of the fix, round 2 is uncommitted, plus a new helper file and the test.
    writeFileSync(path.join(root, 'app.js'), 'const vulnerable = false;\n');
    git('commit', '-q', '-am', 'round 1');
    writeFileSync(path.join(root, 'guard.js'), 'module.exports = 1;\n');
    writeFileSync(path.join(root, 'app.test.js'), 'assert(!vulnerable);\n');
    return root;
  }

  it('keeps the test only when the suite fails on base, and restores the patched tree', async () => {
    const root = repo();
    const seen: string[] = [];
    const fails = await testFailsWithoutPatch({
      appRoot: root,
      baseBranch: 'main',
      keep: new Set(['app.test.js']),
      runTests: async () => {
        seen.push(readFileSync(path.join(root, 'app.js'), 'utf8'), String(existsSync(path.join(root, 'guard.js'))));
        expect(existsSync(path.join(root, 'app.test.js'))).toBe(true);
        return readFileSync(path.join(root, 'app.js'), 'utf8').includes('true') ? 'failed' : 'not_failed';
      },
    });
    expect(fails).toBe(true);
    expect(seen).toEqual(['const vulnerable = true;\n', 'false']);
    expect(readFileSync(path.join(root, 'app.js'), 'utf8')).toBe('const vulnerable = false;\n');
    expect(existsSync(path.join(root, 'guard.js'))).toBe(true);
    expect(execFileSync('git', ['status', '--porcelain'], { cwd: root }).toString()).not.toMatch(/^M /m);
  });

  it('rejects a test that also passes without the fix', async () => {
    const root = repo();
    const fails = await testFailsWithoutPatch({
      appRoot: root,
      baseBranch: 'main',
      keep: new Set(['app.test.js']),
      runTests: async () => 'not_failed',
    });
    expect(fails).toBe(false);
    expect(readFileSync(path.join(root, 'app.js'), 'utf8')).toBe('const vulnerable = false;\n');
  });
});
