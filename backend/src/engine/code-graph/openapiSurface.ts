import { readFileSync, statSync } from 'node:fs';
import { parse as parseYaml } from 'yaml';
import { resolveContainedPath } from '../guardrails/pathContainment';
import type { RawCodeGraphEdge, RawCodeGraphNode, SecurityCodeGraph } from './types';

/**
 * Design §11.2 tier T2: a target in a language the code graph cannot parse still gets a campaign
 * if it runs in a container. Its HTTP surface comes from an OpenAPI/Swagger document in the repo
 * when there is one (this module), otherwise hunters crawl the live sandbox. Every route found here
 * is a claim about the source, not a fact: agents must confirm it with a live request.
 */

const CANDIDATE_FILES = [
  'openapi.json', 'openapi.yaml', 'openapi.yml',
  'swagger.json', 'swagger.yaml', 'swagger.yml',
  'docs/openapi.json', 'docs/openapi.yaml', 'docs/openapi.yml',
  'api/openapi.json', 'api/openapi.yaml', 'api/openapi.yml',
  'docs/swagger.json', 'docs/swagger.yaml', 'docs/swagger.yml',
];
const MAX_SPEC_BYTES = 2 * 1024 * 1024;
const MAX_ROUTES = 300;
const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'] as const;

export interface OpenApiRoute {
  method: string;
  path: string;
  /** The operation declares a security requirement (or inherits a global one). */
  secured: boolean;
}

/** Pure: routes of a parsed OpenAPI 3 / Swagger 2 document. */
export function routesFromOpenApi(doc: unknown): OpenApiRoute[] {
  if (!doc || typeof doc !== 'object') return [];
  const root = doc as Record<string, unknown>;
  const paths = root.paths;
  if (!paths || typeof paths !== 'object') return [];
  const globalSecured = Array.isArray(root.security) && root.security.length > 0;
  const routes: OpenApiRoute[] = [];
  for (const [rawPath, item] of Object.entries(paths as Record<string, unknown>)) {
    if (!rawPath.startsWith('/') || rawPath.length > 300 || !item || typeof item !== 'object') continue;
    const path = rawPath.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, ':$1');
    for (const method of METHODS) {
      const op = (item as Record<string, unknown>)[method];
      if (!op || typeof op !== 'object') continue;
      const security = (op as Record<string, unknown>).security;
      const secured = Array.isArray(security) ? security.length > 0 : globalSecured;
      routes.push({ method: method.toUpperCase(), path, secured });
      if (routes.length >= MAX_ROUTES) return routes;
    }
  }
  return routes;
}

/** The first OpenAPI document found at a conventional location inside the app root, if any. */
export function readOpenApiSurface(appRoot: string): { file: string; routes: OpenApiRoute[] } | null {
  for (const file of CANDIDATE_FILES) {
    let full: string;
    try {
      full = resolveContainedPath(appRoot, file, { mustExist: true, allowRoot: false });
      if (!statSync(full).isFile() || statSync(full).size > MAX_SPEC_BYTES) continue;
    } catch {
      continue;
    }
    try {
      const raw = readFileSync(full, 'utf-8');
      const doc = file.endsWith('.json') ? (JSON.parse(raw) as unknown) : (parseYaml(raw, { maxAliasCount: 50 }) as unknown);
      const routes = routesFromOpenApi(doc);
      if (routes.length > 0) return { file, routes };
    } catch {
      continue;
    }
  }
  return null;
}

/**
 * Adds one `entry_http` node per OpenAPI route to a (near-empty) graph. A secured operation is
 * linked (INFERRED) to one `middleware` node standing for the declared security requirement, so
 * guard-sensitive playbooks can apply; no store or sink is invented.
 */
export function withOpenApiEntrypoints(graph: SecurityCodeGraph, surface: { file: string; routes: OpenApiRoute[] }): SecurityCodeGraph {
  const existing = new Set(
    graph.nodes.filter((n) => n.kind === 'entry_http').map((n) => `${n.metadata?.httpMethod ?? ''} ${n.metadata?.routePath ?? ''}`),
  );
  const added: RawCodeGraphNode[] = surface.routes
    .filter((r) => !existing.has(`${r.method} ${r.path}`))
    .map((r, index) => ({
      id: `openapi:${index}:${r.method}:${r.path}`,
      label: `${r.method} ${r.path}`,
      kind: 'entry_http',
      sourceFile: surface.file,
      line: 1,
      metadata: { httpMethod: r.method, routePath: r.path },
    }));
  const guardId = 'openapi:security-requirement';
  const securedIds = added.filter((node) => surface.routes.find((r) => `${r.method} ${r.path}` === node.label)?.secured).map((node) => node.id);
  const guard: RawCodeGraphNode[] =
    securedIds.length > 0 ? [{ id: guardId, label: 'OpenAPI security requirement', kind: 'middleware', sourceFile: surface.file, line: 1 }] : [];
  const edges: RawCodeGraphEdge[] = securedIds.map((source) => ({ source, target: guardId, relation: 'guarded_by', confidence: 'INFERRED', location: surface.file }));
  return { ...graph, nodes: [...graph.nodes, ...added, ...guard], edges: [...graph.edges, ...edges] };
}
