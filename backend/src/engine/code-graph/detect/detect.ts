import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import type { AuditScope } from '../../../contracts/types';
import { isBlockedSensitivePath, resolveContainedPath } from '../../guardrails/pathContainment';
import { buildSafeChildEnv } from '../../guardrails/secretRedactor';
import type { DetectedFileLanguage, DetectedRepoFile, DetectRepoResult } from '../types';

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.venv',
  'venv',
  '__pycache__',
  'coverage',
  '.pytest_cache',
  '.mypy_cache',
]);

const TS_JS_EXTS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']);
const TEST_FILE_PATTERN =
  /(?:^|\/)(?:__tests__|tests|test)\/|(?:\.test|\.spec)\.[^/]+$|(?:^|\/)test_[^/]+\.py$|_test\.py$/i;

function classifyLanguage(relPath: string): DetectedFileLanguage {
  const ext = path.posix.extname(relPath).toLowerCase();
  if (TS_JS_EXTS.has(ext)) return 'ts_js';
  if (ext === '.py') return 'python';
  return 'other';
}

function hasAncestorGitDir(startDir: string): boolean {
  let current = startDir;
  while (true) {
    if (existsSync(path.join(current, '.git'))) {
      return true;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return false;
    }
    current = parent;
  }
}

function runSafeGitDiff(workspaceRootReal: string, baseRef: string): string[] {
  const gitBaseArgs = [
    '-c',
    'core.fsmonitor=false',
    '-c',
    'core.hooksPath=/dev/null',
    '-c',
    'submodule.recurse=false',
  ];

  const tryDiff = (args: string[]): string[] | null => {
    try {
      const out = execFileSync('git', [...gitBaseArgs, ...args], {
        cwd: workspaceRootReal,
        env: buildSafeChildEnv(),
        encoding: 'utf-8',
        timeout: 5000,
      });
      return out
        .split(/\r?\n/)
        .map((s) => s.trim().replace(/\\/g, '/'))
        .filter((s) => s.length > 0 && !isBlockedSensitivePath(s));
    } catch {
      return null;
    }
  };

  return (
    tryDiff(['diff', '--name-only', '--relative', `${baseRef}...HEAD`, '--', '.']) ??
    tryDiff(['diff', '--name-only', '--relative', 'HEAD', '--', '.']) ??
    []
  );
}

function normalizeSourceRoots(sourceRoots?: readonly string[]): string[] | null {
  if (!sourceRoots || sourceRoots.length === 0) return null;
  const prefixes: string[] = [];
  for (const raw of sourceRoots) {
    const trimmed = raw.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!trimmed || trimmed === '.') {
      // '.' means whole-repository scan.
      return null;
    }
    if (trimmed.split('/').includes('..')) continue;
    prefixes.push(trimmed);
  }
  return prefixes.length > 0 ? prefixes : null;
}

function isWithinSourceRoots(relPosix: string, prefixes: readonly string[] | null): boolean {
  if (!prefixes) return true;
  return prefixes.some((prefix) => relPosix === prefix || relPosix.startsWith(`${prefix}/`));
}

export function detectRepositoryFiles(options: {
  workspaceRoot: string;
  auditScope: AuditScope;
  baseRef?: string;
  diffChangedFiles?: readonly string[];
  includeTests?: boolean;
  sourceRoots?: readonly string[];
}): DetectRepoResult {
  const rootReal = realpathSync(options.workspaceRoot);
  const includeTests = options.includeTests ?? false;
  const scopedPrefixes = normalizeSourceRoots(options.sourceRoots);
  const files: DetectedRepoFile[] = [];

  const walk = (currentDir: string) => {
    const entries = readdirSync(currentDir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    );

    for (const entry of entries) {
      if (IGNORED_DIRS.has(entry.name)) {
        continue;
      }

      const fullCandidate = path.join(currentDir, entry.name);
      const relPosix = path.relative(rootReal, fullCandidate).split(path.sep).join('/');

      if (isBlockedSensitivePath(relPosix)) {
        continue;
      }

      let safeAbsPath: string;
      try {
        safeAbsPath = resolveContainedPath(rootReal, relPosix, { mustExist: true });
      } catch {
        continue;
      }

      const stat = lstatSync(safeAbsPath);
      if (stat.isDirectory()) {
        walk(safeAbsPath);
        continue;
      }

      if (!stat.isFile()) {
        continue;
      }

      if (!isWithinSourceRoots(relPosix, scopedPrefixes)) {
        continue;
      }

      const isTest = TEST_FILE_PATTERN.test(relPosix);
      if (isTest && !includeTests) {
        continue;
      }

      const language = classifyLanguage(relPosix);
      if (language === 'other') {
        continue;
      }

      files.push({
        relativePath: relPosix,
        absolutePath: safeAbsPath,
        language,
        isTest,
      });
    }
  };

  walk(rootReal);

  let diffChangedFiles: string[] = [];
  if (options.auditScope === 'diff_scoped') {
    if (options.diffChangedFiles) {
      diffChangedFiles = options.diffChangedFiles
        .map((f) => f.trim().replace(/\\/g, '/'))
        .filter((f) => f.length > 0 && !isBlockedSensitivePath(f));
    } else if (hasAncestorGitDir(rootReal)) {
      diffChangedFiles = runSafeGitDiff(rootReal, options.baseRef ?? 'main');
    }
  }

  return {
    workspaceRootReal: rootReal,
    files,
    diffChangedFiles,
  };
}
