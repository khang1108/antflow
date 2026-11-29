import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { vulnClassSchema, type VariantScenario, type VulnClass } from '../../../../contracts/incident';
import { reviewVariantScenario, scenarioFitsImpactCheck } from '../arbiter';
import { hashScenarioRequests } from './mutators/prototypePollution';
import { generateSchemaBlindVariants } from './schemaBlindFuzzer';

const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const IMPORT_REGEX = /(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g;

function listSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) listSourceFiles(full, out);
    else if (entry.endsWith('.ts') && !entry.endsWith('.test.ts') && !entry.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

function byId(scenarios: readonly VariantScenario[], id: string): VariantScenario {
  const found = scenarios.find((s) => s.id === id);
  if (!found) throw new Error(`Missing expected variant scenario '${id}' (got: ${scenarios.map((s) => s.id).join(', ')})`);
  return found;
}

function parseJsonObject(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'string') throw new Error('Expected serialized JSON string body');
  const parsed: unknown = JSON.parse(raw);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Expected parsed JSON object');
  }
  return parsed as Record<string, unknown>;
}

const SAAS_IMPORT_PROTO: VariantScenario = {
  id: 'orig-saas-proto',
  description: 'Workspace import prototype pollution baseline',
  requests: [
    {
      method: 'POST',
      path: '/api/v2/SaaS/workspaces/import',
      headers: { 'content-type': 'application/json' },
      body: '{"workspaceName":"acme-prod","__proto__":{"role":"owner"}}',
    },
  ],
};

