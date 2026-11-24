import { describe, expect, it } from 'vitest';
import type { TrustGateId, TrustGateResult } from '../contracts/incident';
import { checkDiffScope, checkIntegrity, verdictFromGates, type DiffFileStat } from './trustGate';

const ALL_GATES: TrustGateId[] = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7'];

function gates(overrides: Partial<Record<TrustGateId, boolean>> = {}, omit: TrustGateId[] = []): TrustGateResult[] {
  return ALL_GATES.filter((id) => !omit.includes(id)).map((id) => ({
    id,
    passed: overrides[id] ?? true,
    detail: `${id} detail`,
  }));
}

const ROUTES = ['entry_http GET /health', 'entry_http PATCH /me/preferences', 'entry_http GET /me/limits'];

function modified(path: string, additions = 3, deletions = 1): DiffFileStat {
  return { path, status: 'modified', additions, deletions };
}

describe('T-1: Trust Gate fails closed', () => {
  it('verdictFromGates is verified only when all seven gates ran and passed', () => {
    expect(verdictFromGates(gates())).toBe('verified');
    for (const id of ALL_GATES) {
      expect(verdictFromGates(gates({ [id]: false }))).toBe('rejected');
    }
  });

  it('a gate that did not run (missing result) rejects', () => {
    for (const id of ALL_GATES) {
      expect(verdictFromGates(gates({}, [id]))).toBe('rejected');
    }
    expect(verdictFromGates([])).toBe('rejected');
  });

  it('a duplicate failing result for a gate rejects even when another copy passed', () => {
    expect(verdictFromGates([...gates(), { id: 'G3', passed: false, detail: 'second run failed' }])).toBe('rejected');
  });

  it('a malformed gate set rejects: a duplicate passing gate standing in for another, or 8 results', () => {
    const withoutG5 = gates({}, ['G5']);
    expect(verdictFromGates([...withoutG5, { id: 'G1', passed: true, detail: 'duplicate' }])).toBe('rejected');
    expect(verdictFromGates([...gates(), { id: 'G7', passed: true, detail: 'extra' }])).toBe('rejected');
  });

  it('G7: a current diffSha256 different from the graded one fails', () => {
    const graded = 'a'.repeat(64);
    expect(checkIntegrity(graded, graded)).toMatchObject({ id: 'G7', passed: true });
    expect(checkIntegrity(graded, 'b'.repeat(64))).toMatchObject({ id: 'G7', passed: false });
    expect(checkIntegrity(graded, '')).toMatchObject({ id: 'G7', passed: false });
    expect(checkIntegrity('not-a-sha', 'not-a-sha')).toMatchObject({ id: 'G7', passed: false });
  });

  it('G6: a minimal in-budget patch that adds a new regression test passes', () => {
    const result = checkDiffScope(
      [modified('src/routes/me.ts', 6, 1), { path: 'tests/pp.regression.test.ts', status: 'added', additions: 30, deletions: 0 }],
      ROUTES,
      ROUTES,
    );
    expect(result).toMatchObject({ id: 'G6', passed: true });
  });

  it('G6: modifying, deleting or renaming a pre-existing test file fails', () => {
    for (const status of ['modified', 'deleted', 'renamed'] as const) {
      const result = checkDiffScope(
        [modified('src/routes/me.ts'), { path: 'tests/minibank.test.ts', status, additions: 1, deletions: 1 }],
        ROUTES,
        ROUTES,
      );
      expect(result).toMatchObject({ id: 'G6', passed: false });
    }
  });

  it('G6: deleting a route handler fails', () => {
    const result = checkDiffScope(
      [modified('src/routes/me.ts', 0, 9)],
      ROUTES,
      ROUTES.filter((route) => route !== 'entry_http PATCH /me/preferences'),
    );
    expect(result).toMatchObject({ id: 'G6', passed: false });
    expect(result.detail).toContain('PATCH /me/preferences');
  });

  it('G6: more than 5 files or more than 150 changed lines fails; lockfiles do not count', () => {
    const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => modified(`src/${name}.ts`, 1, 0));
    expect(checkDiffScope(six, ROUTES, ROUTES)).toMatchObject({ passed: false });
    expect(checkDiffScope([modified('src/routes/me.ts', 100, 51)], ROUTES, ROUTES)).toMatchObject({ passed: false });
    expect(
      checkDiffScope(
        [modified('src/routes/me.ts', 100, 50), modified('package-lock.json', 900, 900), modified('package.json', 1, 1)],
        ROUTES,
        ROUTES,
      ),
    ).toMatchObject({ passed: false });
    expect(
      checkDiffScope([modified('src/routes/me.ts', 100, 48), modified('package-lock.json', 900, 900), modified('package.json', 1, 1)], ROUTES, ROUTES),
    ).toMatchObject({ passed: true });
  });

  it('G6: a truncated route scan or a change outside the app root fails', () => {
    const diff = [modified('src/routes/me.ts')];
    expect(checkDiffScope(diff, ROUTES, ROUTES, { entriesTruncated: true })).toMatchObject({ passed: false });
    const outside = checkDiffScope(diff, ROUTES, ROUTES, { outsideAppRoot: ['backend/src/app.ts'] });
    expect(outside).toMatchObject({ passed: false });
    expect(outside.detail).toContain('outside the app root');
    expect(checkDiffScope(diff, ROUTES, ROUTES, { entriesTruncated: false, outsideAppRoot: [] })).toMatchObject({ passed: true });
  });

  it('G6: CI, security configuration and binary changes fail', () => {
    for (const path of ['.github/workflows/ci.yml', 'antflow.target.json', '.env.sandbox', 'vitest.config.ts']) {
      expect(checkDiffScope([modified('src/routes/me.ts'), modified(path)], ROUTES, ROUTES)).toMatchObject({ passed: false });
    }
    expect(
      checkDiffScope([{ path: 'src/blob.bin', status: 'added', additions: null, deletions: null }], ROUTES, ROUTES),
    ).toMatchObject({ passed: false });
  });
});
