import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SandboxExecutor, SandboxServiceOptions } from '../../../engine/sandbox/dockerSandbox';
import { resolveSidecarEnvAssignments, type StartSidecarsFn } from '../../../engine/sandbox/sidecars';
import { parseDotEnvText } from '../../../platform/targets/targetEnvVault';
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

  it('boots sidecars before members on the same internal network, injects merged env, and tears down in order', async () => {
    const events: string[] = [];
    const started: SandboxServiceOptions[] = [];
    const sidecarSecret = 'supersecretpgpw123456';
    const sidecarUrl = `postgresql://antflow:${sidecarSecret}@postgres:5432/app`;

    const sandbox: SandboxExecutor = {
      run: vi.fn(),
      checkHealth: vi.fn(),
      createSystemNetwork: vi.fn(async () => {
        events.push('network_create');
        return {
          name: 'antflow-sys-0123456789abcdef',
          remove: vi.fn(async () => {
            events.push('network_remove');
          }),
        };
      }),
      startService: vi.fn(async (o: SandboxServiceOptions) => {
        started.push(o);
        events.push(`member_start:${o.aliases?.[0] ?? ''}`);
        return {
          containerId: 'c'.repeat(12),
          stop: vi.fn(async () => {
            events.push(`member_stop:${o.aliases?.[0] ?? ''}`);
          }),
          logsTail: async () => `app failed with ${sidecarUrl} and ORG_TOKEN_ABCDEF`,
        };
      }),
    } as unknown as SandboxExecutor;

    const startSidecarsMock = vi.fn<StartSidecarsFn>(async (input) => {
      events.push(`sidecars_start:${input.internalNetwork}:${input.specs.map((s) => s.kind).join(',')}`);
      return {
        urls: { postgres: sidecarUrl },
        secrets: [sidecarSecret, sidecarUrl],
        envFor: (keys) => resolveSidecarEnvAssignments({ postgres: sidecarUrl }, keys),
        logsTail: async () => '',
        stop: vi.fn(async () => {
          events.push('sidecars_stop');
        }),
      };
    });

    const m = members();
    writeFileSync(
      m.list[0]!.runtime.envFilePath!,
      'DATABASE_URL=postgres://stale:stale@localhost/old\nOVERRIDE_ME=from_file\n',
    );
    writeFileSync(m.list[1]!.runtime.envFilePath!, 'TOKEN_LEDGER=x\nDATABASE_URL=sqlite:///tmp/ledger.db\n');

    const probe = vi.fn(async () => ({ ok: true as const, responses: [], healthAliveAfter: true }));
    const inst = await openSystemInstance({
      sandbox,
      clock: { now: () => new Date('2026-12-01T00:00:00.000Z') },
      members: [
        {
          ...m.list[0]!,
          services: [{ kind: 'postgres', initSql: 'db/init.sql' }],
          sidecarEnvKeys: ['PRIMARY_DB_URL'],
          extraEnv: { OVERRIDE_ME: 'from_extra', EXTRA_ONLY: 'yes' },
        },
        // Declares no sidecar: it keeps its own DATABASE_URL on a shared system.
        m.list[1]!,
      ],
      aliases: { aliasesByMember: { edge: ['edge'], ledger: ['ledger'] }, unresolved: [] },
      scratchRoot: m.scratch,
      probe: probe as never,
      startSidecars: startSidecarsMock,
    });

    expect(events.slice(0, 4)).toEqual([
      'network_create',
      'sidecars_start:antflow-sys-0123456789abcdef:postgres',
      'member_start:edge',
      'member_start:ledger',
    ]);
    expect(startSidecarsMock).toHaveBeenCalledTimes(1);
    expect(startSidecarsMock.mock.calls[0]![0].specs).toEqual([
      { kind: 'postgres', initSql: 'db/init.sql', repoRoot: m.list[0]!.appRoot },
    ]);

    const edgeEnvPath = started[0]!.envFilePath!;
    const ledgerEnvPath = started[1]!.envFilePath!;
    expect(edgeEnvPath).not.toBe(m.list[0]!.runtime.envFilePath);
    expect(statSync(edgeEnvPath).mode & 0o777).toBe(0o600);
    expect(parseDotEnvText(readFileSync(edgeEnvPath, 'utf-8')).envMap).toEqual({
      EXTRA_ONLY: 'yes',
      OVERRIDE_ME: 'from_file',
      DATABASE_URL: sidecarUrl,
      PRIMARY_DB_URL: sidecarUrl,
    });
    expect(parseDotEnvText(readFileSync(ledgerEnvPath, 'utf-8')).envMap).toEqual({
      TOKEN_LEDGER: 'x',
      DATABASE_URL: 'sqlite:///tmp/ledger.db',
    });

    await inst.close();
    expect(events.slice(4)).toEqual([
      'member_stop:edge',
      'member_stop:ledger',
      'sidecars_stop',
      'network_remove',
    ]);
    expect(existsSync(edgeEnvPath)).toBe(false);
    expect(existsSync(ledgerEnvPath)).toBe(false);
  });

  it('redacts sidecar credentials on member readiness failure and frees slot on sidecar or boot failure', async () => {
    const slots = new AsyncSemaphore(1);
    const sidecarSecret = 'sidecarpw99887766';
    const sidecarUrl = `postgresql://antflow:${sidecarSecret}@postgres:5432/app`;
    const events: string[] = [];

    const m = members();
    const failStartSidecars: StartSidecarsFn = async () => {
      throw new Error('sidecar failed');
    };
    await expect(
      openSystemInstance({
        sandbox: fakeSandbox().sandbox,
        clock: { now: () => new Date('2026-12-01T00:00:00.000Z') },
        members: [{ ...m.list[0]!, services: [{ kind: 'postgres' }] }],
        aliases: { aliasesByMember: {}, unresolved: [] },
        scratchRoot: m.scratch,
        slots,
        startSidecars: failStartSidecars,
      }),
    ).rejects.toThrow('sidecar failed');

    const sandbox: SandboxExecutor = {
      run: vi.fn(),
      checkHealth: vi.fn(),
      createSystemNetwork: vi.fn(async () => ({
        name: 'antflow-sys-0123456789abcdef',
        remove: vi.fn(async () => {
          events.push('network_remove');
        }),
      })),
      startService: vi.fn(async () => ({
        containerId: 'c'.repeat(12),
        stop: vi.fn(async () => {
          events.push('member_stop');
        }),
        logsTail: async () => `cannot connect to ${sidecarUrl} with ORG_SECRET_XYZ`,
      })),
    } as unknown as SandboxExecutor;

    let errorMessage = '';
    try {
      await openSystemInstance({
        sandbox,
        clock: { now: () => new Date('2026-12-01T00:00:00.000Z') },
        members: [{ ...m.list[0]!, services: [{ kind: 'postgres' }] }],
        aliases: { aliasesByMember: {}, unresolved: [] },
        scratchRoot: m.scratch,
        slots,
        redactor: { redact: (t: string) => t.replace('ORG_SECRET_XYZ', '[REDACTED]'), redactObject: <T>(o: T) => o },
        probe: (async () => {
          throw new Error(`timeout hitting ${sidecarSecret}`);
        }) as never,
        startSidecars: async () => ({
          urls: { postgres: sidecarUrl },
          secrets: [sidecarSecret, sidecarUrl],
          envFor: (keys) => resolveSidecarEnvAssignments({ postgres: sidecarUrl }, keys),
          logsTail: async () => '',
          stop: vi.fn(async () => {
            events.push('sidecars_stop');
          }),
        }),
      });
    } catch (error) {
      errorMessage = (error as Error).message;
    }

    expect(errorMessage).toContain('did not become ready');
    expect(errorMessage).not.toContain(sidecarSecret);
    expect(errorMessage).not.toContain(sidecarUrl);
    expect(errorMessage).not.toContain('ORG_SECRET_XYZ');
    expect(errorMessage).toContain('[REDACTED]');
    expect(events).toEqual(['member_stop', 'sidecars_stop', 'network_remove']);

    // Slot was freed on both failures: a new instance can acquire immediately.
    const fAfter = fakeSandbox();
    const okInst = await openSystemInstance({
      sandbox: fAfter.sandbox,
      clock: { now: () => new Date('2026-12-01T00:00:00.000Z') },
      members: members().list,
      aliases: { aliasesByMember: {}, unresolved: [] },
      scratchRoot: m.scratch,
      probe: fAfter.probe as never,
      slots,
    });
    await okInst.close();
  });

  it('rejects conflicting initSql for the same sidecar kind across members and blocked extraEnv keys', async () => {
    const f = fakeSandbox();
    const m = members();
    await expect(
      openSystemInstance({
        sandbox: f.sandbox,
        clock: { now: () => new Date('2026-12-01T00:00:00.000Z') },
        members: [
          { ...m.list[0]!, services: [{ kind: 'postgres', initSql: 'db/a.sql' }] },
          { ...m.list[1]!, services: [{ kind: 'postgres', initSql: 'db/b.sql' }] },
        ],
        aliases: { aliasesByMember: {}, unresolved: [] },
        scratchRoot: m.scratch,
        probe: f.probe as never,
      }),
    ).rejects.toThrow(/Conflicting initSql/);

    await expect(
      openSystemInstance({
        sandbox: f.sandbox,
        clock: { now: () => new Date('2026-12-01T00:00:00.000Z') },
        members: [{ ...m.list[0]!, extraEnv: { LD_PRELOAD: '/tmp/evil.so' } }],
        aliases: { aliasesByMember: {}, unresolved: [] },
        scratchRoot: m.scratch,
        probe: f.probe as never,
      }),
    ).rejects.toThrow(/LD_PRELOAD.*not allowed/);
  });
});
