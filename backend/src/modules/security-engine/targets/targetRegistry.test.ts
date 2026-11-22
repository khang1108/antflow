import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ForbiddenError, ValidationError } from '../../../core/errors';
import {
  assertRepoRefIsNotInternal,
  createFindingWorktree,
  listFindingWorktrees,
  listRegisteredTargets,
  loadTargetManifest,
  removeFindingWorktree,
} from './targetRegistry';

function writeManifest(targetDir: string, overrides: Record<string, unknown> = {}): void {
  const manifest = {
    targetId: 'finledger-pay',
    displayName: 'FinLedger Pay',
    repoRef: 'https://github.com/example-org/finledger-pay.git',
    baseBranch: 'main',
    runtime: {
      language: 'node_ts',
      startCommand: 'npm run start',
      testCommand: 'npm test',
      envFile: '.env.sandbox',
    },
    defaultSkillPacks: ['owasp-deep'],
    ...overrides,
  };
  writeFileSync(path.join(targetDir, 'antflow.target.json'), JSON.stringify(manifest, null, 2));
}

function initGitRepo(dir: string): void {
  execFileSync('git', ['init', '-b', 'main', dir]);
  execFileSync('git', ['-C', dir, 'config', 'user.email', 'test@antflow.local']);
  execFileSync('git', ['-C', dir, 'config', 'user.name', 'AntFlow Test']);
  writeFileSync(path.join(dir, 'README.md'), '# fixture repo\n');
  execFileSync('git', ['-C', dir, 'add', '.']);
  execFileSync('git', ['-C', dir, 'commit', '-m', 'init']);
}

describe('targetRegistry', () => {
  let fixturesRoot: string;

  afterEach(() => {
    if (fixturesRoot) {
      rmSync(fixturesRoot, { recursive: true, force: true });
    }
  });

  describe('loadTargetManifest', () => {
    it('loads and validates a well-formed manifest', () => {
      fixturesRoot = mkdtempSync(path.join(tmpdir(), 'antflow-targets-'));
      const targetDir = path.join(fixturesRoot, 'finledger-pay');
      mkdirSync(targetDir);
      writeManifest(targetDir);

      const manifest = loadTargetManifest({ fixturesRoot, targetId: 'finledger-pay' });

      expect(manifest.targetId).toBe('finledger-pay');
      expect(manifest.runtime.language).toBe('node_ts');
    });

    it('rejects a manifest missing a required field', () => {
      fixturesRoot = mkdtempSync(path.join(tmpdir(), 'antflow-targets-'));
      const targetDir = path.join(fixturesRoot, 'finledger-pay');
      mkdirSync(targetDir);
      writeFileSync(
        path.join(targetDir, 'antflow.target.json'),
        JSON.stringify({ targetId: 'finledger-pay', displayName: 'FinLedger Pay' }),
      );

      expect(() => loadTargetManifest({ fixturesRoot, targetId: 'finledger-pay' })).toThrow(
        ValidationError,
      );
    });

    it('rejects a manifest whose targetId does not match its directory', () => {
      fixturesRoot = mkdtempSync(path.join(tmpdir(), 'antflow-targets-'));
      const targetDir = path.join(fixturesRoot, 'finledger-pay');
      mkdirSync(targetDir);
      writeManifest(targetDir, { targetId: 'some-other-id' });

      expect(() => loadTargetManifest({ fixturesRoot, targetId: 'finledger-pay' })).toThrow(
        ValidationError,
      );
    });

    it('rejects a targetId that attempts to escape the fixtures root', () => {
      fixturesRoot = mkdtempSync(path.join(tmpdir(), 'antflow-targets-'));

      expect(() =>
        loadTargetManifest({ fixturesRoot, targetId: '../../../etc' }),
      ).toThrow();
    });

    it('rejects a manifest whose repoRef points to an internal address', () => {
      fixturesRoot = mkdtempSync(path.join(tmpdir(), 'antflow-targets-'));
      const targetDir = path.join(fixturesRoot, 'finledger-pay');
      mkdirSync(targetDir);
      writeManifest(targetDir, { repoRef: 'https://169.254.169.254/latest/meta-data/' });

      expect(() => loadTargetManifest({ fixturesRoot, targetId: 'finledger-pay' })).toThrow(
        ForbiddenError,
      );
    });

    it('lists only the valid targets under fixturesRoot, skipping broken ones', () => {
      fixturesRoot = mkdtempSync(path.join(tmpdir(), 'antflow-targets-'));
      const goodDir = path.join(fixturesRoot, 'finledger-pay');
      mkdirSync(goodDir);
      writeManifest(goodDir);

      const brokenDir = path.join(fixturesRoot, 'broken-target');
      mkdirSync(brokenDir);
      writeFileSync(path.join(brokenDir, 'antflow.target.json'), '{ not valid json');

      const targets = listRegisteredTargets(fixturesRoot);

      expect(targets.map((t) => t.targetId)).toEqual(['finledger-pay']);
    });
  });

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

    it('blocks an scp-style internal git URL', () => {
      expect(() => assertRepoRefIsNotInternal('git@192.168.1.50:internal/repo.git')).toThrow(
        ForbiddenError,
      );
    });

    it('allows an scp-style public git URL', () => {
      expect(() => assertRepoRefIsNotInternal('git@github.com:example-org/finledger-pay.git')).not.toThrow();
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
