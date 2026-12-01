import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  businessFunctionFromEntrypoint,
  findDependencyReachability,
} from './dependencyReachability';
import { buildSecurityCodeGraph, querySecurityCodeGraph } from '../index';

// I-4: dependency reachability must be exact. A missed path closes a live incident as
// `not_reachable`; a phantom path wastes the exploit budget.
describe('dependency reachability (I-4)', () => {
  const tempDirs: string[] = [];

  function graphOf(files: Record<string, string>) {
    const dir = mkdtempSync(path.join(tmpdir(), 'antflow-dep-reach-'));
    tempDirs.push(dir);
    for (const [rel, content] of Object.entries(files)) {
      const full = path.join(dir, rel);
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, content, 'utf-8');
    }
    return buildSecurityCodeGraph({
      workspaceRoot: dir,
      targetId: 'synthetic',
      auditScope: 'full_service',
    });
  }

  afterEach(() => {
    for (const dir of tempDirs.splice(0, tempDirs.length)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  const lodashDefaultsDeep = {
    package: 'lodash',
    symbols: ['defaultsDeep'],
    symbolsVerified: true,
  };

  it('reports only the route whose handler chain calls the vulnerable symbol', () => {
    const graph = graphOf({
      'src/prefs/applyPrefs.ts': `
        import _ from 'lodash';
        export function applyPrefs(current: object, patch: object) {
          return _.defaultsDeep({}, patch, current);
        }
      `,
      'src/routes/me.ts': `
        import _ from 'lodash';
        import { applyPrefs } from '../prefs/applyPrefs';
        export function registerMe(app: any) {
          app.get('/me', async (req: any) => _.get(req, 'user.id'));
          app.patch('/me/preferences', { preHandler: [requireAuth] }, async (req: any) => {
            return applyPrefs({}, req.body);
          });
          app.get('/health', async () => ({ ok: true }));
        }
      `,
    });

    const paths = findDependencyReachability(graph, lodashDefaultsDeep);

    expect(paths).toHaveLength(1);
    expect(paths[0]?.entrypoint).toBe('PATCH /me/preferences');
    expect(paths[0]?.guards).toEqual(['requireAuth']);
    expect(paths[0]?.callSite).toMatch(/^src\/prefs\/applyPrefs\.ts:\d+$/);
    expect(paths[0]?.filesInPath).toEqual(['src/routes/me.ts', 'src/prefs/applyPrefs.ts']);
  });

  it('returns [] when the package is imported but the vulnerable symbol is never called', () => {
    const graph = graphOf({
      'src/routes/me.ts': `
        import _ from 'lodash';
        import { pick } from 'lodash';
        export function registerMe(app: any) {
          app.get('/me', async (req: any) => _.get(req, 'user.id'));
          app.post('/me/tags', async (req: any) => pick(req.body, ['tags']));
        }
      `,
    });

    expect(findDependencyReachability(graph, lodashDefaultsDeep)).toEqual([]);
  });

  it('recognises require, destructured require, inline require, named import, alias and subpath import', () => {
    const graph = graphOf({
      'src/routes/forms.ts': `
        import { defaultsDeep as dd } from 'lodash';
        import defaultsDeepFn from 'lodash/defaultsDeep';
        import * as ns from 'lodash';
        const _ = require('lodash');
        const { defaultsDeep } = require('lodash');
        export function register(app: any) {
          app.post('/a-require', async (req: any) => _.defaultsDeep({}, req.body));
          app.post('/b-destructured', async (req: any) => defaultsDeep({}, req.body));
          app.post('/c-inline', async (req: any) => require('lodash').defaultsDeep({}, req.body));
          app.post('/d-alias', async (req: any) => dd({}, req.body));
          app.post('/e-subpath', async (req: any) => defaultsDeepFn({}, req.body));
          app.post('/f-namespace', async (req: any) => ns.defaultsDeep({}, req.body));
          app.post('/g-safe', async (req: any) => ns.get(req.body, 'x'));
        }
      `,
    });

    const entrypoints = findDependencyReachability(graph, lodashDefaultsDeep)
      .map((p) => p.entrypoint)
      .sort();

    expect(entrypoints).toEqual([
      'POST /a-require',
      'POST /b-destructured',
      'POST /c-inline',
      'POST /d-alias',
      'POST /e-subpath',
      'POST /f-namespace',
    ]);
  });

  it('follows local aliases and chained/wrapped calls to the vulnerable symbol', () => {
    const graph = graphOf({
      'src/routes/aliases.ts': `
        import _ from 'lodash';
        const dd = _.defaultsDeep;
        const L = _;
        const { defaultsDeep: fromDestructure } = _;
        const twice = dd;
        export function register(app: any) {
          app.post('/h-member-alias', async (req: any) => dd({}, req.body));
          app.post('/i-whole-alias', async (req: any) => L.defaultsDeep({}, req.body));
          app.post('/j-destructured-binding', async (req: any) => fromDestructure({}, req.body));
          app.post('/k-alias-chain', async (req: any) => twice({}, req.body));
          app.post('/l-chain', async (req: any) => _.chain({}).defaultsDeep(req.body).value());
          app.post('/m-safe-alias', async (req: any) => L.get(req.body, 'x'));
        }
      `,
    });

    const entrypoints = findDependencyReachability(graph, lodashDefaultsDeep)
      .map((p) => p.entrypoint)
      .sort();

    expect(entrypoints).toEqual([
      'POST /h-member-alias',
      'POST /i-whole-alias',
      'POST /j-destructured-binding',
      'POST /k-alias-chain',
      'POST /l-chain',
    ]);
  });

  it('does not flag a different package that exposes a symbol with the same name', () => {
    const graph = graphOf({
      'src/routes/other.ts': `
        import _ from 'underscore';
        export function register(app: any) {
          app.post('/x', async (req: any) => _.defaultsDeep({}, req.body));
        }
      `,
    });

    expect(findDependencyReachability(graph, lodashDefaultsDeep)).toEqual([]);
  });

  it('counts every call to the package when symbols are unverified', () => {
    const graph = graphOf({
      'src/routes/me.ts': `
        import _ from 'lodash';
        export function register(app: any) {
          app.get('/me', async (req: any) => _.get(req, 'user.id'));
        }
      `,
    });

    expect(
      findDependencyReachability(graph, { ...lodashDefaultsDeep, symbolsVerified: false }),
    ).toHaveLength(1);
    // verified-but-empty symbol list carries no information either.
    expect(
      findDependencyReachability(graph, { package: 'lodash', symbols: [], symbolsVerified: true }),
    ).toHaveLength(1);
  });

  it('fails toward reachable for unresolvable members and function-value references', () => {
    const graph = graphOf({
      'src/routes/dynamic.ts': `
        import _ from 'lodash';
        export function register(app: any) {
          app.post('/dynamic', async (req: any) => _[req.query.fn]({}, req.body));
          app.post('/as-callback', async (req: any) => req.body.items.map(_.defaultsDeep));
          app.post('/wrapper', async (req: any) => _(req.body).value());
        }
      `,
    });

    const entrypoints = findDependencyReachability(graph, lodashDefaultsDeep)
      .map((p) => p.entrypoint)
      .sort();

    expect(entrypoints).toEqual(['POST /as-callback', 'POST /dynamic', 'POST /wrapper']);
  });

  it('is exposed through querySecurityCodeGraph without changing the other modes', () => {
    const graph = graphOf({
      'src/routes/me.ts': `
        import _ from 'lodash';
        export function register(app: any) {
          app.patch('/me/preferences', async (req: any) => _.defaultsDeep({}, req.body));
        }
      `,
    });

    const result = querySecurityCodeGraph(graph, {
      query: 'dependency_reachability',
      filter: lodashDefaultsDeep,
    });

    expect(result.total).toBe(1);
    expect(querySecurityCodeGraph(graph, { query: 'overview' })).toHaveProperty('stats');
    // Synthetic sink nodes must not leak into the persisted graph artifact.
    expect(graph.artifact.stats.sinks).toBe(0);
  });

  it('derives business functions from route names', () => {
    expect(businessFunctionFromEntrypoint('PATCH /me/preferences')).toBe('update me preferences');
    expect(businessFunctionFromEntrypoint('POST /transfers/:id/confirm')).toBe(
      'create transfers confirm',
    );
    expect(businessFunctionFromEntrypoint('GET /')).toBe('read root');
  });
});
