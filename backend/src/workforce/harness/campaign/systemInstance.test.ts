import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SandboxExecutor, SandboxServiceOptions } from '../../../engine/sandbox/dockerSandbox';
import { AsyncSemaphore } from '../../../core/queue/asyncSemaphore';
import { openSystemInstance } from './systemInstance';

describe('openSystemInstance (design §14.4, §14.11 invariant 3)', () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  });
  const tmp = () => {
    const d = mkdtempSync(path.join(os.tmpdir(), 'antflow-sysinst-'));
    dirs.push(d);
    return d;
  };

  function fakeSandbox(failReadyFor?: string) {
    const started: SandboxServiceOptions[] = [];
    const stops = vi.fn(async () => {});
    const removeNet = vi.fn(async () => {});
    const sandbox: SandboxExecutor = {
      run: vi.fn(),
      checkHealth: vi.fn(),
      startService: vi.fn(async (o: SandboxServiceOptions) => {
        started.push(o);
        return { containerId: 'c'.repeat(12), stop: stops, logsTail: async () => 'boom SECRET_TOKEN_123456789' };
      }),
      createSystemNetwork: vi.fn(async () => ({ name: 'antflow-sys-0123456789abcdef', remove: removeNet })),
    } as unknown as SandboxExecutor;
    const probe = vi.fn(async (_s: SandboxExecutor, input: { systemMember?: { host: string } }) => {
      if (input.systemMember?.host === failReadyFor) throw new Error('boot_failed');
      return { ok: true as const, responses: [], healthAliveAfter: true };
    });
    return { sandbox, started, stops, removeNet, probe };
  }

  function members() {
    const scratch = tmp();
    const mk = (id: string) => {
      const root = tmp();
      writeFileSync(path.join(root, 'index.js'), '');
      const envFile = path.join(scratch, `${id}.env`);
      writeFileSync(envFile, `TOKEN_${id.toUpperCase().replace(/-/g, '_')}=x\n`);
      return { targetId: id, appRoot: root, runtime: { startCommand: 'node index.js', healthUrl: 'http://127.0.0.1:3000/healthz', envFilePath: envFile } };
    };
    return { scratch, list: [mk('edge'), mk('ledger')] };
  }

  it('gives each member only its own env file and aliases, on the harness network', async () => {
    const f = fakeSandbox();
    const m = members();
    const inst = await openSystemInstance({
      sandbox: f.sandbox,
      clock: { now: () => new Date("2026-12-01T00:00:00.000Z") },
      members: m.list,
      aliases: { aliasesByMember: { edge: ['edge'], ledger: ['ledger', 'ledger-svc'] }, unresolved: [] },
      scratchRoot: m.scratch,
      probe: f.probe as never,
    });
    expect(f.started.map((s) => [s.envFilePath, s.aliases, s.internalNetwork])).toEqual([
      [m.list[0]!.runtime.envFilePath, ['edge'], 'antflow-sys-0123456789abcdef'],
      [m.list[1]!.runtime.envFilePath, ['ledger', 'ledger-svc'], 'antflow-sys-0123456789abcdef'],
    ]);
    // Never the worktree itself: a private copy is mounted.
    expect(f.started.every((s, i) => s.hostWorkdir !== m.list[i]!.appRoot)).toBe(true);
    await expect(inst.probe('not-a-member', [])).rejects.toThrow();
    await inst.close();
    await inst.close();
    expect(f.stops).toHaveBeenCalledTimes(2);
    expect(f.removeNet).toHaveBeenCalledTimes(1);
  });

  it('holds one sandbox slot per whole instance until close, and frees it on a failed boot (§14.9, review F5)', async () => {
    const slots = new AsyncSemaphore(1);
    const open = (f: ReturnType<typeof fakeSandbox>) => {
      const m = members();
      return openSystemInstance({
        sandbox: f.sandbox,
        clock: { now: () => new Date('2026-12-01T00:00:00.000Z') },
        members: m.list,
        aliases: { aliasesByMember: {}, unresolved: [] },
        scratchRoot: m.scratch,
        probe: f.probe as never,
        slots,
      });
    };
    const first = await open(fakeSandbox());
    const second = fakeSandbox();
    let secondOpened = false;
    const pending = open(second).then((inst) => {
      secondOpened = true;
      return inst;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    // Two members, one slot: the second instance has not booted a single container yet.
    expect(secondOpened).toBe(false);
    expect(second.started).toHaveLength(0);
    await first.close();
    const inst = await pending;
    expect(second.started).toHaveLength(2);
    await inst.close();

    await expect(open(fakeSandbox('ledger'))).rejects.toThrow();
    const afterFailure = await open(fakeSandbox());
    await afterFailure.close();
  });

  it('tears everything down and redacts the log tail when a member never becomes ready', async () => {
    const f = fakeSandbox('ledger');
    const m = members();
    await expect(
      openSystemInstance({
        sandbox: f.sandbox,
        clock: { now: () => new Date("2026-12-01T00:00:00.000Z") },
        members: m.list,
        aliases: { aliasesByMember: {}, unresolved: [] },
        scratchRoot: m.scratch,
        probe: f.probe as never,
        redactor: { redact: (t: string) => t.replace('SECRET_TOKEN_123456789', '[REDACTED]'), redactObject: <T>(o: T) => o } as never,
      }),
    ).rejects.toThrow(/ledger.*did not become ready[\s\S]*\[REDACTED\]/);
    expect(f.stops).toHaveBeenCalledTimes(2);
    expect(f.removeNet).toHaveBeenCalledTimes(1);
  });
});