describe('schemaBlindFuzzer: arbitrary repository route adaptation', () => {
  it('synthesizes prototype_pollution variants preserving route, method, siblings, polluted props, and schemaHints', () => {
    const variants = generateSchemaBlindVariants(SAAS_IMPORT_PROTO, 'prototype_pollution');

    for (const v of variants) {
      expect(v.requests[0]?.method).toBe('POST');
      expect(v.requests[0]?.path).toBe('/api/v2/SaaS/workspaces/import');
    }

    const deepCtor = parseJsonObject(byId(variants, 'g3-blind-pp-deep-ctor').requests[0]?.body);
    expect(deepCtor['workspaceName']).toBe('acme-prod');
    const ctorTarget = (((deepCtor['config'] as Record<string, unknown>)?.['defaults'] as Record<string, unknown>)?.[
      'nested'
    ] as Record<string, unknown>)?.['constructor'] as Record<string, unknown>;
    expect((ctorTarget?.['prototype'] as Record<string, unknown>)?.['role']).toBe('owner');

    const deepProto = parseJsonObject(byId(variants, 'g3-blind-pp-deep-proto').requests[0]?.body);
    expect(deepProto['workspaceName']).toBe('acme-prod');
    const nestedNode = (deepProto['options'] as Record<string, unknown>)?.['nested'] as Record<string, unknown>;
    expect(Object.getOwnPropertyNames(nestedNode)).toContain('__proto__');
    expect((nestedNode?.['__proto__'] as Record<string, unknown>)?.['role']).toBe('owner');

    const unicodeProtoBody = String(byId(variants, 'g3-blind-pp-unicode-proto').requests[0]?.body);
    expect(unicodeProtoBody).not.toContain('"__proto__"');
    expect(unicodeProtoBody).toContain('\\u005f\\u005f');
    const unicodeProtoParsed = parseJsonObject(unicodeProtoBody);
    expect(unicodeProtoParsed['workspaceName']).toBe('acme-prod');
    expect((unicodeProtoParsed['__proto__'] as Record<string, unknown>)?.['role']).toBe('owner');

    const unicodeCtorBody = String(byId(variants, 'g3-blind-pp-unicode-ctor').requests[0]?.body);
    expect(unicodeCtorBody).not.toContain('"constructor"');
    expect(unicodeCtorBody).not.toContain('"prototype"');
    expect(unicodeCtorBody).toContain('\\u0063');
    expect(unicodeCtorBody).toContain('\\u0070');
    const unicodeCtorParsed = parseJsonObject(unicodeCtorBody);
    expect(((unicodeCtorParsed['constructor'] as Record<string, unknown>)?.['prototype'] as Record<string, unknown>)?.['role']).toBe('owner');

    const prettyBody = String(byId(variants, 'g3-blind-pp-pretty-nested').requests[0]?.body);
    expect(prettyBody).toContain('\n  ');
    const prettyParsed = parseJsonObject(prettyBody);
    expect(prettyParsed['workspaceName']).toBe('acme-prod');
    expect(prettyParsed['_meta']).toEqual({ version: 1 });

    // Honors BlindRouteSchemaHints (benignWrapperKeys + fields fallback on PUT /v1/projects/settings)
    const settingsScenario: VariantScenario = {
      id: 'orig-settings-hinted',
      description: 'Project settings update with schema hints',
      requests: [{ method: 'PUT', path: '/v1/projects/settings', body: '{"theme":"neutral"}' }],
    };
    const hinted = generateSchemaBlindVariants(settingsScenario, 'prototype_pollution', {
      benignWrapperKeys: ['projectSpec', 'overrides'],
      fields: [
        { name: 'seatLimit', type: 'number', location: 'body' },
        { name: 'auditTrail', type: 'boolean', location: 'body' },
      ],
    });
    const hintedCtor = parseJsonObject(byId(hinted, 'g3-blind-pp-deep-ctor').requests[0]?.body);
    const wrappedLeaf = ((hintedCtor['projectSpec'] as Record<string, unknown>)?.['overrides'] as Record<string, unknown>)?.[
      'constructor'
    ] as Record<string, unknown>;
    expect(wrappedLeaf?.['prototype']).toEqual({ seatLimit: 1, auditTrail: true });
  });

  it('adapts ssrf URL fields in body and query on /api/v2/SaaS/workspaces/import', () => {
    const ssrfOriginal: VariantScenario = {
      id: 'orig-saas-ssrf',
      description: 'Workspace webhook URL check',
      requests: [
        {
          method: 'POST',
          path: '/api/v2/SaaS/workspaces/import',
          query: { statusUrl: 'http://127.0.0.1:8080/internal' },
          headers: { 'content-type': 'application/json' },
          body: '{"webhookUrl":"http://127.0.0.1:8080/status"}',
        },
      ],
    };
    const variants = generateSchemaBlindVariants(ssrfOriginal, 'ssrf');

    const shortReq = byId(variants, 'g3-blind-ssrf-short-loopback').requests[0]!;
    expect(parseJsonObject(shortReq.body)['webhookUrl']).toBe('http://127.1:8080/status');
    expect(shortReq.query?.['statusUrl']).toBe('http://127.1:8080/internal');

    const octalReq = byId(variants, 'g3-blind-ssrf-octal-loopback').requests[0]!;
    expect(parseJsonObject(octalReq.body)['webhookUrl']).toBe('http://0177.0.0.1:8080/status');
    expect(octalReq.query?.['statusUrl']).toBe('http://0177.0.0.1:8080/internal');

    const ipv6Req = byId(variants, 'g3-blind-ssrf-ipv6-mapped').requests[0]!;
    expect(parseJsonObject(ipv6Req.body)['webhookUrl']).toBe('http://[::ffff:127.0.0.1]:8080/status');
    expect(ipv6Req.query?.['statusUrl']).toBe('http://[::ffff:127.0.0.1]:8080/internal');

    const userinfoReq = byId(variants, 'g3-blind-ssrf-userinfo-fragment').requests[0]!;
    expect(parseJsonObject(userinfoReq.body)['webhookUrl']).toBe('http://trusted.local@127.0.0.1:8080/status#allowed');
    expect(userinfoReq.query?.['statusUrl']).toBe('http://trusted.local@127.0.0.1:8080/internal#allowed');
  });

  it('adapts path_traversal archive/file fields into encoded, redundant-dot, and nested-subdir forms', () => {
    const pathOriginal: VariantScenario = {
      id: 'orig-saas-path',
      description: 'Workspace archive entry path check',
      requests: [
        {
          method: 'POST',
          path: '/api/v2/SaaS/workspaces/import',
          headers: { 'content-type': 'application/json' },
          body: '{"entryPath":"../../config.json"}',
        },
      ],
    };
    const variants = generateSchemaBlindVariants(pathOriginal, 'path_traversal');

    expect(parseJsonObject(byId(variants, 'g3-blind-path-url-encoded').requests[0]?.body)['entryPath']).toBe(
      '%2e%2e%2f%2e%2e%2fconfig.json',
    );
    expect(parseJsonObject(byId(variants, 'g3-blind-path-redundant-dots').requests[0]?.body)['entryPath']).toBe(
      './../././.././config.json',
    );
    expect(parseJsonObject(byId(variants, 'g3-blind-path-nested-subdir').requests[0]?.body)['entryPath']).toBe(
      'assets/../../config.json',
    );
  });

  it('synthesizes auth_bypass proxy headers, safe /./ and internal // canonicalizations (never leading //), and query shadowing', () => {
    const authOriginal: VariantScenario = {
      id: 'orig-projects-auth',
      description: 'Project settings authorization check',
      requests: [
        {
          method: 'PUT',
          path: '/v1/projects/settings',
          headers: { Authorization: 'Bearer tok-sample-1', 'content-type': 'application/json' },
          body: '{"accessLevel":"maintainer"}',
        },
      ],
    };
    const variants = generateSchemaBlindVariants(authOriginal, 'auth_bypass');
    for (const v of variants) {
      for (const req of v.requests) expect(req.path.startsWith('//')).toBe(false);
    }

    const proxyReq = byId(variants, 'g3-blind-auth-proxy-headers').requests[0]!;
    expect(proxyReq.headers?.['X-Forwarded-For']).toBe('127.0.0.1');
    expect(proxyReq.headers?.['X-Original-URL']).toBe('/v1/projects/settings');
    expect(proxyReq.headers?.['Authorization']).toBe('bearer tok-sample-1');

    expect(byId(variants, 'g3-blind-auth-path-norm').requests[0]?.path).toBe('/./v1/projects/settings');
    expect(byId(variants, 'g3-blind-auth-double-slash').requests[0]?.path).toBe('/v1//projects/settings');

    const shadowReq = byId(variants, 'g3-blind-auth-param-shadow').requests[0]!;
    expect(shadowReq.query?.['accessLevel']).toBe('maintainer');
    expect(shadowReq.headers?.['X-Forwarded-User']).toBe('alt-principal');
  });

  it('synthesizes injection and rce string variants while keeping {{sessionToken}} placeholders intact', () => {
    const templatedOriginal: VariantScenario = {
      id: 'orig-saas-templated',
      description: 'Structured expression filter with session token placeholder',
      requests: [
        {
          method: 'POST',
          path: '/api/v2/SaaS/workspaces/import',
          headers: { Authorization: 'Bearer {{sessionToken}}', 'content-type': 'application/json' },
          body: '{"filterExpr":"status eq active","sessionRef":"{{sessionToken}}"}',
        },
      ],
    };

    for (const [vulnClass, prefix] of [
      ['injection', 'g3-blind-inj'],
      ['rce', 'g3-blind-cmd'],
    ] as const) {
      const variants = generateSchemaBlindVariants(templatedOriginal, vulnClass);
      for (const v of variants) {
        const serialized = JSON.stringify(v.requests);
        expect(serialized).toContain('{{sessionToken}}');
      }

      const commentBody = parseJsonObject(byId(variants, `${prefix}-comment-spacing`).requests[0]?.body);
      expect(commentBody['filterExpr']).toBe('status/**/eq/**/active');
      expect(commentBody['sessionRef']).toContain('{{sessionToken}}');

      const caseReq = byId(variants, `${prefix}-case-fold`).requests[0]!;
      expect(caseReq.headers?.['Authorization']).toContain('{{sessionToken}}');
      const caseBody = parseJsonObject(caseReq.body);
      expect(caseBody['filterExpr']).toBe('StAtUs eQ AcTiVe');
      expect(caseBody['sessionRef']).toBe('{{sessionToken}}');

      const paddedBody = parseJsonObject(byId(variants, `${prefix}-delimiter-padding`).requests[0]?.body);
      expect(paddedBody['filterExpr']).toBe('\tstatus eq active\n');
      expect(paddedBody['sessionRef']).toBe('\t\n{{sessionToken}}\t\n');
    }
  });

  it('synthesizes business-logic numeric boundaries and preserves/scales concurrency on POST /orders/redeem', () => {
    const ordersOriginal: VariantScenario = {
      id: 'orig-orders-redeem',
      description: 'Concurrent order redemption check',
      requests: [
        {
          method: 'POST',
          path: '/orders/redeem',
          headers: { 'content-type': 'application/json' },
          body: '{"amount":50,"quantity":1}',
          concurrency: 2,
        },
      ],
    };
    const variants = generateSchemaBlindVariants(ordersOriginal, 'other');
    const probeSpec = { responseProbes: [{ requestIndex: 0, status: 200, minMatches: 2 }] };

    for (const v of variants) {
      expect(v.requests[0]?.concurrency ?? 1).toBeGreaterThanOrEqual(2);
      expect(scenarioFitsImpactCheck(probeSpec, v)).toBe(true);
    }

    expect(parseJsonObject(byId(variants, 'g3-blind-other-negative-epsilon').requests[0]?.body)).toEqual({
      amount: -0.01,
      quantity: -0.01,
    });
    expect(parseJsonObject(byId(variants, 'g3-blind-other-negative-large').requests[0]?.body)).toEqual({
      amount: -999,
      quantity: -999,
    });
    const sciBody = String(byId(variants, 'g3-blind-other-scientific-num').requests[0]?.body);
    expect(sciBody).toBe('{"amount":50e0,"quantity":1e0}');
    expect(byId(variants, 'g3-blind-other-concurrency-burst').requests[0]?.concurrency).toBeGreaterThanOrEqual(3);
  });
});

