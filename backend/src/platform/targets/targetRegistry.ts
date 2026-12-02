import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { ConflictError, ForbiddenError, ValidationError } from '../../core/errors';
import { resolveContainedPath } from '../../engine/guardrails/pathContainment';
import { buildSafeChildEnv } from '../../engine/guardrails/secretRedactor';

// Mirrors the hardened git-exec convention from code-graph/detect/detect.ts's
// runSafeGitDiff(): disable fsmonitor/hooks/submodule recursion so a
// cloned repository can never run arbitrary hooks on the control plane.
export const GIT_SAFE_ARGS = [
  '-c',
  'core.fsmonitor=false',
  '-c',
  'core.hooksPath=/dev/null',
  '-c',
  'submodule.recurse=false',
];
const GIT_EXEC_TIMEOUT_MS = 10_000;

// Literal-IP / hostname based SSRF guard. Rejects URLs that target loopback,
// RFC1918, link-local/cloud-metadata, CGNAT, or local file:// schemes.
const PRIVATE_IPV4_PATTERNS: RegExp[] = [
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^169\.254\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /^0\./,
];
const BLOCKED_HOSTNAMES = new Set(['localhost', 'metadata.google.internal']);
const SCP_LIKE_GIT_URL_REGEX = /^[\w.-]+@([^:/]+):/;
const PRIVATE_IPV6_PATTERNS: RegExp[] = [/^\[?f[cd][0-9a-f]{0,2}:/i, /^\[?fe[89ab][0-9a-f]?:/i];

export function assertRepoRefIsNotInternal(repoRef: string): void {
  let hostname: string | null = null;

  let parsedUrl: URL | null = null;
  try {
    parsedUrl = new URL(repoRef);
  } catch {
    parsedUrl = null;
  }

  if (parsedUrl) {
    if (parsedUrl.protocol === 'file:') {
      throw new ForbiddenError(`repoRef scheme 'file:' is not allowed`);
    }
    hostname = parsedUrl.hostname.toLowerCase();
    if (!hostname) {
      throw new ForbiddenError(`repoRef '${repoRef}' has no resolvable host`);
    }
  } else {
    const scpMatch = SCP_LIKE_GIT_URL_REGEX.exec(repoRef);
    hostname = scpMatch ? scpMatch[1]!.toLowerCase() : null;
  }

  if (!hostname) {
    return;
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname === '::1' ||
    hostname.startsWith('::') ||
    hostname.startsWith('[::')
  ) {
    throw new ForbiddenError(`repoRef host '${hostname}' is a blocked loopback/internal hostname`);
  }
  if (
    PRIVATE_IPV4_PATTERNS.some((re) => re.test(hostname)) ||
    PRIVATE_IPV6_PATTERNS.some((re) => re.test(hostname))
  ) {
    throw new ForbiddenError(`repoRef host '${hostname}' resolves to a private/internal IP range`);
  }
}

function runGit(args: string[], cwd: string): string {
  try {
    return execFileSync('git', [...GIT_SAFE_ARGS, ...args], {
      cwd,
      env: buildSafeChildEnv(),
      encoding: 'utf-8',
      timeout: GIT_EXEC_TIMEOUT_MS,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new ValidationError(`git ${args.join(' ')} failed: ${message}`);
  }
}

const SAFE_IDENTIFIER_SEGMENT_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;

function sanitizeIdentifierSegment(value: string, label: string): string {
  if (!SAFE_IDENTIFIER_SEGMENT_REGEX.test(value)) {
    throw new ValidationError(
      `${label} must be alphanumeric/hyphen/underscore, 1-64 chars (got '${value}')`,
    );
  }
  return value;
}

export interface FindingWorktree {
  findingId: string;
  sessionShort: string;
  branchName: string;
  worktreePath: string;
}

export interface CreateFindingWorktreeOptions {
  repoRoot: string;
  worktreesRoot: string;
  sessionShort: string;
  findingId: string;
  baseBranch: string;
}

/**
 * Creates one isolated git worktree + branch per finding needing a patch
 * (`antflow/fix-<sessionShort>-<findingId>`), so multiple findings from the
 * same or different WorkSessions can be patched concurrently without touching `main`.
 */
export function createFindingWorktree(options: CreateFindingWorktreeOptions): FindingWorktree {
  const sessionShort = sanitizeIdentifierSegment(options.sessionShort, 'sessionShort');
  const findingId = sanitizeIdentifierSegment(options.findingId, 'findingId');
  const branchName = `antflow/fix-${sessionShort}-${findingId}`;
  const worktreeDirName = `${sessionShort}-${findingId}`;

  mkdirSync(options.worktreesRoot, { recursive: true });

  const worktreePath = resolveContainedPath(options.worktreesRoot, worktreeDirName, {
    mustExist: false,
    allowRoot: false,
  });

  if (existsSync(worktreePath)) {
    throw new ConflictError(`Worktree for finding '${findingId}' already exists`);
  }

  runGit(['worktree', 'add', '-b', branchName, worktreePath, options.baseBranch], options.repoRoot);

  return { findingId, sessionShort, branchName, worktreePath };
}

/** Removes a finding's worktree and its branch. Branch deletion is best-effort cleanup. */
export function removeFindingWorktree(repoRoot: string, worktree: FindingWorktree): void {
  runGit(['worktree', 'remove', '--force', worktree.worktreePath], repoRoot);
  try {
    runGit(['branch', '-D', worktree.branchName], repoRoot);
  } catch {
    // Branch may already be gone (e.g. worktree remove pruned it) — not fatal.
  }
}

export function listFindingWorktrees(repoRoot: string): string[] {
  const output = runGit(['worktree', 'list', '--porcelain'], repoRoot);
  return output
    .split(/\r?\n\r?\n/)
    .map((block) => block.split(/\r?\n/)[0] ?? '')
    .map((line) => line.replace(/^worktree\s+/, '').trim())
    .filter((entry) => entry.length > 0);
}
