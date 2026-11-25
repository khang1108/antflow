import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../core/errors';
import { resolveContainedPath } from '../engine/guardrails/pathContainment';
import { buildSafeChildEnv } from '../engine/guardrails/secretRedactor';
import { targetManifestSchema, type TargetManifest } from '../engine/contracts/types';

const MANIFEST_FILENAME = 'antflow.target.json';

// Mirrors the hardened git-exec convention from code-graph/detect.ts's
// runSafeGitDiff(): disable fsmonitor/hooks/submodule recursion so a
// Registered Product Target's repo can never run arbitrary hooks on us.
export const GIT_SAFE_ARGS = [
  '-c',
  'core.fsmonitor=false',
  '-c',
  'core.hooksPath=/dev/null',
  '-c',
  'submodule.recurse=false',
];
const GIT_EXEC_TIMEOUT_MS = 10_000;

// Literal-IP / hostname based SSRF guard. No DNS resolution is performed —
// this only rejects repoRef values that are *already* internal-looking
// (loopback, RFC1918, link-local/cloud-metadata, CGNAT). It is a defense
// against a malicious antflow.target.json pointing the worktree manager's
// `git` calls at an internal network target, not a general-purpose fetch guard.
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
// fc00::/7 (Unique Local Address) and fe80::/10 (link-local) — URL#hostname keeps
// the brackets for IPv6 literals (e.g. "[fc00::1]"), so match through them.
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
    // `file:` reads the local filesystem rather than cloning over the network —
    // the same SSRF-adjacent risk this guard exists to prevent, and one that a
    // hostname check alone can't catch since `file:///etc/passwd` has no host.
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

export interface LoadTargetManifestOptions {
  fixturesRoot: string;
  targetId: string;
}

export function loadTargetManifest(options: LoadTargetManifestOptions): TargetManifest {
  const { fixturesRoot, targetId } = options;

  const targetDirReal = resolveContainedPath(fixturesRoot, targetId, {
    mustExist: true,
    allowRoot: false,
  });
  const manifestPath = path.join(targetDirReal, MANIFEST_FILENAME);
  if (!existsSync(manifestPath)) {
    throw new NotFoundError(`Target manifest '${MANIFEST_FILENAME}' not found for target '${targetId}'`);
  }

  const raw = readFileSync(manifestPath, 'utf-8');

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch {
    throw new ValidationError(`Target manifest for '${targetId}' is not valid JSON`);
  }

  const result = targetManifestSchema.safeParse(parsedJson);
  if (!result.success) {
    throw new ValidationError(
      `Target manifest for '${targetId}' failed schema validation`,
      result.error.issues,
    );
  }

  if (result.data.targetId !== targetId) {
    throw new ValidationError(
      `Target manifest targetId '${result.data.targetId}' does not match directory '${targetId}'`,
    );
  }

  assertRepoRefIsNotInternal(result.data.repoRef);

  return result.data;
}

export function listRegisteredTargets(fixturesRoot: string): TargetManifest[] {
  if (!existsSync(fixturesRoot)) {
    return [];
  }

  const entries = readdirSync(fixturesRoot, { withFileTypes: true });
  const manifests: TargetManifest[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }
    try {
      manifests.push(loadTargetManifest({ fixturesRoot, targetId: entry.name }));
    } catch {
      // A broken/incomplete target directory is skipped rather than failing
      // the whole registry listing — callers that need the rejection reason
      // should call loadTargetManifest() directly for that one target.
      continue;
    }
  }
  return manifests;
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
 * same or different WorkSessions can be patched concurrently without any of
 * them touching the repo's checked-out branch (main).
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
