import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import type { SecurityTargetsRepository } from '../../incidents/securityTargets.repository';
import { GIT_SAFE_ARGS } from '../../security-engine/targets/targetRegistry';
import { computeCommittedDiffSha256, createFindingWorktreeResolver } from './findingWorktreeResolver';

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function setup() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'resolver-test-'))); dirs.push(root);
  const fixturesRoot = join(root, 'fixtures');
  const repo = join(fixturesRoot, 't'); mkdirSync(repo, { recursive: true });
  const worktreesRoot = join(root, 'worktrees');
  const env = { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com' };
  const git = (cwd: string, ...args: string[]) => execFileSync('git', [...GIT_SAFE_ARGS, ...args], { cwd, env, encoding: 'utf8' }).trim();
  git(repo, 'init', '-b', 'main'); writeFileSync(join(repo, 'a.txt'), 'base\n'); git(repo, 'add', '.'); git(repo, 'commit', '-m', 'base');
  const branch = 'antflow/fix-inc123-pp-1';
  const worktree = join(worktreesRoot, 'inc123-pp-1');
  mkdirSync(worktreesRoot); git(repo, 'worktree', 'add', '-b', branch, worktree, 'main');
  writeFileSync(join(worktree, 'a.txt'), 'patched\n'); git(worktree, 'commit', '-am', 'fix');
  const expected = createHash('sha256').update(execFileSync('git', ['diff', '--binary', git(repo, 'rev-parse', 'main'), 'HEAD'], { cwd: worktree, env })).digest('hex');
  const targets = { async getByTargetId(orgId: string, targetId: string) { return orgId === 'org' && targetId === 't' ? { baseBranch: 'main' } : null; } } as unknown as SecurityTargetsRepository;
  return { root, fixturesRoot, worktree, worktreesRoot, branch, expected, targets, git, env };
}

it('maps the fix branch to its worktree and hashes the committed diff against the merge-base', async () => {
  const { worktree, worktreesRoot, fixturesRoot, branch, expected, targets } = setup();
  const resolver = createFindingWorktreeResolver({ worktreesRoot, fixturesRoot, targets });
  const resolved = await resolver.resolve({ orgId: 'org', targetId: 't', incidentId: 'i', findingId: 'f', branchName: branch });
  expect(resolved).toEqual({ worktreePath: worktree, currentDiffSha256: expected });
  expect(await computeCommittedDiffSha256(worktree, 'main')).toBe(expected);
});

it('fails closed on foreign targets, non-fix branches and path tricks', async () => {
  const { worktreesRoot, fixturesRoot, branch, targets } = setup();
  const resolver = createFindingWorktreeResolver({ worktreesRoot, fixturesRoot, targets });
  const base = { orgId: 'org', targetId: 't', incidentId: 'i', findingId: 'f' };
  await expect(resolver.resolve({ ...base, orgId: 'other', branchName: branch })).rejects.toThrow('Target not found');
  await expect(resolver.resolve({ ...base, branchName: 'main' })).rejects.toThrow('not an AntFlow fix branch');
  await expect(resolver.resolve({ ...base, branchName: 'antflow/fix-../repo' })).rejects.toThrow('Invalid finding worktree name');
  await expect(resolver.resolve({ ...base, branchName: 'antflow/fix-missing' })).rejects.toThrow('not found');
});

it('refuses a worktree of an enclosing repository, so a nested target never pushes the outer history', async () => {
  const { root, worktreesRoot, targets, git } = setup();
  // The target directory has no .git of its own: git resolves the outer repository instead.
  const outer = join(root, 'outer');
  const nestedFixtures = join(outer, 'fixtures');
  mkdirSync(join(nestedFixtures, 't'), { recursive: true });
  git(outer, 'init', '-b', 'main');
  writeFileSync(join(nestedFixtures, 't', 'a.txt'), 'base\n'); git(outer, 'add', '.'); git(outer, 'commit', '-m', 'outer base');
  const branch = 'antflow/fix-inc999-pp-1';
  git(outer, 'worktree', 'add', '-b', branch, join(worktreesRoot, 'inc999-pp-1'), 'main');

  const resolver = createFindingWorktreeResolver({ worktreesRoot, fixturesRoot: nestedFixtures, targets });
  await expect(resolver.resolve({ orgId: 'org', targetId: 't', incidentId: 'i', findingId: 'f', branchName: branch }))
    .rejects.toThrow(/not its own git repository/);
});
