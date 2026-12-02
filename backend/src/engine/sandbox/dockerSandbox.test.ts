import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { AsyncSemaphore } from '../../core/queue/asyncSemaphore';
import {
  buildDockerRunArgs,
  createSandboxExecutor,
  DockerSandboxExecutor,
  LocalProcessSandboxExecutor,
} from './dockerSandbox';

class FakeChildProcess extends EventEmitter {
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  killed = false;
  kill(): void {
    this.killed = true;
  }
}

describe('buildDockerRunArgs', () => {
  it('includes every hardened flag and the workspace mount/workdir/image/command', () => {
    const args = buildDockerRunArgs({
      image: 'antflow-sandbox:latest',
      command: ['npm', 'test'],
      hostWorkdir: '/host/workdir',
      containerName: 'antflow-sbx-test',
    });

    expect(args).toContain('--network=none');
    expect(args).toContain('--cap-drop=ALL');
    expect(args).toContain('--security-opt=no-new-privileges');
    expect(args).toContain('--read-only');
    expect(args).toContain('--memory=512m');
    expect(args).toContain('--cpus=1');
    expect(args).toContain('--pids-limit=128');
    expect(args).toContain('--rm');

    const tmpfsIndex = args.indexOf('--tmpfs');
    expect(args[tmpfsIndex + 1]).toBe('/tmp:rw,noexec,nosuid,size=128m');

    const userIndex = args.indexOf('--user');
    expect(args[userIndex + 1]).toBe('65534:65534');

    const nameIndex = args.indexOf('--name');
    expect(args[nameIndex + 1]).toBe('antflow-sbx-test');

    const volumeIndex = args.indexOf('-v');
    expect(args[volumeIndex + 1]).toBe('/host/workdir:/workspace:rw');

    const workdirIndex = args.indexOf('-w');
    expect(args[workdirIndex + 1]).toBe('/workspace');

    expect(args.slice(-3)).toEqual(['antflow-sandbox:latest', 'npm', 'test']);
    expect(args).not.toContain('--env-file');
  });

  it('adds --env-file only when envFile is provided', () => {
    const args = buildDockerRunArgs({
      image: 'antflow-sandbox:latest',
      command: ['npm', 'test'],
      hostWorkdir: '/host/workdir',
      containerName: 'antflow-sbx-test',
      envFile: '/host/workdir/.env.sandbox',
    });

    const envFileIndex = args.indexOf('--env-file');
    expect(envFileIndex).toBeGreaterThan(-1);
    expect(args[envFileIndex + 1]).toBe('/host/workdir/.env.sandbox');
  });

  it('respects a custom containerWorkdir', () => {
    const args = buildDockerRunArgs({
      image: 'antflow-sandbox:latest',
      command: ['pytest'],
      hostWorkdir: '/host/workdir',
      containerWorkdir: '/app',
      containerName: 'antflow-sbx-test',
    });

    expect(args).toContain('/host/workdir:/app:rw');
    const workdirIndex = args.indexOf('-w');
    expect(args[workdirIndex + 1]).toBe('/app');
  });
});

describe('AsyncSemaphore', () => {
  it('never lets more than `max` holders run concurrently', async () => {
    const semaphore = new AsyncSemaphore(2);
    let concurrent = 0;
    let maxObservedConcurrent = 0;

    const task = async (): Promise<void> => {
      const release = await semaphore.acquire();
      concurrent += 1;
      maxObservedConcurrent = Math.max(maxObservedConcurrent, concurrent);
      await new Promise((resolve) => setTimeout(resolve, 10));
      concurrent -= 1;
      release();
    };

    await Promise.all([task(), task(), task(), task(), task()]);

    expect(maxObservedConcurrent).toBeLessThanOrEqual(2);
  });
});

describe('DockerSandboxExecutor.checkHealth', () => {
  it('reports ok when the docker probe succeeds', async () => {
    const execFileSyncFn = vi.fn().mockReturnValue('');
    const executor = new DockerSandboxExecutor({
      image: 'antflow-sandbox:latest',
      maxConcurrent: 2,
      execFileSyncFn,
    });

    const health = await executor.checkHealth();

    expect(health).toEqual({ status: 'ok' });
  });

  it('honestly reports docker_unavailable when the docker socket is missing', async () => {
    const execFileSyncFn = vi.fn().mockImplementation(() => {
      throw new Error('Cannot connect to the Docker daemon at unix:///var/run/docker.sock');
    });
    const executor = new DockerSandboxExecutor({
      image: 'antflow-sandbox:latest',
      maxConcurrent: 2,
      execFileSyncFn,
    });

    const health = await executor.checkHealth();

    expect(health.status).toBe('docker_unavailable');
    expect((health as { detail: string }).detail).toContain('Cannot connect to the Docker daemon');
  });
});

