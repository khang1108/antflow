import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ForbiddenError, NotFoundError, ValidationError } from '../../../core/errors';
import {
  isBlockedSensitivePath,
  resolveContainedPath,
  toSafeRelativePosixPath,
} from './pathContainment';

describe('pathContainment', () => {
  const createdDirs: string[] = [];

  function makeWorkspace(): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'antflow-path-test-'));
    createdDirs.push(dir);
    mkdirSync(path.join(dir, 'src', 'routes'), { recursive: true });
    mkdirSync(path.join(dir, '.git'), { recursive: true });
    mkdirSync(path.join(dir, 'node_modules', '.bin'), { recursive: true });
    writeFileSync(path.join(dir, 'src', 'routes', 'pay.ts'), 'export const ok = true;\n');
    writeFileSync(path.join(dir, '.env'), 'SECRET=1\n');
    writeFileSync(path.join(dir, '.env.sandbox'), 'DUMMY=1\n');
    writeFileSync(path.join(dir, '.git', 'config'), '[core]\n');
    writeFileSync(path.join(dir, 'cert.pem'), 'PEM');
    writeFileSync(path.join(dir, 'private.key'), 'KEY');
    writeFileSync(path.join(dir, 'id_rsa'), 'SSH');
    writeFileSync(path.join(dir, 'node_modules', '.bin', 'tsx'), '#!/bin/sh\n');
    return dir;
  }

  afterEach(() => {
    for (const dir of createdDirs.splice(0, createdDirs.length)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('resolves valid workspace files and allows safe creation of new nested paths', () => {
    const root = makeWorkspace();
    const resolved = resolveContainedPath(root, 'src/routes/pay.ts');
    expect(toSafeRelativePosixPath(root, resolved)).toBe('src/routes/pay.ts');

    const rootPath = resolveContainedPath(root, '.', { allowRoot: true });
    expect(toSafeRelativePosixPath(root, rootPath)).toBe('');

    const created = resolveContainedPath(root, 'tests/regression/fix.test.ts', {
      mustExist: false,
    });
    expect(created.endsWith(path.join('tests', 'regression', 'fix.test.ts'))).toBe(true);
  });

  it('blocks traversal, absolute paths, null bytes, and backslashes', () => {
    const root = makeWorkspace();
    expect(() => resolveContainedPath(root, '../etc/passwd')).toThrow(ForbiddenError);
    expect(() => resolveContainedPath(root, 'src/../../etc/passwd')).toThrow(ForbiddenError);
    expect(() => resolveContainedPath(root, '/etc/passwd')).toThrow(ForbiddenError);
    expect(() => resolveContainedPath(root, 'src\\pay.ts')).toThrow(ValidationError);
    expect(() => resolveContainedPath(root, 'src/pay.ts\0.txt')).toThrow(ValidationError);
  });

  it('blocks .git, .env*, private keys, ssh keys, and node_modules/.bin', () => {
    const root = makeWorkspace();
    for (const blocked of [
      '.git/config',
      '.env',
      '.env.sandbox',
      'cert.pem',
      'private.key',
      'id_rsa',
      'node_modules/.bin/tsx',
    ]) {
      expect(isBlockedSensitivePath(blocked)).toBe(true);
      expect(() => resolveContainedPath(root, blocked)).toThrow(ForbiddenError);
    }

    expect(() => resolveContainedPath(root, '.env.local', { mustExist: false })).toThrow(
      ForbiddenError,
    );
  });

  it('blocks Bad Patch Bench content (any bad-patches segment, case-insensitive)', () => {
    const root = makeWorkspace();
    expect(isBlockedSensitivePath('x/Bad-Patches/y.patch')).toBe(true);
    expect(() => resolveContainedPath(root, 'x/Bad-Patches/y.patch', { mustExist: false })).toThrow(ForbiddenError);
  });

  it('blocks symlinks escaping root, symlinks pointing to .env, escaping directory symlinks, and dangling symlinks', () => {
    const root = makeWorkspace();
    const outsideDir = mkdtempSync(path.join(tmpdir(), 'antflow-outside-'));
    createdDirs.push(outsideDir);
    writeFileSync(path.join(outsideDir, 'outside.txt'), 'secret');

    symlinkSync(path.join(outsideDir, 'outside.txt'), path.join(root, 'src', 'escape-file.txt'));
    symlinkSync(outsideDir, path.join(root, 'src', 'escape-dir'));
    symlinkSync(path.join(root, '.env'), path.join(root, 'src', 'innocent.txt'));
    symlinkSync(path.join(outsideDir, 'missing.txt'), path.join(root, 'src', 'dangling.txt'));

    expect(() => resolveContainedPath(root, 'src/escape-file.txt')).toThrow(ForbiddenError);
    expect(() =>
      resolveContainedPath(root, 'src/escape-dir/new.ts', { mustExist: false }),
    ).toThrow(ForbiddenError);
    expect(() => resolveContainedPath(root, 'src/innocent.txt')).toThrow(ForbiddenError);
    expect(() => resolveContainedPath(root, 'src/dangling.txt')).toThrow(ForbiddenError);

    expect(() => resolveContainedPath(root, 'src/missing-normal.ts')).toThrow(NotFoundError);
  });
});