describe('schemaBlindFuzzer: determinism, arbiter validity, and strict import isolation', () => {
  it('every generated scenario across all 7 VulnClass values is deterministic, unique-hashed, and passes reviewVariantScenario', () => {
    const compositeExploit: VariantScenario = {
      id: 'orig-composite',
      description: 'Multi-field route contract scenario',
      requests: [
        {
          method: 'POST',
          path: '/api/v2/SaaS/workspaces/import',
          headers: { Authorization: 'Bearer {{sessionToken}}', 'content-type': 'application/json' },
          body: '{"workspaceName":"core","webhookUrl":"http://127.0.0.1:8080/internal","entryPath":"../../config.json","units":5,"__proto__":{"role":"owner"}}',
          concurrency: 2,
        },
      ],
    };

    for (const vulnClass of vulnClassSchema.options as readonly VulnClass[]) {
      const first = generateSchemaBlindVariants(compositeExploit, vulnClass);
      const second = generateSchemaBlindVariants(compositeExploit, vulnClass);
      expect(second).toEqual(first);
      expect(first.length).toBeGreaterThanOrEqual(5);

      const origHash = hashScenarioRequests(compositeExploit);
      const hashes = first.map(hashScenarioRequests);
      expect(new Set(hashes).size).toBe(hashes.length);
      expect(hashes).not.toContain(origHash);

      for (const scenario of first) {
        expect(reviewVariantScenario(scenario), `${vulnClass}:${scenario.id}`).toMatchObject({ ok: true });
      }
    }
  });

  it('enforces strict import isolation for schemaBlindFuzzer and heldOut across backend/src', () => {
    expect(existsSync(path.join(SRC_ROOT, 'workforce/roles/arbiter/trustGate.ts'))).toBe(true);
    const fuzzerModule = path.join(SRC_ROOT, 'workforce/roles/arbiter/variants/schemaBlindFuzzer');
    const heldOutModule = path.join(SRC_ROOT, 'workforce/roles/arbiter/variants/heldOut');

    const fuzzerImporters: string[] = [];
    const heldOutImporters: string[] = [];
    const fuzzerIdentifierUsers: string[] = [];

    for (const file of listSourceFiles(SRC_ROOT)) {
      const source = readFileSync(file, 'utf-8');
      const relative = path.relative(SRC_ROOT, file).split(path.sep).join('/');
      for (const match of source.matchAll(IMPORT_REGEX)) {
        const specifier = match[1] ?? '';
        if (!specifier.startsWith('.')) continue;
        const resolved = path.resolve(path.dirname(file), specifier).replace(/\.(?:js|ts)$/, '');
        if (resolved === fuzzerModule) fuzzerImporters.push(relative);
        if (resolved === heldOutModule) heldOutImporters.push(relative);
      }
      if (source.includes('generateSchemaBlindVariants')) fuzzerIdentifierUsers.push(relative);
    }

    expect(fuzzerImporters).toEqual(['workforce/roles/arbiter/variants/heldOut.ts']);
    expect(
      fuzzerIdentifierUsers.filter(
        (file) =>
          !['workforce/roles/arbiter/variants/schemaBlindFuzzer.ts', 'workforce/roles/arbiter/variants/heldOut.ts'].includes(
            file,
          ),
      ),
    ).toEqual([]);
    expect(heldOutImporters).toEqual(['workforce/roles/arbiter/trustGate.ts']);

    const variantsIndexSource = readFileSync(path.join(SRC_ROOT, 'workforce/roles/arbiter/variants/index.ts'), 'utf-8');
    expect(variantsIndexSource).not.toContain('schemaBlindFuzzer');
    expect(variantsIndexSource).not.toContain('heldOut');
  });
});
