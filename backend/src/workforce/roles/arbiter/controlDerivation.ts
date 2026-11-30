import { ValidationError } from '../../../core/errors';
import { variantScenarioSchema, type VariantRequest, type VariantScenario } from '../../../contracts/incident';
import type { CandidateControl } from '../../../contracts/campaign';

/**
 * Design §7: "controls are derived by the Arbiter from the playbook's `control` rules, not
 * authored by Red (swap principal to owner, drop credentials, replay sequentially, …)." This module
 * is the deriver — it only ever transforms a candidate's own exploit scenario, never invents one.
 */

/** Header names considered to carry a principal's credentials. Case-insensitive. */
const DEFAULT_AUTH_HEADER_NAMES: readonly string[] = ['authorization', 'cookie', 'x-api-key', 'x-auth-token'];

export interface ControlDerivationContext {
  /** Headers that authenticate the route's legitimate owner principal (owner_principal control). */
  ownerAuthHeaders?: Record<string, string>;
  /** Header names stripped to simulate an anonymous caller (anonymous_principal control). */
  authHeaderNames?: readonly string[];
}

function cloneRequest(request: VariantRequest): VariantRequest {
  return {
    ...request,
    headers: request.headers ? { ...request.headers } : undefined,
    query: request.query ? { ...request.query } : undefined,
    extract: request.extract ? { ...request.extract } : undefined,
  };
}

function withOwnerPrincipal(exploit: VariantScenario, ownerAuthHeaders: Record<string, string>): VariantScenario {
  if (Object.keys(ownerAuthHeaders).length === 0) {
    throw new ValidationError('owner_principal control requires ownerAuthHeaders in the derivation context');
  }
  return {
    ...exploit,
    id: `${exploit.id}-control-owner`,
    description: `Owner-principal control derived from '${exploit.id}'`,
    requests: exploit.requests.map((request) => ({
      ...cloneRequest(request),
      headers: { ...(request.headers ?? {}), ...ownerAuthHeaders },
    })),
  };
}

function withAnonymousPrincipal(exploit: VariantScenario, authHeaderNames: readonly string[]): VariantScenario {
  const stripNames = new Set(authHeaderNames.map((name) => name.toLowerCase()));
  return {
    ...exploit,
    id: `${exploit.id}-control-anonymous`,
    description: `Anonymous-principal control derived from '${exploit.id}'`,
    requests: exploit.requests.map((request) => {
      const cloned = cloneRequest(request);
      if (!cloned.headers) return cloned;
      const headers: Record<string, string> = {};
      for (const [name, value] of Object.entries(cloned.headers)) {
        // A `{{principal:x}}` header carries a credential whatever its name (recipes add the rest).
        if (!stripNames.has(name.toLowerCase()) && !value.includes('{{principal:')) headers[name] = value;
      }
      return { ...cloned, headers: Object.keys(headers).length > 0 ? headers : undefined };
    }),
  };
}

function withSequentialReplay(exploit: VariantScenario): VariantScenario {
  return {
    ...exploit,
    id: `${exploit.id}-control-sequential`,
    description: `Sequential-replay control derived from '${exploit.id}' (same copies, sent one at a time)`,
    // Keep the copy count so response probes with `minMatches` still mean the same thing; only the
    // overlap is removed. A race is real only if the impact disappears without the overlap.
    requests: exploit.requests.map((request) => ({ ...cloneRequest(request), sequential: true })),
  };
}

const BENIGN_VALUE = 'antflow-benign';
const BENIGN_KEY = 'antflow_benign';
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
/** `{{var}}` chains a value extracted from an earlier response; it is plumbing, not payload. */
const INTERPOLATION_ONLY = /^\{\{[A-Za-z_][A-Za-z0-9_]{0,40}\}\}$/;
const SUSPICIOUS_PATH_SEGMENT = /\.\.|%2e|%2f|%5c|\\|[<>'"`;$|]/i;

function benignValue(value: unknown): unknown {
  if (typeof value === 'string') return INTERPOLATION_ONLY.test(value) ? value : BENIGN_VALUE;
  if (Array.isArray(value)) return value.map(benignValue);
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
      out[DANGEROUS_KEYS.has(key) ? BENIGN_KEY : key] = benignValue(inner);
    }
    return out;
  }
  return value;
}

function benignPath(requestPath: string): string {
  const [pathname, ...rest] = requestPath.split('?');
  const segments = (pathname ?? '').split('/').map((segment) => (SUSPICIOUS_PATH_SEGMENT.test(segment) ? BENIGN_VALUE : segment));
  return rest.length > 0 ? `${segments.join('/')}?${benignQueryString(rest.join('?'))}` : segments.join('/');
}

function benignQueryString(query: string): string {
  return query
    .split('&')
    .map((pair) => {
      const [key] = pair.split('=');
      return `${key}=${BENIGN_VALUE}`;
    })
    .join('&');
}

/**
 * Same route, same headers (same principal), same copy count, but every caller-controlled value
 * (body, query, suspicious path segments, prototype keys) replaced by an inert constant. If the
 * impact still shows, the route is just broken or always reports the oracle — the payload is not
 * what causes it.
 */
function withBenignReplay(exploit: VariantScenario): VariantScenario {
  return {
    ...exploit,
    id: `${exploit.id}-control-benign`,
    description: `Benign-replay control derived from '${exploit.id}' (payload values replaced)`,
    requests: exploit.requests.map((request) => {
      const cloned = cloneRequest(request);
      return {
        ...cloned,
        path: benignPath(cloned.path),
        query: cloned.query
          ? Object.fromEntries(Object.entries(cloned.query).map(([k, v]) => [k, INTERPOLATION_ONLY.test(v) ? v : BENIGN_VALUE]))
          : undefined,
        body: cloned.body === undefined ? undefined : benignValue(cloned.body),
      };
    }),
  };
}

/**
 * Derives one concrete control scenario from a candidate's declared control rule and its exploit
 * scenario. `custom` controls must already carry their own scenario on the candidate
 * (`contracts/campaign.ts`'s `candidateControlSchema`) — this function runs it as-is.
 */
export function deriveControlScenario(
  control: CandidateControl,
  exploit: VariantScenario,
  context: ControlDerivationContext = {},
): VariantScenario {
  switch (control.derivation) {
    case 'owner_principal':
      return variantScenarioSchema.parse(withOwnerPrincipal(exploit, context.ownerAuthHeaders ?? {}));
    case 'anonymous_principal':
      return variantScenarioSchema.parse(
        withAnonymousPrincipal(exploit, context.authHeaderNames ?? DEFAULT_AUTH_HEADER_NAMES),
      );
    case 'sequential_replay':
      return variantScenarioSchema.parse(withSequentialReplay(exploit));
    case 'benign_replay':
      return variantScenarioSchema.parse(withBenignReplay(exploit));
    case 'custom':
      if (!control.scenario) {
        throw new ValidationError(`Custom control '${control.id}' is missing its scenario`);
      }
      return control.scenario;
    default:
      throw new ValidationError(`Unknown control derivation '${String(control.derivation)}'`);
  }
}

/** Derives every declared control for a candidate, in the order they were declared. */
export function deriveControlScenarios(
  controls: readonly CandidateControl[],
  exploit: VariantScenario,
  context: ControlDerivationContext = {},
): VariantScenario[] {
  if (controls.length === 0) {
    throw new ValidationError('A finding candidate must declare at least one control before it can be confirmed');
  }
  return controls.map((control) => deriveControlScenario(control, exploit, context));
}
