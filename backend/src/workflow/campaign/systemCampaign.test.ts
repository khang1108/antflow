import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../core/errors';
import { principalRecipeSchema } from '../../contracts/principalRecipe';
import { PrincipalRegistry } from '../../workforce/harness/principals';
import { checkCellEvidence } from '../../workforce/harness/campaign/cellCoverage';
import { resolveEntryService } from '../../workforce/harness/campaign/campaignTools';
import { routeToSingleMember, systemPathsFrom } from './systemScope';

const now = () => new Date('2026-12-01T00:00:00.000Z');

describe('§14.6 system campaign invariants', () => {
  it('a principal recipe reads only its own member env and its http steps go to that member', () => {
    const edgeEnv = { EDGE_JWT_SECRET: 'edge-signing-secret-1' };
    const ledgerEnv = { LEDGER_JWT_SECRET: 'ledger-signing-secret-2' };
    const registry = new PrincipalRegistry(new Map(), edgeEnv, now, { edge: edgeEnv, ledger: ledgerEnv });
    const mint = (service: string, secretEnv: string) =>
      principalRecipeSchema.parse({
        name: `p_${service}`,
        description: 'x',
        service,
        steps: [{ type: 'jwt_mint', var: 't', secretEnv, claims: { sub: 'u1' } }],
        headers: { Authorization: 'Bearer {{t}}' },
      });
    // The ledger secret is not visible to an edge recipe, and the other way round.
    expect(() => registry.register(mint('edge', 'LEDGER_JWT_SECRET'))).toThrow(/not set in the target env file/);
    expect(() => registry.register(mint('ledger', 'EDGE_JWT_SECRET'))).toThrow(/not set in the target env file/);
    expect(() => registry.register(mint('billing', 'EDGE_JWT_SECRET'))).toThrow(/not a member of this system/);
    registry.register(mint('ledger', 'LEDGER_JWT_SECRET'));

    registry.register(
      principalRecipeSchema.parse({
        name: 'login_ledger',
        description: 'x',
        service: 'ledger',
        steps: [{ type: 'http', request: { method: 'POST', path: '/login' }, extract: { tok: { from: 'body', path: '$.t' } } }],
        headers: { Authorization: 'Bearer {{tok}}' },
      }),
    );
    const resolved = registry.resolveRequests([{ method: 'GET', path: '/me', headers: { Authorization: '{{principal:login_ledger}}' } }]);
    expect(resolved.setup.map((s) => s.service)).toEqual(['ledger']);
  });

  it('a run that boots one member alone refuses a request to another member', () => {
    expect(routeToSingleMember([{ method: 'GET', path: '/a', service: 'edge' }], 'edge')).toEqual([{ method: 'GET', path: '/a' }]);
    expect(() => routeToSingleMember([{ method: 'GET', path: '/a', service: 'ledger' }], 'edge')).toThrow(ValidationError);
  });

  it('the probe runner refuses a service it was not given a port for', async () => {
    const specifier = '../../workforce/roles/arbiter/scenarioRunner.mjs';
    const runner = (await import(specifier)) as {
      request(port: number, spec: Record<string, unknown>, timeoutMs: number): Promise<{ error?: string }>;
    };
    const response = await runner.request(1, { method: 'GET', path: '/x', service: 'ledger' }, 500);
    expect(response.error).toBe('unknown_service');
  });

  it('a member cell is only evidenced by traffic to that member', () => {
    const cell = { service: 'ledger', route: '/debits/:id', principal: 'owner' };
    const onEdge = [{ agent: 'a', service: 'edge', method: 'GET', path: '/debits/1', principals: ['alice'], statuses: [200] }];
    const onLedger = [{ agent: 'a', service: 'ledger', method: 'GET', path: '/debits/1', principals: ['alice'], statuses: [200] }];
    const base = { cell, outcome: 'probed_negative' as const, playbookCandidateIds: new Set<string>() };
    expect(checkCellEvidence({ ...base, probes: onEdge }).ok).toBe(false);
    expect(checkCellEvidence({ ...base, probes: onLedger }).ok).toBe(true);
  });

  it('one request cannot evidence a cell of another method, principal or ownership context (review F4)', () => {
    const probe = (method: string, principals: string[]) => ({ agent: 'a', method, path: '/wallets/w1', principals, statuses: [200] });
    const base = { outcome: 'probed_negative' as const, playbookCandidateIds: new Set<string>() };
    const foreignPost = { route: 'POST /wallets/:id', principal: 'other_user', object: 'foreign' };
    // A lone GET as the owner fills nothing on POST, nor a foreign context.
    expect(checkCellEvidence({ ...base, cell: foreignPost, probes: [probe('GET', ['alice'])] }).ok).toBe(false);
    expect(checkCellEvidence({ ...base, cell: foreignPost, probes: [probe('POST', ['alice'])] }).ok).toBe(false);
    expect(checkCellEvidence({ ...base, cell: foreignPost, probes: [probe('POST', ['alice']), probe('GET', ['bob'])] }).ok).toBe(true);
    // Anonymous cells need an unauthenticated request; authenticated cells an authenticated one.
    const anonymous = { route: 'POST /wallets/:id', principal: 'anonymous', object: 'own' };
    expect(checkCellEvidence({ ...base, cell: anonymous, probes: [probe('POST', ['alice'])] }).ok).toBe(false);
    expect(checkCellEvidence({ ...base, cell: anonymous, probes: [probe('POST', [])] }).ok).toBe(true);
    // A swapped-verb cell needs a method other than the documented one.
    const swapped = { route: 'GET /wallets/:id', principal: 'low_privilege_user', verb: 'swapped' };
    expect(checkCellEvidence({ ...base, cell: swapped, probes: [probe('GET', ['alice'])] }).ok).toBe(false);
    expect(checkCellEvidence({ ...base, cell: swapped, probes: [probe('DELETE', ['alice'])] }).ok).toBe(true);
  });

  it('a candidate on a multi-service system must name a member as its entry', () => {
    const scenario = { requests: [{ method: 'GET' as const, path: '/a' }] };
    expect(() => resolveEntryService(['edge', 'ledger'], undefined, scenario)).toThrow(/pass `service`/);
    expect(() => resolveEntryService(['edge', 'ledger'], 'billing', scenario)).toThrow(/not a member/);
    expect(() =>
      resolveEntryService(['edge', 'ledger'], 'edge', { requests: [{ method: 'GET', path: '/a', service: 'billing' }] }),
    ).toThrow(/not a member/);
    expect(resolveEntryService(['edge'], undefined, scenario)).toBe('edge');
  });

  it('only paths whose producer and consumer are both members are hunted', () => {
    const path = (producer: string, consumer: string) => ({
      producerServiceId: producer,
      producerEntry: 'POST /pay',
      protocol: 'http' as const,
      channelName: '/debit',
      consumerServiceId: consumer,
      consumerSink: 'POST /debit',
      consumerGuarded: false,
    });
    const fleet = { crossServiceAttackPaths: [path('edge', 'ledger'), path('edge', 'outsider')], trustGaps: [] };
    expect(systemPathsFrom(fleet, ['edge', 'ledger']).map((p) => p.consumerServiceId)).toEqual(['ledger']);
    expect(systemPathsFrom(fleet, ['edge'])).toEqual([]);
  });
});
