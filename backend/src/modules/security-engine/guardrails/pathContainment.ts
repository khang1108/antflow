import { lstatSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { ForbiddenError, NotFoundError, ValidationError } from '../../../core/errors';

const BLOCKED_EXTENSIONS = ['.pem', '.key', '.p12', '.pfx', '.jks', '.kdbx'];
const BLOCKED_KEY_PREFIXES = ['id_rsa', 'id_ed25519', 'id_dsa', 'id_ecdsa'];

export function normalizeRelativePosixPath(rawPath: string): string {
  if (rawPath.includes('\0')) {
    throw new ValidationError('Path must not contain null bytes');
  }
  if (rawPath.includes('\\')) {
    throw new ValidationError('Path must use forward slashes only');
  }
  const trimmed = rawPath.trim();
  if (trimmed.startsWith('/') || /^[A-Za-z]:/.test(trimmed)) {
    throw new ForbiddenError('Absolute paths are outside workspace containment');
  }
  return trimmed;
}

export function isBlockedSensitivePath(relativePosixPath: string): boolean {
  if (!relativePosixPath || relativePosixPath === '.') {
    return false;
  }

  const normalized = path.posix.normalize(relativePosixPath);
  const segments = normalized.split('/').filter((seg) => seg.length > 0 && seg !== '.');

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i]!;
    const lower = seg.toLowerCase();

    if (lower === '..' || lower === '.git') {
      return true;
    }
    if (lower === '.env' || lower.startsWith('.env.')) {
      return true;
    }
    // Bad Patch Bench content (pre-written bad/good patches) must never reach an agent tool.
    if (lower === 'bad-patches') {
      return true;
    }
    if (lower === 'node_modules' && segments[i + 1]?.toLowerCase() === '.bin') {
      return true;
    }
  }

  const base = segments[segments.length - 1]?.toLowerCase() ?? '';
  if (BLOCKED_EXTENSIONS.some((ext) => base.endsWith(ext))) {
    return true;
  }
  if (BLOCKED_KEY_PREFIXES.some((prefix) => base === prefix || base.startsWith(`${prefix}.`))) {
    return true;
  }

  return false;
}

function isInsideRoot(rootReal: string, candidateReal: string, allowRoot: boolean): boolean {
  if (candidateReal === rootReal) {
    return allowRoot;
  }
  const prefix = rootReal.endsWith(path.sep) ? rootReal : `${rootReal}${path.sep}`;
  return candidateReal.startsWith(prefix);
}

function assertExistingPathContained(
  rootReal: string,
  targetPath: string,
  allowRoot: boolean,
): string {
  let resolved: string;
  try {
    resolved = realpathSync(targetPath);
  } catch {
    throw new ForbiddenError('Symlink or path target cannot be resolved safely inside workspace');
  }

  if (!isInsideRoot(rootReal, resolved, allowRoot)) {
    throw new ForbiddenError('Resolved path escapes workspace root');
  }

  const relativeResolved = path.relative(rootReal, resolved).split(path.sep).join('/');
  if (isBlockedSensitivePath(relativeResolved)) {
    throw new ForbiddenError(`Access to sensitive path '${relativeResolved}' is blocked`);
  }

  return resolved;
}

function assertNearestExistingAncestorContained(
  rootReal: string,
  candidatePath: string,
): { ancestorPath: string; ancestorReal: string; trailingSegments: string[] } {
  const trailingSegments: string[] = [];
  let cursor = candidatePath;

  while (true) {
    try {
      lstatSync(cursor);
      const ancestorReal = assertExistingPathContained(rootReal, cursor, true);
      return {
        ancestorPath: cursor,
        ancestorReal,
        trailingSegments: trailingSegments.reverse(),
      };
    } catch (error) {
      if (error instanceof ForbiddenError) {
        throw error;
      }
      if (cursor === rootReal || path.dirname(cursor) === cursor) {
        throw new ForbiddenError('Path escapes workspace root');
      }
      trailingSegments.push(path.basename(cursor));
      cursor = path.dirname(cursor);
    }
  }
}

export interface ResolveContainedPathOptions {
  mustExist?: boolean;
  allowRoot?: boolean;
}

/**
 * Resolves a workspace-relative path against `workspaceRoot` using `fs.realpathSync`,
 * preventing `..` traversal, symlink escapes (including dangling symlinks and parent
 * directory symlinks for non-existent paths), and sensitive secret/SCM files.
 */
export function resolveContainedPath(
  workspaceRoot: string,
  requestedRelativePath: string,
  options: ResolveContainedPathOptions = {},
): string {
  const mustExist = options.mustExist ?? true;
  const allowRoot = options.allowRoot ?? false;

  const cleanInput = normalizeRelativePosixPath(requestedRelativePath);
  if (!cleanInput || cleanInput === '.') {
    if (!allowRoot) {
      throw new ValidationError('Relative file path is required');
    }
  }

  const posixNorm = cleanInput ? path.posix.normalize(cleanInput) : '.';
  if (posixNorm === '..' || posixNorm.startsWith('../')) {
    throw new ForbiddenError('Directory traversal outside workspace root is forbidden');
  }
  if (isBlockedSensitivePath(posixNorm)) {
    throw new ForbiddenError(`Access to blocked sensitive path '${posixNorm}' is forbidden`);
  }

  const rootReal = realpathSync(workspaceRoot);
  const candidate = path.resolve(rootReal, posixNorm);

  if (!isInsideRoot(rootReal, candidate, allowRoot)) {
    throw new ForbiddenError('Path escapes workspace root');
  }

  try {
    lstatSync(candidate);
    return assertExistingPathContained(rootReal, candidate, allowRoot);
  } catch (error) {
    if (error instanceof ForbiddenError) {
      throw error;
    }

    const { ancestorReal, trailingSegments } = assertNearestExistingAncestorContained(
      rootReal,
      candidate,
    );
    if (mustExist) {
      throw new NotFoundError(`Path '${posixNorm}' does not exist inside workspace`);
    }

    return path.join(ancestorReal, ...trailingSegments);
  }
}

export function toSafeRelativePosixPath(workspaceRoot: string, targetPath: string): string {
  const rootReal = realpathSync(workspaceRoot);
  const resolved = assertExistingPathContained(rootReal, targetPath, true);
  return path.relative(rootReal, resolved).split(path.sep).join('/');
}
