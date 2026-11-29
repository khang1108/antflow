import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createVaultCrypto } from '../../core/security';
import { targetManifestSchema } from '../../contracts/types';
import { TargetSandboxImageBuilder } from '../../engine/sandbox/targetImageBuilder';
import { encryptTargetDotEnv } from '../../platform/targets/targetEnvVault';
import { GIT_SAFE_ARGS } from '../../platform/targets/targetRegistry';
import type { SecurityTargetRecord } from '../../platform/targets/targets.repository';
import { buildDeploymentRunArgs, createLocalDockerDeployment } from './localDockerDeployment';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function makeGitRepo(files: Record<string, string>): { dir: string; sha: string } {
  const dir = mkdtempSync(path.join(tmpdir(), 'dep-test-'));
  tempDirs.push(dir);
  const env = {
    PATH: process.env.PATH,
    HOME: dir,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  };
  execFileSync('git', [...GIT_SAFE_ARGS, 'init', '-b', 'main'], { cwd: dir, env, stdio: 'ignore' });
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content, 'utf-8');
  }
  execFileSync('git', [...GIT_SAFE_ARGS, 'add', '.'], { cwd: dir, env, stdio: 'ignore' });
  execFileSync('git', [...GIT_SAFE_ARGS, 'commit', '-m', 'init'], { cwd: dir, env, stdio: 'ignore' });
  const sha = execFileSync('git', [...GIT_SAFE_ARGS, 'rev-parse', 'HEAD'], {
    cwd: dir,
    env,
    encoding: 'utf-8',
  }).trim();
  return { dir, sha };
}

describe('LocalDockerDeployment', () => {
  it('defaults fallback image to antflow-sandbox:latest and includes --env-file when contained .env.sandbox exists', async () => {
    const { dir } = makeGitRepo({
      'index.js': 'console.log("ok");\n',
      '.env.sandbox': 'LEDGER_URL=http://127.0.0.1:3002\n',
    });

    const dockerCalls: string[][] = [];
    const dep = createLocalDockerDeployment({
      dockerExec: async (args) => {
        dockerCalls.push(args);
        if (args[0] === 'run') return 'cid-stable-1';
        if (args[0] === 'port') return '127.0.0.1:45123';
        if (args[0] === 'inspect') return 'true';
        return '';
      },
      fetchImpl: async () => new Response('ok', { status: 200 }),
    });

    const upstream = await dep.ensureStable({
      orgId: 'org-1',
      targetId: 'paymesh-edge',
      repoRoot: dir,
      deployment: {
        adapter: 'local_docker',
        startCommand: 'node index.js',
        port: 3000,
        healthPath: '/health',
        businessRoutes: [],
      },
    });

    expect(upstream.url.toString()).toBe('http://127.0.0.1:45123/');
    const runArgs = dockerCalls.find((c) => c[0] === 'run')!;
    expect(runArgs).toContain('antflow-sandbox:latest');
    const envIdx = runArgs.indexOf('--env-file');
    expect(envIdx).toBeGreaterThan(-1);
    expect(runArgs[envIdx + 1]).toContain('.env.sandbox');
  });

  it('uses manifest.sandboxBuild.baseImage or targetImageBuilder tag and materializes vaulted .env as 0o600 temp file cleaned up on stop', async () => {
    const { dir, sha } = makeGitRepo({
      'package.json': '{"name":"demo","version":"1.0.0"}',
      'index.js': 'console.log("ok");\n',
    });

    const vaultCrypto = createVaultCrypto({ inMemory: true });
    const encrypted = encryptTargetDotEnv(vaultCrypto, 'INTERNAL_API_KEY=super-secret-value-1234\n');
    const manifest = targetManifestSchema.parse({
      targetId: 'demo-app',
      displayName: 'Demo App',
      repoRef: 'https://github.com/example/demo-app',
      runtime: {
        language: 'node_ts',
        startCommand: 'node index.js',
        testCommand: 'npm test',
      },
      sandboxBuild: {
        baseImage: 'python:3.12-slim',
      },
      deployment: {
        adapter: 'local_docker',
        startCommand: 'node index.js',
        port: 8080,
        healthPath: '/health',
        businessRoutes: [],
      },
    });

    let capturedEnvPath = '';
    let capturedMode = 0;
    let capturedContent = '';
    const dockerCalls: string[][] = [];

    const imageBuilder = new TargetSandboxImageBuilder({
      dockerExec: async (args) => {
        if (args[0] === 'info') return { stdout: 'ok', stderr: '' };
        if (args[0] === 'image' && args[1] === 'inspect') return { stdout: '[]', stderr: '' };
        return { stdout: '', stderr: '' };
      },
    });

    const dep = createLocalDockerDeployment({
      targetImageBuilder: imageBuilder,
      vaultCrypto,
      targetsRepo: {
        getByTargetId: async () => ({ manifest } as unknown as SecurityTargetRecord),
        getEncryptedEnv: async () => encrypted.encryptedEnvText,
      },
      dockerExec: async (args) => {
        dockerCalls.push(args);
        if (args[0] === 'run') {
          const idx = args.indexOf('--env-file');
          if (idx >= 0) {
            capturedEnvPath = args[idx + 1]!;
            capturedMode = statSync(capturedEnvPath).mode & 0o777;
            capturedContent = readFileSync(capturedEnvPath, 'utf-8');
          }
          return 'cid-cand-1';
        }
        if (args[0] === 'port') return '127.0.0.1:45999';
        return '';
      },
      fetchImpl: async () => new Response('ok', { status: 200 }),
    });

    const candidate = await dep.startCandidate(
      {
        orgId: 'org-1',
        targetId: 'demo-app',
        repoRoot: dir,
        deployment: manifest.deployment!,
      },
      dir,
      sha,
    );

    expect(candidate.commitSha).toBe(sha);
    const runArgs = dockerCalls.find((c) => c[0] === 'run')!;
    expect(runArgs.some((a) => a.startsWith('antflow-target-demo-app:'))).toBe(true);
    expect(capturedEnvPath).not.toContain(dir);
    expect(capturedMode).toBe(0o600);
    expect(capturedContent).toContain('INTERNAL_API_KEY=super-secret-value-1234');
    expect(existsSync(capturedEnvPath)).toBe(true);

    await dep.stopCandidate({ orgId: 'org-1', targetId: 'demo-app' });
    expect(existsSync(capturedEnvPath)).toBe(false);
  });

  it('buildDeploymentRunArgs preserves hardened flags and loopback port binding', () => {
    const args = buildDeploymentRunArgs({
      image: 'antflow-sandbox:latest',
      containerName: 'antflow-dep-test',
      hostDir: '/tmp/app',
      deployment: {
        adapter: 'local_docker',
        buildCommand: 'npm run build',
        startCommand: 'node dist/index.js',
        port: 3000,
        healthPath: '/health',
        businessRoutes: [],
      },
      labels: { 'antflow.variant': 'stable' },
      envFilePath: '/tmp/env-0600.env',
    });
    expect(args).toContain('--read-only');
    expect(args).toContain('--cap-drop=ALL');
    expect(args).toContain('--env-file');
    expect(args).toContain('127.0.0.1::3000');
    expect(args.slice(-3)).toEqual(['sh', '-c', 'npm run build && node dist/index.js']);
  });
});
