import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { NotFoundError, ValidationError } from '../../../core/errors';
import type { SecurityTargetsRepository } from '../../incidents/securityTargets.repository';
import { resolveContainedPath } from '../../security-engine/guardrails/pathContainment';
import { buildSafeChildEnv } from '../../security-engine/guardrails/secretRedactor';
import { GIT_SAFE_ARGS } from '../../security-engine/targets/targetRegistry';
import type { WorktreeResolver } from './githubPublisherPort';

const run = promisify(execFile);
const BRANCH_PREFIX = 'antflow/fix-';
const WORKTREE_DIR_REGEX = /^[A-Za-z0-9_-]{1,140}$/;

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await run('git', [...GIT_SAFE_ARGS, ...args], {
    cwd,
    env: buildSafeChildEnv(),
    timeout: 15_000,
    maxBuffer: 64 * 1024 * 1024,
    encoding: 'buffer',
  });
  return stdout.toString('utf8');
}

/**
 * The canonical `diffSha256` of a finding: SHA-256 of the committed binary diff between the
 * merge-base with the base branch and the worktree HEAD. Final Verify (B9) must hash with this
 * same function, otherwise the publisher rejects the finding as "diff changed".
 */
export async function computeCommittedDiffSha256(
  worktreePath: string,
  baseBranch: string,
): Promise<string> {
  if (!/^[A-Za-z0-9._/-]{1,200}$/.test(baseBranch) || baseBranch.startsWith('-')) {
    throw new ValidationError('Invalid base branch');
  }
  const mergeBase = (await git(worktreePath, ['merge-base', `refs/heads/${baseBranch}`, 'HEAD'])).trim();
  if (!/^[a-f0-9]{40,64}$/.test(mergeBase)) throw new ValidationError('Could not resolve merge-base');
  const { stdout } = await run('git', [...GIT_SAFE_ARGS, 'diff', '--binary', mergeBase, 'HEAD'], {
    cwd: worktreePath,
    env: buildSafeChildEnv(),
    timeout: 15_000,
    maxBuffer: 64 * 1024 * 1024,
    encoding: 'buffer',
  });
  return createHash('sha256').update(stdout).digest('hex');
}

/**
 * Maps a finding's branch `antflow/fix-<dir>` to the worktree `<worktreesRoot>/<dir>` created by
 * createFindingWorktree, and hashes its committed diff. Fails closed on any mismatch.
 */
export function createFindingWorktreeResolver(deps: {
  worktreesRoot: string;
  targets: SecurityTargetsRepository;
}): WorktreeResolver {
  return {
    async resolve(input) {
      if (!input.branchName.startsWith(BRANCH_PREFIX)) {
        throw new ValidationError('Finding branch is not an AntFlow fix branch');
      }
      const dirName = input.branchName.slice(BRANCH_PREFIX.length);
      if (!WORKTREE_DIR_REGEX.test(dirName)) throw new ValidationError('Invalid finding worktree name');
      const target = await deps.targets.getByTargetId(input.orgId, input.targetId);
      if (!target) throw new NotFoundError('Target not found');
      let worktreePath: string;
      try {
        worktreePath = resolveContainedPath(deps.worktreesRoot, dirName, {
          mustExist: true,
          allowRoot: false,
        });
      } catch {
        throw new NotFoundError('Finding worktree not found (it may have been cleaned up)');
      }
      const current = (await git(worktreePath, ['branch', '--show-current'])).trim();
      if (current !== input.branchName) {
        throw new ValidationError('Finding worktree is not on its verified branch');
      }
      return {
        worktreePath,
        currentDiffSha256: await computeCommittedDiffSha256(worktreePath, target.baseBranch),
      };
    },
  };
}
