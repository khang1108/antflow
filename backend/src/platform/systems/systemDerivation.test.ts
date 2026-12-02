import { describe, expect, it } from 'vitest';
import { MAX_SYSTEM_MEMBERS, systemOverridesSchema } from '../../contracts/system';
import { deriveSystems, systemIdFor, type SystemLinkInput, type SystemTargetInput } from './systemDerivation';

const target = (targetId: string, gatewayFronted = false): SystemTargetInput => ({
  targetId,
  displayName: targetId,
  gatewayFronted,
});
const link = (producer: string, consumer: string, channelName = '/x'): SystemLinkInput => ({
  producerServiceId: producer,
  consumerServiceId: consumer,
  protocol: 'http',
  channelName,
});

describe('deriveSystems (design §14.3)', () => {
  const targets = [target('edge', true), target('ledger'), target('hub'), target('solo')];
  const links = [link('edge', 'ledger'), link('hub', 'ledger', '/settle')];

  it('is deterministic: input order never changes ids, members or order', () => {
    const a = deriveSystems(targets, links, null);
    const b = deriveSystems([...targets].reverse(), [...links].reverse(), null);
    expect(b).toEqual(a);
    expect(a.map((s) => s.members.map((m) => m.targetId))).toEqual([['edge', 'hub', 'ledger'], ['solo']]);
    expect(a[0]!.systemId).toBe(systemIdFor(['ledger', 'hub', 'edge']));
    expect(a[0]!.systemId).toMatch(/^sys-[a-f0-9]{12}$/);
  });

  it('marks callee-only members internal and edges/gateway-fronted members public', () => {
    const [mesh] = deriveSystems(targets, links, null);
    expect(Object.fromEntries(mesh!.members.map((m) => [m.targetId, m.exposure]))).toEqual({
      edge: 'public',
      hub: 'public',
      ledger: 'internal',
    });
  });

  it('never adds a member through a link or an override that names a non-onboarded target', () => {
    const systems = deriveSystems(
      [target('edge'), target('ledger')],
      [link('edge', 'ghost'), link('ghost', 'ledger')],
      { groups: [{ targetIds: ['edge', 'phantom'] }] },
    );
    const all = systems.flatMap((s) => s.members.map((m) => m.targetId)).sort();
    expect(all).toEqual(['edge', 'ledger']);
  });

  it('applies override groups (split) and keeps the rest derived', () => {
    const systems = deriveSystems(targets, links, { groups: [{ targetIds: ['hub'] }] });
    const byFirst = Object.fromEntries(systems.map((s) => [s.members.map((m) => m.targetId).join(','), s.origin]));
    expect(byFirst).toEqual({ 'edge,ledger': 'derived', hub: 'override', solo: 'derived' });
  });

  it(`refuses a system larger than ${MAX_SYSTEM_MEMBERS} members`, () => {
    const many = Array.from({ length: MAX_SYSTEM_MEMBERS + 1 }, (_, i) => target(`svc-${i}`));
    const chain = many.slice(1).map((t, i) => link(many[i]!.targetId, t.targetId));
    const [big] = deriveSystems(many, chain, null);
    expect(big!.members).toHaveLength(MAX_SYSTEM_MEMBERS + 1);
    expect(big!.error).toMatch(/limit is 8/);
    expect(deriveSystems(many.slice(0, MAX_SYSTEM_MEMBERS), chain.slice(0, MAX_SYSTEM_MEMBERS - 1), null)[0]!.error).toBeNull();
  });

  it('override schema rejects a target in two groups and groups over the cap', () => {
    expect(systemOverridesSchema.safeParse({ groups: [{ targetIds: ['a'] }, { targetIds: ['a', 'b'] }] }).success).toBe(false);
    const tooMany = Array.from({ length: MAX_SYSTEM_MEMBERS + 1 }, (_, i) => `t-${i}`);
    expect(systemOverridesSchema.safeParse({ groups: [{ targetIds: tooMany }] }).success).toBe(false);
  });
});
