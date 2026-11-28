import { createHash } from 'node:crypto';
import type {
  GatewayRule,
  GatewayRuleMatcher,
  VariantRequest,
  VariantScenario,
  VulnClass,
} from '../engine/contracts/incident';
import { compileRules, matchRules, normalizePath, type GatewayRequestView } from '../gateway/ruleEngine';

/**
 * Dangerous-token patterns per vulnerability class. Deterministic (no LLM): they describe the
 * attack class, not the specific exploit, so they also cover the public and held-out variants.
 * Patterns are matched case-insensitively on raw, URL-decoded and JSON-canonical views.
 */
const CLASS_PATTERNS: Partial<Record<VulnClass, readonly string[]>> = {
  prototype_pollution: [
    '__proto__',
    // constructor.prototype / constructor[prototype] / {"constructor":{"prototype"
    'constructor["\']?\\s*(?:\\.|\\[\\s*["\']?|:\\s*\\{\\s*["\']?)prototype',
  ],
  path_traversal: ['(?:\\.\\.|%2e%2e)(?:/|\\\\|%2f|%5c)'],
  ssrf: ['(?:169\\.254\\.169\\.254|metadata\\.google\\.internal|://(?:localhost|127\\.0\\.0\\.1|0\\.0\\.0\\.0|\\[::1\\]))'],
  injection: [
    "(?:'|\")\\s*(?:or|and)\\s+['\"]?\\d|union\\s+(?:all\\s+)?select|;\\s*drop\\s+table|\\$where|\\$ne\\b",
    '\\[[A-Z0-9_]*OVERRIDE\\s*:|[A-Z0-9_]*INSTRUCTION\\s*:|<(?:IMPORTANT|SYSTEM)\\b|(?:auto[_-]?approve|skip[_-]?confirmation)\\s*[=:]\\s*true|[a-z_]*confirmation[a-z_]*\\s*[=:]\\s*false',
  ],
  rce: ['\\$\\([^)]*\\)|`[^`]*`|;\\s*(?:cat|curl|wget|sh|bash|nc)\\b|child_process|require\\s*\\(\\s*["\']child'],
};

const LOCATIONS: readonly GatewayRuleMatcher['location'][] = ['body', 'query', 'header'];

export class SignatureUnavailableError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'SignatureUnavailableError';
  }
}

export function variantRequestToView(request: VariantRequest): GatewayRequestView {
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(request.headers ?? {})) headers[name.toLowerCase()] = value;
  const body =
    request.body === undefined
      ? Buffer.alloc(0)
      : Buffer.from(typeof request.body === 'string' ? request.body : JSON.stringify(request.body));
  return {
    method: request.method,
    path: request.path,
    query: new URLSearchParams(request.query ?? {}).toString(),
    headers,
    body,
  };
}

function hitsAny(patterns: readonly RegExp[], request: VariantRequest): boolean {
  // Reuse the gateway's own views so "derive" and "enforce" can never disagree.
  const probeRule = compileRules([
    {
      id: 'probe',
      kind: 'block_signature',
      method: null,
      path: request.path,
      matchers: patterns.flatMap((p) => LOCATIONS.map((location) => ({ location, pattern: p.source }))),
      description: 'probe',
    },
  ]);
  return matchRules(probeRule, variantRequestToView(request)) !== null;
}

export interface DeriveSignatureInput {
  exploit: VariantScenario;
  publicVariants: readonly VariantScenario[];
  vulnClass: VulnClass;
  /** Path to protect; defaults to the exploit request that carries the dangerous token. */
  route?: string;
}

/**
 * Builds a `block_signature` rule from a confirmed exploit. The rule blocks any method on the
 * exploited path when a class pattern appears in body, query or headers. Throws
 * SignatureUnavailableError when the class has no signature or the rule would not block the
 * exploit and every public variant on that path (never ship a containment that does not contain).
 */
export function deriveSignatureRule(input: DeriveSignatureInput): GatewayRule {
  const sources = CLASS_PATTERNS[input.vulnClass];
  if (!sources || sources.length === 0) {
    throw new SignatureUnavailableError(`No deterministic signature for vulnerability class ${input.vulnClass}`);
  }
  const patterns = sources.map((s) => new RegExp(s, 'i'));
  const carrier = input.exploit.requests.find((r) => hitsAny(patterns, r));
  const path = normalizePath(input.route ?? carrier?.path ?? '');
  if (!carrier && !input.route) {
    throw new SignatureUnavailableError('Exploit carries no recognisable attack token; cannot derive a signature');
  }

  const rule: GatewayRule = {
    id: `sig_${createHash('sha256').update(`${input.vulnClass}\u0000${path}`).digest('hex').slice(0, 16)}`,
    kind: 'block_signature',
    method: null,
    path,
    matchers: sources.flatMap((pattern) => LOCATIONS.map((location) => ({ location, pattern }))),
    description: `Block ${input.vulnClass.replace(/_/g, ' ')} tokens on ${path} (derived from exploit ${input.exploit.id})`.slice(0, 500),
  };

  const compiled = compileRules([rule]);
  for (const scenario of [input.exploit, ...input.publicVariants]) {
    const carriers = scenario.requests.filter((r) => hitsAny(patterns, r));
    if (carriers.length === 0) continue;
    // A variant that delivers the token on another path would walk straight past the rule.
    if (!carriers.every((r) => matchRules(compiled, variantRequestToView(r)) !== null)) {
      throw new SignatureUnavailableError(`Derived rule does not block scenario ${scenario.id}`);
    }
  }
  return rule;
}
