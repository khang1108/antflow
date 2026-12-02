import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { buildSafeChildEnv } from '../../engine/guardrails/secretRedactor';
import {
  createFindingWorktree,
  GIT_SAFE_ARGS,
  removeFindingWorktree,
  type FindingWorktree,
} from '../../platform/targets/targetRegistry';

export interface PreparedWorktree {
  repoRoot: string;
  worktree: FindingWorktree;
  /** The target's directory inside the worktree (differs from worktreePath for monorepo targets). */
  appRoot: string;
}

export function gitToplevel(dir: string): string {
  const output = execFileSync('git', [...GIT_SAFE_ARGS, 'rev-parse', '--show-toplevel'], {
    cwd: dir,
    env: buildSafeChildEnv(),
    encoding: 'utf-8',
    timeout: 10_000,
  });
  return realpathSync(output.trim());
}

/**
 * One isolated worktree per finding (`antflow/fix-<ownerShort>-<findingId>`). node_modules is
 * gitignored and the sandbox has no network, so it is copied in. The target's env file is NOT
 * copied: the sandbox reads it from the original location via --env-file.
 */
export function prepareFindingWorktree(
  deps: { worktreesRoot: string },
  ownerId: string,
  findingId: string,
  targetRoot: string,
  baseBranch: string,
): PreparedWorktree {
  const repoRoot = gitToplevel(targetRoot);
  const ownerShort = ownerId.replace(/[^A-Za-z0-9_-]/g, '').slice(-12) || 'incident';
  const worktree = createFindingWorktree({
    repoRoot,
    worktreesRoot: deps.worktreesRoot,
    sessionShort: ownerShort,
    findingId,
    baseBranch,
  });
  try {
    const subPath = path.relative(repoRoot, realpathSync(targetRoot));
    const appRoot = subPath ? path.join(worktree.worktreePath, subPath) : worktree.worktreePath;
    const modules = path.join(targetRoot, 'node_modules');
    if (existsSync(modules) && !existsSync(path.join(appRoot, 'node_modules'))) {
      cpSync(modules, path.join(appRoot, 'node_modules'), { recursive: true, verbatimSymlinks: true });
    }
    return { repoRoot, worktree, appRoot };
  } catch (error) {
    removeFindingWorktree(repoRoot, worktree);
    throw error;
  }
}
