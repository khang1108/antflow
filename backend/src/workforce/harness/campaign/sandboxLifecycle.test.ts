import { existsSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ValidationError } from '../../../core/errors';
import { buildDockerRunArgs, type SandboxExecutor, type SandboxServiceOptions } from '../../../engine/sandbox/dockerSandbox';
import type { probeRunningService } from '../../roles/arbiter/arbiter';
import { createSandboxLifecycle } from './sandboxLifecycle';

const ID = 'a'.repeat(64);

describe('design §3.2 — exploration instance stays network-isolated', () => {
  it('runs the service detached with --network=none, and probes join only its namespace', () => {
    const service = buildDockerRunArgs({ image: 'img', command: ['node', 'index.js'], hostWorkdir: '/w', containerName: 's', detached: true, env: { PORT: '3000' } });
    expect(service).toContain('-d');
    expect(service).toContain('--network=none');
    expect(service).not.toContain('-p');

    const runner = buildDockerRunArgs({ image: 'img', command: ['node', 'r.mjs'], hostWorkdir: '/r', containerName: 'r', joinNetworkOf: ID });
    expect(runner).toContain(`--network=container:${ID}`);
    expect(runner).not.toContain('--network=none');
    expect(runner).toEqual(expect.arrayContaining(['--cap-drop=ALL', '--read-only', '--security-opt=no-new-privileges']));
  });

  it('refuses a joinNetworkOf that is not a container id, and a blocked env key', () => {
    expect(() => buildDockerRunArgs({ image: 'img', command: ['x'], hostWorkdir: '/r', containerName: 'r', joinNetworkOf: 'host' })).toThrow(ValidationError);
    expect(() =>
      buildDockerRunArgs({ image: 'img', command: ['x'], hostWorkdir: '/r', containerName: 'r', detached: true, env: { NODE_OPTIONS: '--require x' } }),
    ).toThrow(ValidationError);
  });
});

describe('design §3.2 — exploration instance lifecycle', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function setup(probeImpl?: typeof probeRunningService) {
    const appRoot = mkdtempSync(path.join(os.tmpdir(), 'lc-app-'));
    const scratchRoot = mkdtempSync(path.join(os.tmpdir(), 'lc-scratch-'));
    dirs.push(appRoot, scratchRoot);
    writeFileSync(path.join(appRoot, 'index.js'), 'original');
    mkdirSync(path.join(appRoot, '.git'));
    const started: SandboxServiceOptions[] = [];
    const stop = vi.fn(async () => undefined);
    const sandbox: SandboxExecutor = {
      run: vi.fn(),
      checkHealth: async () => ({ status: 'ok' }),
      startService: async (options) => {
        started.push(options);
        return { containerId: ID, stop };
      },
    };
    const probe = vi.fn<typeof probeRunningService>(probeImpl ?? (async () => ({ ok: true, responses: [], healthAliveAfter: true })));
    const lifecycle = createSandboxLifecycle({ scratchRoot, probe });
    const runtime = { startCommand: 'node index.js', healthUrl: 'http://127.0.0.1:4100/health' };
    return { appRoot, sandbox, started, stop, probe, lifecycle, runtime };
  }

  it('boots on a private copy of the worktree, probes the same container, and cleans up on close', async () => {
    const { appRoot, sandbox, started, stop, probe, lifecycle, runtime } = setup();
    const instance = await lifecycle.openExplorationInstance({ sandbox, appRoot, runtime });

    const workdir = started[0]!.hostWorkdir;
    expect(workdir).not.toBe(appRoot);
    expect(started[0]!.env).toEqual({ PORT: '4100' });
    expect(existsSync(path.join(workdir, '.git'))).toBe(false);
    // Drift on the exploration copy never reaches the worktree confirmation runs use.
    writeFileSync(path.join(workdir, 'index.js'), 'drifted');
    expect(readFileSync(path.join(appRoot, 'index.js'), 'utf-8')).toBe('original');

    await instance.probe([{ method: 'GET', path: '/a' }]);
    await instance.probe([{ method: 'GET', path: '/b' }]);
    expect(probe.mock.calls.map((call) => call[1].serviceContainerId)).toEqual([ID, ID, ID]);
    expect(probe.mock.calls[0]![1].requests).toEqual([{ method: 'GET', path: '/health' }]);

    await instance.close();
    await instance.close();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(existsSync(workdir)).toBe(false);
  });

  it('tears the container and copy down when the instance never becomes healthy', async () => {
    const { appRoot, sandbox, started, stop, lifecycle, runtime } = setup(async () => {
      throw new ValidationError('Scenario failed: boot_failed');
    });
    await expect(lifecycle.openExplorationInstance({ sandbox, appRoot, runtime })).rejects.toThrow(/boot_failed/);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(existsSync(started[0]!.hostWorkdir)).toBe(false);
  });

  it('refuses an executor without long-lived services (e.g. the local fallback)', async () => {
    const { appRoot, lifecycle, runtime } = setup();
    const sandbox: SandboxExecutor = { run: vi.fn(), checkHealth: async () => ({ status: 'ok' }) };
    await expect(lifecycle.openExplorationInstance({ sandbox, appRoot, runtime })).rejects.toThrow(ValidationError);
  });
});
