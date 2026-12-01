import { describe, expect, it, vi } from 'vitest';
import { buildDockerRunArgs, DockerSandboxExecutor } from './dockerSandbox';
import { deriveSystemAliases, newSystemNetworkName, SYSTEM_NETWORK_PATTERN } from './systemNetwork';

const base = { image: 'antflow-sandbox:latest', command: ['node', 'x.js'], hostWorkdir: '/w', containerName: 'antflow-sbx-t' };

describe('system network argv (design §14.11 invariants 1-2)', () => {
  it('swaps only --network=none for the harness network and keeps every other hardened flag', () => {
    const name = newSystemNetworkName();
    const plain = buildDockerRunArgs(base);
    const sys = buildDockerRunArgs({ ...base, internalNetwork: name, aliases: ['ledger', 'paymesh-ledger'] });
    expect(sys).toContain(`--network=${name}`);
    expect(sys).not.toContain('--network=none');
    expect(sys).toEqual(expect.arrayContaining(['--network-alias=ledger', '--network-alias=paymesh-ledger']));
    expect(sys.filter((a) => a.startsWith('--network=')).length).toBe(1);
    for (const flag of plain.filter((a) => a !== '--network=none' && a !== 'antflow-sbx-t')) expect(sys).toContain(flag);
  });

  it.each(['host', 'bridge', 'none', 'container:abc', 'antflow-sys-XYZ', 'antflow-sys-0123', 'my-net'])(
    'refuses a network name the harness did not generate: %s',
    (name) => {
      expect(() => buildDockerRunArgs({ ...base, internalNetwork: name })).toThrow();
    },
  );

  it('refuses bad aliases, aliases without a network, and namespace + network together', () => {
    const name = newSystemNetworkName();
    expect(() => buildDockerRunArgs({ ...base, internalNetwork: name, aliases: ['Bad_Host'] })).toThrow();
    expect(() => buildDockerRunArgs({ ...base, internalNetwork: name, aliases: ['a --privileged'] })).toThrow();
    expect(() => buildDockerRunArgs({ ...base, internalNetwork: name, aliases: ['host'] })).toThrow();
    expect(() => buildDockerRunArgs({ ...base, internalNetwork: name, aliases: ['bridge'] })).toThrow();
    expect(() => buildDockerRunArgs({ ...base, internalNetwork: name, aliases: ['a..b'] })).toThrow();
    expect(buildDockerRunArgs({ ...base, internalNetwork: name, aliases: ['paymesh-ledger.internal'] })).toContain(
      '--network-alias=paymesh-ledger.internal',
    );
    expect(() => buildDockerRunArgs({ ...base, aliases: ['ledger'] })).toThrow();
    expect(() => buildDockerRunArgs({ ...base, internalNetwork: name, joinNetworkOf: 'a'.repeat(12) })).toThrow();
  });

  it('creates networks only as --internal with a harness name', async () => {
    const execFileSyncFn = vi.fn(() => Buffer.from(''));
    const exec = new DockerSandboxExecutor({ image: 'i', maxConcurrent: 1, execFileSyncFn: execFileSyncFn as never });
    const net = await exec.createSystemNetwork();
    expect(net.name).toMatch(SYSTEM_NETWORK_PATTERN);
    const args = (execFileSyncFn.mock.calls[0] as unknown as [string, string[]])[1];
    expect(args.slice(0, 3)).toEqual(['network', 'create', '--internal']);
    expect(args.at(-1)).toBe(net.name);
    await net.remove();
    await net.remove();
    expect(execFileSyncFn.mock.calls.filter((c) => (c as unknown as [string, string[]])[1][1] === 'rm')).toHaveLength(1);
  });
});

describe('deriveSystemAliases (design §14.4)', () => {
  const links = [
    { producerTargetId: 'paymesh-edge', consumerTargetId: 'paymesh-ledger' },
    { producerTargetId: 'paymesh-edge', consumerTargetId: 'paymesh-partner-hub' },
  ];

  it('maps peer hosts from member env to the callee, always aliases each member by targetId', () => {
    const plan = deriveSystemAliases(
      [
        { targetId: 'paymesh-edge', env: { LEDGER_URL: 'http://ledger:3002', HUB_BASE_URL: 'http://partner-hub:3003/v1', PORT: '3001' } },
        { targetId: 'paymesh-ledger', env: {} },
        { targetId: 'paymesh-partner-hub', env: {} },
      ],
      links,
    );
    expect(plan.aliasesByMember).toEqual({
      'paymesh-edge': ['paymesh-edge'],
      'paymesh-ledger': ['ledger', 'paymesh-ledger'],
      'paymesh-partner-hub': ['partner-hub', 'paymesh-partner-hub'],
    });
    expect(plan.unresolved).toEqual([]);
  });

  it('reports instead of guessing: external, ambiguous and invalid pins; a pin wins', () => {
    const plan = deriveSystemAliases(
      [
        {
          targetId: 'paymesh-edge',
          env: {
            STRIPE_URL: 'https://api.stripe.com',
            CORE_URL: 'http://core:80',
            SVC_URL: 'http://svc:1',
            ANTFLOW_ALIAS_SVC: 'paymesh-ledger',
            OTHER_URL: 'http://other:1',
            ANTFLOW_ALIAS_OTHER: 'not-a-member',
          },
        },
        { targetId: 'paymesh-ledger', env: {} },
        { targetId: 'paymesh-partner-hub', env: {} },
      ],
      links,
    );
    expect(plan.aliasesByMember['paymesh-ledger']).toContain('svc');
    expect(plan.unresolved.map((u) => [u.envKey, u.reason]).sort()).toEqual([
      ['CORE_URL', 'no_matching_member'],
      ['OTHER_URL', 'invalid_pin'],
      ['STRIPE_URL', 'no_matching_member'],
    ]);
  });

  it('maps a dotted host by pin or exact first label, and never hands an external dotted host to a member', () => {
    const twoMembers = [{ producerTargetId: 'paymesh-edge', consumerTargetId: 'paymesh-ledger' }];
    const plan = deriveSystemAliases(
      [
        {
          targetId: 'paymesh-edge',
          env: {
            LEDGER_URL: 'http://paymesh-ledger.internal:3002',
            HUB_URL: 'http://hub.mesh.local:3003',
            ANTFLOW_ALIAS_HUB_MESH_LOCAL: 'paymesh-ledger',
            PAY_URL: 'https://api.payments.example',
          },
        },
        { targetId: 'paymesh-ledger', env: {} },
      ],
      twoMembers,
    );
    expect(plan.aliasesByMember['paymesh-ledger']).toEqual(['hub.mesh.local', 'paymesh-ledger', 'paymesh-ledger.internal']);
    // Single callee: an undotted host would be assigned by elimination, a dotted external one never is.
    expect(plan.unresolved.map((u) => [u.envKey, u.reason])).toEqual([['PAY_URL', 'no_matching_member']]);
  });
});