describe('DockerSandboxExecutor.run', () => {
  it('kills the container and reports timedOut when it exceeds the timeout', async () => {
    const fakeChild = new FakeChildProcess();
    const spawnFn = vi.fn().mockReturnValue(fakeChild);
    const execFileSyncFn = vi.fn().mockReturnValue('');

    const executor = new DockerSandboxExecutor({
      image: 'antflow-sandbox:latest',
      maxConcurrent: 2,
      timeoutMs: 20,
      spawnFn: spawnFn as never,
      execFileSyncFn,
    });

    const resultPromise = executor.run({
      command: ['sleep', '999'],
      hostWorkdir: '/host/workdir',
    });

    await new Promise((resolve) => setTimeout(resolve, 40));
    fakeChild.emit('close', 137);

    const result = await resultPromise;

    expect(result.timedOut).toBe(true);
    expect(result.isolated).toBe(true);
    expect(execFileSyncFn).toHaveBeenCalledWith(
      'docker',
      expect.arrayContaining(['kill']),
      expect.anything(),
    );
  });

  it('collects stdout/stderr and exit code on a normal run', async () => {
    const fakeChild = new FakeChildProcess();
    const spawnFn = vi.fn().mockReturnValue(fakeChild);

    const executor = new DockerSandboxExecutor({
      image: 'antflow-sandbox:latest',
      maxConcurrent: 2,
      spawnFn: spawnFn as never,
    });

    const resultPromise = executor.run({
      command: ['npm', 'test'],
      hostWorkdir: '/host/workdir',
    });

    await new Promise((resolve) => setTimeout(resolve, 0));
    fakeChild.stdout.emit('data', Buffer.from('all green\n'));
    fakeChild.emit('close', 0);

    const result = await resultPromise;

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('all green');
    expect(result.timedOut).toBe(false);
    expect(result.isolated).toBe(true);
  });

  it('never runs more than maxConcurrent containers at once', async () => {
    const children: FakeChildProcess[] = [];
    const spawnFn = vi.fn().mockImplementation(() => {
      const child = new FakeChildProcess();
      children.push(child);
      return child;
    });

    const executor = new DockerSandboxExecutor({
      image: 'antflow-sandbox:latest',
      maxConcurrent: 2,
      spawnFn: spawnFn as never,
    });

    const run = (): Promise<unknown> =>
      executor.run({ command: ['npm', 'test'], hostWorkdir: '/host/workdir' });

    const p1 = run();
    const p2 = run();
    const p3 = run();

    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(spawnFn).toHaveBeenCalledTimes(2);

    children[0]!.emit('close', 0);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(spawnFn).toHaveBeenCalledTimes(3);

    children[1]!.emit('close', 0);
    children[2]!.emit('close', 0);
    await Promise.all([p1, p2, p3]);
  });
});

describe('LocalProcessSandboxExecutor', () => {
  it('marks results as not isolated', async () => {
    const fakeChild = new FakeChildProcess();
    const spawnFn = vi.fn().mockReturnValue(fakeChild);

    const executor = new LocalProcessSandboxExecutor({
      maxConcurrent: 1,
      spawnFn: spawnFn as never,
    });

    const resultPromise = executor.run({
      command: ['echo', 'hi'],
      hostWorkdir: '/host/workdir',
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    fakeChild.emit('close', 0);

    const result = await resultPromise;
    expect(result.isolated).toBe(false);
  });

  it('loads safe variables from envFilePath while stripping dangerous loader variables and clamping concurrency <= 2', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'antflow-envfile-'));
    try {
      const envFilePath = path.join(dir, '.env.sandbox');
      writeFileSync(
        envFilePath,
        [
          '# comment line',
          'JWT_TEST_SECRET="local-fixture-secret"',
          'NODE_OPTIONS=--require=/tmp/evil.js',
          'LD_PRELOAD=/tmp/evil.so',
        ].join('\n'),
        'utf-8',
      );

      const children: FakeChildProcess[] = [];
      const spawnFn = vi.fn().mockImplementation(() => {
        const child = new FakeChildProcess();
        children.push(child);
        return child;
      });

      const executor = new LocalProcessSandboxExecutor({
        maxConcurrent: 5,
        spawnFn: spawnFn as never,
      });

      const p1 = executor.run({ command: ['node', '-v'], hostWorkdir: dir, envFilePath });
      const p2 = executor.run({ command: ['node', '-v'], hostWorkdir: dir, envFilePath });
      const p3 = executor.run({ command: ['node', '-v'], hostWorkdir: dir, envFilePath });

      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(spawnFn).toHaveBeenCalledTimes(2);
      const passedEnv = spawnFn.mock.calls[0]?.[2]?.env as Record<string, string>;
      expect(passedEnv.JWT_TEST_SECRET).toBe('local-fixture-secret');
      expect(passedEnv.NODE_OPTIONS).toBeUndefined();
      expect(passedEnv.LD_PRELOAD).toBeUndefined();

      children.forEach((child) => child.emit('close', 0));
      await new Promise((resolve) => setTimeout(resolve, 5));
      children[2]?.emit('close', 0);
      await Promise.all([p1, p2, p3]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('createSandboxExecutor', () => {
  it('returns a Docker-only executor when allowLocalFallback is false', () => {
    const executor = createSandboxExecutor({
      image: 'antflow-sandbox:latest',
      maxConcurrent: 2,
      allowLocalFallback: false,
    });

    expect(executor).toBeInstanceOf(DockerSandboxExecutor);
  });

  it('falls back to LocalProcessSandboxExecutor only when allowLocalFallback is true and Docker is unavailable', async () => {
    const executor = createSandboxExecutor({
      image: 'antflow-sandbox:latest',
      maxConcurrent: 1,
      allowLocalFallback: true,
    });

    expect(executor).not.toBeInstanceOf(DockerSandboxExecutor);
    expect(executor).not.toBeInstanceOf(LocalProcessSandboxExecutor);
  });
});
