import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ForbiddenError, ValidationError } from '../../core/errors';
import {
  assertRepoRefIsNotInternal,
  createFindingWorktree,
  listFindingWorktrees,
  removeFindingWorktree,
} from './targetRegistry';

function initGitRepo(dir: string): void {
  execFileSync('git', ['init', '-b', 'main', dir]);
  execFileSync('git', ['-C', dir, 'config', 'user.email', 'test@antflow.local']);
  execFileSync('git', ['-C', dir, 'config', 'user.name', 'AntFlow Test']);
  writeFileSync(path.join(dir, 'README.md'), '# fixture repo\n');
  execFileSync('git', ['-C', dir, 'add', '.']);
  execFileSync('git', ['-C', dir, 'commit', '-m', 'init']);
}

describe('targetRegistry', () => {
  describe('assertRepoRefIsNotInternal', () => {
    it('allows a public github URL', () => {
      expect(() =>
        assertRepoRefIsNotInternal('https://github.com/example-org/finledger-pay.git'),
      ).not.toThrow();
    });

    it('allows a local filesystem path', () => {
      expect(() => assertRepoRefIsNotInternal('/srv/repos/finledger-pay')).not.toThrow();
    });

    it('blocks a loopback URL', () => {
      expect(() => assertRepoRefIsNotInternal('http://127.0.0.1:8080/repo.git')).toThrow(
        ForbiddenError,
      );
    });

    it('blocks a private-range URL', () => {
      expect(() => assertRepoRefIsNotInternal('https://10.0.0.5/internal/repo.git')).toThrow(
        ForbiddenError,
      );
    });

    it('blocks cloud metadata endpoints', () => {
      expect(() =>
        assertRepoRefIsNotInternal('https://169.254.169.254/latest/meta-data/'),
      ).toThrow(ForbiddenError);
    });

    it('blocks an scp-style internal git URL', () => {
      expect(() => assertRepoRefIsNotInternal('git@192.168.1.50:internal/repo.git')).toThrow(
        ForbiddenError,
      );
    });

    it('allows an scp-style public git URL', () => {
      expect(() =>
        assertRepoRefIsNotInternal('git@github.com:example-org/finledger-pay.git'),
      ).not.toThrow();
    });

    it('blocks file:// URLs', () => {
      expect(() => assertRepoRefIsNotInternal('file:///etc/passwd')).toThrow(ForbiddenError);
    });

    it('blocks IPv6 ULA and link-local URLs', () => {
      expect(() => assertRepoRefIsNotInternal('http://[fd00::1]/repo.git')).toThrow(ForbiddenError);
      expect(() => assertRepoRefIsNotInternal('http://[fe80::1]/repo.git')).toThrow(ForbiddenError);
    });
  });

  describe('worktree manager', () => {
    let repoRoot: string;

    afterEach(() => {
      if (repoRoot) {
        rmSync(repoRoot, { recursive: true, force: true });
      }
    });

    it('creates and removes multiple concurrent worktrees without touching main', () => {
      repoRoot = mkdtempSync(path.join(tmpdir(), 'antflow-repo-'));
      initGitRepo(repoRoot);
      const worktreesRoot = path.join(repoRoot, '.antflow-worktrees');

      const w1 = createFindingWorktree({
        repoRoot,
        worktreesRoot,
        sessionShort: 'v1',
        findingId: 'finding-001',
        baseBranch: 'main',
      });
      const w2 = createFindingWorktree({
        repoRoot,
        worktreesRoot,
        sessionShort: 'v2',
        findingId: 'finding-002',
        baseBranch: 'main',
      });

      expect(w1.branchName).toBe('antflow/fix-v1-finding-001');
      expect(w2.branchName).toBe('antflow/fix-v2-finding-002');
      expect(w1.worktreePath).not.toBe(w2.worktreePath);

      const listed = listFindingWorktrees(repoRoot);
      expect(listed).toContain(w1.worktreePath);
      expect(listed).toContain(w2.worktreePath);

      const currentBranchOnMain = execFileSync('git', ['-C', repoRoot, 'branch', '--show-current'], {
        encoding: 'utf-8',
      }).trim();
      expect(currentBranchOnMain).toBe('main');

      removeFindingWorktree(repoRoot, w1);
      removeFindingWorktree(repoRoot, w2);

      const listedAfterCleanup = listFindingWorktrees(repoRoot);
      expect(listedAfterCleanup).not.toContain(w1.worktreePath);
      expect(listedAfterCleanup).not.toContain(w2.worktreePath);

      const branchesAfterCleanup = execFileSync('git', ['-C', repoRoot, 'branch', '--list'], {
        encoding: 'utf-8',
      });
      expect(branchesAfterCleanup).not.toContain('antflow/fix-v1-finding-001');
      expect(branchesAfterCleanup).not.toContain('antflow/fix-v2-finding-002');
    });

    it('rejects a sessionShort/findingId containing path-unsafe characters', () => {
      repoRoot = mkdtempSync(path.join(tmpdir(), 'antflow-repo-'));
      initGitRepo(repoRoot);
      const worktreesRoot = path.join(repoRoot, '.antflow-worktrees');

      expect(() =>
        createFindingWorktree({
          repoRoot,
          worktreesRoot,
          sessionShort: '../escape',
          findingId: 'finding-001',
          baseBranch: 'main',
        }),
      ).toThrow(ValidationError);
    });
  });
});
