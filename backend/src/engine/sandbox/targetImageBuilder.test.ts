import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { TargetManifest } from '../../contracts/types';
import {
  computeTargetSandboxImageTag,
  renderTargetDepsDockerfile,
  TargetSandboxImageBuilder,
} from './targetImageBuilder';

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const write = (root: string, rel: string, content: string) => {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), content);
};

describe('target image builder on a workspace monorepo', () => {
  it('installs every workspace manifest at its path, never an installed tree, a hidden folder or a symlink', async () => {
    const repo = mkdtempSync(path.join(tmpdir(), 'antflow-mono-'));
    tempDirs.push(repo);
    write(repo, 'package.json', '{"workspaces":["packages/*"]}');
    write(repo, 'packages/backend/package.json', '{"dependencies":{"koa":"^2.15.0","shared":"*"}}');
    write(repo, 'packages/shared/package.json', '{"name":"shared"}');
    write(repo, 'node_modules/koa/package.json', '{}');
    write(repo, '.github/package.json', '{}');
    write(repo, 'outside/package.json', '{}');
    symlinkSync(path.join(repo, 'outside'), path.join(repo, 'packages/linked'));

    let dockerfile = '';
    const copied: string[] = [];
    const builder = new TargetSandboxImageBuilder({
      dockerExec: async (args, opts) => {
        if (args[0] === 'image') throw new Error('cache miss');
        if (args[0] === 'build') {
          dockerfile = readFileSync(path.join(opts.cwd, 'Dockerfile'), 'utf-8');
          copied.push(readFileSync(path.join(opts.cwd, 'packages/backend/package.json'), 'utf-8'));
        }
        return { stdout: '', stderr: '' };
      },
    });
    const manifest = {
      targetId: 'lunary',
      runtime: { language: 'node_ts' },
      sandboxBuild: { installCommands: ['npm install'] },
    } as unknown as TargetManifest;

    expect((await builder.ensureTargetImage(repo, manifest)).built).toBe(true);
    const copies = dockerfile.split('\n').filter((line) => line.startsWith('COPY '));
    expect(copies).toEqual([
      'COPY package.json ./package.json',
      'COPY outside/package.json ./outside/package.json',
      'COPY packages/backend/package.json ./packages/backend/package.json',
      'COPY packages/shared/package.json ./packages/shared/package.json',
    ]);
    expect(copied).toEqual(['{"dependencies":{"koa":"^2.15.0","shared":"*"}}']);
    // Workspace links resolve to the source mounted at run time; unhoisted deps stay reachable.
    expect(dockerfile).toContain('ln -sfn "/workspace/${target#/opt/antflow-deps/app/}" "$link"');
    expect(dockerfile).toContain(
      'ENV NODE_PATH=/opt/antflow-deps/app/node_modules:/opt/antflow-deps/app/outside/node_modules:/opt/antflow-deps/app/packages/backend/node_modules:/opt/antflow-deps/app/packages/shared/node_modules',
    );
    // The relink runs after the install, never before.
    expect(dockerfile.indexOf('RUN npm install')).toBeLessThan(dockerfile.indexOf('ln -sfn'));
  });

  it('refuses a manifest path that could break out of a Dockerfile line or a shell step', () => {
    for (const name of ['a b/package.json', 'x/$(id)/package.json', '../package.json', 'a\nRUN id/package.json']) {
      expect(() =>
        renderTargetDepsDockerfile({ baseImage: 'node:22-alpine', language: 'node_ts', installCommands: [], copiedFiles: [name] }),
      ).toThrow(/Unsafe dependency manifest path/);
    }
  });

  it('emits RUN npm rebuild -- ... after install and before workspace relink when allowScripts is set, and hashes allowScripts into image tag', async () => {
    const dockerfile = renderTargetDepsDockerfile({
      baseImage: 'antflow-sandbox:latest',
      language: 'node_ts',
      installCommands: ['npm ci --ignore-scripts --no-audit --no-fund'],
      allowScripts: ['bcrypt', 'argon2'],
      copiedFiles: ['package.json', 'packages/api/package.json'],
    });

    const installIdx = dockerfile.indexOf('RUN npm ci --ignore-scripts --no-audit --no-fund');
    const rebuildIdx = dockerfile.indexOf('RUN npm rebuild -- argon2 bcrypt');
    const relinkIdx = dockerfile.indexOf('ln -sfn ');
    expect(installIdx).toBeGreaterThan(-1);
    expect(rebuildIdx).toBeGreaterThan(installIdx);
    expect(relinkIdx).toBeGreaterThan(rebuildIdx);

    // Non-npm targets with no package.json do not emit npm rebuild
    const pyDockerfile = renderTargetDepsDockerfile({
      baseImage: 'antflow-sandbox:latest',
      language: 'python',
      installCommands: ['python3 -m pip install --no-cache-dir --no-compile --target /opt/antflow-deps/site-packages -r requirements.txt'],
      allowScripts: ['bcrypt'],
      copiedFiles: ['requirements.txt'],
    });
    expect(pyDockerfile).not.toContain('npm rebuild');

    // Invalid package name in allowScripts throws ValidationError
    expect(() =>
      renderTargetDepsDockerfile({
        baseImage: 'antflow-sandbox:latest',
        language: 'node_ts',
        installCommands: ['npm ci --ignore-scripts'],
        allowScripts: ['../evil'],
        copiedFiles: ['package.json'],
      }),
    ).toThrow(/Invalid allowScripts package/);

    // Image tag remains identical when allowScripts is omitted vs [], and changes when allowScripts is set
    const depFiles = [{ name: 'package.json', content: Buffer.from('{"name":"app"}') }];
    const tagNoScripts = computeTargetSandboxImageTag({
      targetId: 'svc',
      baseImage: 'antflow-sandbox:latest',
      language: 'node_ts',
      installCommands: ['npm ci --ignore-scripts --no-audit --no-fund'],
      dependencyFiles: depFiles,
    });
    const tagEmptyScripts = computeTargetSandboxImageTag({
      targetId: 'svc',
      baseImage: 'antflow-sandbox:latest',
      language: 'node_ts',
      installCommands: ['npm ci --ignore-scripts --no-audit --no-fund'],
      allowScripts: [],
      dependencyFiles: depFiles,
    });
    const tagWithScripts = computeTargetSandboxImageTag({
      targetId: 'svc',
      baseImage: 'antflow-sandbox:latest',
      language: 'node_ts',
      installCommands: ['npm ci --ignore-scripts --no-audit --no-fund'],
      allowScripts: ['bcrypt', 'argon2'],
      dependencyFiles: depFiles,
    });
    const tagWithScriptsReordered = computeTargetSandboxImageTag({
      targetId: 'svc',
      baseImage: 'antflow-sandbox:latest',
      language: 'node_ts',
      installCommands: ['npm ci --ignore-scripts --no-audit --no-fund'],
      allowScripts: ['argon2', 'bcrypt', 'bcrypt'],
      dependencyFiles: depFiles,
    });

    expect(tagEmptyScripts).toBe(tagNoScripts);
    expect(tagWithScripts).not.toBe(tagNoScripts);
    expect(tagWithScriptsReordered).toBe(tagWithScripts);

    // TargetSandboxImageBuilder.ensureTargetImage propagates allowScripts into Dockerfile & tag
    const repo = mkdtempSync(path.join(tmpdir(), 'antflow-allowscripts-'));
    tempDirs.push(repo);
    write(repo, 'package.json', '{"name":"app","dependencies":{"bcrypt":"5.1.1"}}');
    let builtDockerfile = '';
    const builder = new TargetSandboxImageBuilder({
      dockerExec: async (args, opts) => {
        if (args[0] === 'image') throw new Error('cache miss');
        if (args[0] === 'build') {
          builtDockerfile = readFileSync(path.join(opts.cwd, 'Dockerfile'), 'utf-8');
        }
        return { stdout: '', stderr: '' };
      },
    });
    const manifest = {
      targetId: 'app-native',
      runtime: { language: 'node_ts' },
      sandboxBuild: { installCommands: ['npm install'], allowScripts: ['bcrypt'] },
    } as unknown as TargetManifest;
    const res = await builder.ensureTargetImage(repo, manifest);
    expect(res.built).toBe(true);
    expect(builtDockerfile).toContain('RUN npm rebuild -- bcrypt');
  });
});
