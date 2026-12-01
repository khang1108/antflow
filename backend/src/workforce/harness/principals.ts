import { createHmac } from 'node:crypto';
import { ValidationError } from '../../core/errors';
import { MAX_PRINCIPAL_RECIPES, type PrincipalRecipe } from '../../contracts/principalRecipe';
import { createSecretRedactor, type SecretRedactor } from '../../engine/guardrails/secretRedactor';
import type { TargetManifest } from '../../contracts/types';
import type { VariantRequest, VariantScenario } from '../../contracts/incident';

export interface ResolvedTestPrincipal {
  name: string;
  description: string;
  headers: Record<string, string>;
  ownedObjects: string[];
}

export type TestPrincipalMap = ReadonlyMap<string, ResolvedTestPrincipal>;

const PLACEHOLDER = /^\{\{principal:([a-z0-9_]{1,40})\}\}$/;

/** Resolves manifest `testPrincipals` header env-var names against the target's env map. */
export function resolveTestPrincipals(
  manifest: Pick<TargetManifest, 'testPrincipals'>,
  envMap: Readonly<Record<string, string>>,
): TestPrincipalMap {
  const principals = new Map<string, ResolvedTestPrincipal>();
  for (const declared of manifest.testPrincipals) {
    const headers: Record<string, string> = {};
    for (const [header, envVar] of Object.entries(declared.headersFromEnv)) {
      const value = envMap[envVar];
      if (!value) {
        throw new ValidationError(`Test principal '${declared.name}': env var ${envVar} is not set in the target env file`);
      }
      headers[header] = value;
    }
    principals.set(declared.name, {
      name: declared.name,
      description: declared.description,
      headers,
      ownedObjects: [...declared.ownedObjects],
    });
  }
  return principals;
}

/** What agents are told about principals: names, roles and owned objects — never header values. */
export function describePrincipalsForPrompt(principals: TestPrincipalMap): string {
  if (principals.size === 0) {
    return 'No test principals are declared for this target; you can only act as an anonymous caller.';
  }
  const lines = [...principals.values()].map((p) => {
    const headerUsage = Object.keys(p.headers)
      .map((header) => `"${header}": "{{principal:${p.name}}}"`)
      .join(', ');
    const owned = p.ownedObjects.length > 0 ? ` Owns: ${p.ownedObjects.join(', ')}.` : '';
    return `- ${p.name}: ${p.description}.${owned} To act as ${p.name}, send headers {${headerUsage}}.`;
  });
  return [
    'Test principals (credentials are substituted for you at send time; you never see the real values):',
    ...lines,
  ].join('\n');
}

function substituteHeaders(
  headers: Record<string, string> | undefined,
  principals: TestPrincipalMap,
): Record<string, string> | undefined {
  if (!headers) return headers;
  const out: Record<string, string> = {};
  for (const [header, value] of Object.entries(headers)) {
    const match = PLACEHOLDER.exec(value.trim());
    if (!match) {
      out[header] = value;
      continue;
    }
    const principal = principals.get(match[1]!);
    if (!principal) {
      throw new ValidationError(`Unknown test principal '${match[1]}' in header ${header}`);
    }
    const headerValue = Object.entries(principal.headers).find(([name]) => name.toLowerCase() === header.toLowerCase())?.[1];
    if (headerValue === undefined) {
      throw new ValidationError(`Test principal '${principal.name}' does not define header ${header}`);
    }
    out[header] = headerValue;
  }
  return out;
}

export function substitutePrincipalsInRequests(
  requests: readonly VariantRequest[],
  principals: TestPrincipalMap,
): VariantRequest[] {
  return requests.map((request) => {
    const headers = substituteHeaders(request.headers, principals);
    return headers ? { ...request, headers } : { ...request };
  });
}

export function substitutePrincipalsInScenario(scenario: VariantScenario, principals: TestPrincipalMap): VariantScenario {
  return { ...scenario, requests: substitutePrincipalsInRequests(scenario.requests, principals) };
}

/** Header set that authenticates `name`, used to derive the owner_principal control. */
export function principalHeaders(principals: TestPrincipalMap, name: string): Record<string, string> {
  const principal = principals.get(name);
  if (!principal) {
    throw new ValidationError(`Unknown test principal '${name}'`);
  }
  return { ...principal.headers };
}

/**
 * The inverse of substitution, for anything shown to an LLM after confirmation: every real
 * principal header value becomes its `{{principal:<name>}}` placeholder again. Agents keep a
 * usable request (the placeholder is substituted back at send time) and never see the credential.
 */
export function maskPrincipalValues<T>(value: T, principals: TestPrincipalMap): T {
  const secrets = [...principals.values()]
    .flatMap((p) => Object.values(p.headers).map((secret) => ({ secret, placeholder: `{{principal:${p.name}}}` })))
    .filter(({ secret }) => secret.length > 0)
    .sort((a, b) => b.secret.length - a.secret.length);
  if (secrets.length === 0) return value;
  const maskString = (text: string): string => {
    let out = text;
    for (const { secret, placeholder } of secrets) out = out.split(secret).join(placeholder);
    return out;
  };
  const walk = (node: unknown): unknown => {
    if (typeof node === 'string') return maskString(node);
    if (Array.isArray(node)) return node.map(walk);
    if (node !== null && typeof node === 'object') {
      return Object.fromEntries(Object.entries(node as Record<string, unknown>).map(([k, v]) => [k, walk(v)]));
    }
    return node;
  };
  return walk(value) as T;
}

// ---------------------------------------------------------------------------
// LLM-acquired principals (recipes): no per-target config
// ---------------------------------------------------------------------------

const RECIPE_TEMPLATE = /\{\{(\$?[A-Za-z][A-Za-z0-9_]{0,19})\}\}/g;
const REQUEST_TOKENS = new Set(['$method', '$path', '$body', '$timestamp']);
const MAX_TRACKED_SECRETS = 5000;

interface RequestTokens {
  $method: string;
  $path: string;
  $body: string;
  $timestamp: string;
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function templateNames(text: string): string[] {
  return [...text.matchAll(RECIPE_TEMPLATE)].map((m) => m[1]!);
}

function stringsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(stringsIn);
  if (value !== null && typeof value === 'object') return Object.values(value as Record<string, unknown>).flatMap(stringsIn);
  return [];
}

function mapStrings(value: unknown, fn: (text: string) => string): unknown {
  if (typeof value === 'string') return fn(value);
  if (Array.isArray(value)) return value.map((item) => mapStrings(item, fn));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, mapStrings(v, fn)]));
  }
  return value;
}

/**
 * Checks a recipe against the target env before it is ever run: every env var exists, every
 * `{{var}}` is set by an earlier step, and host-computed steps (jwt_mint, hmac_sign) only read
 * host-side values — a value the app returns exists only inside the sandbox.
 */
export function reviewPrincipalRecipe(
  recipe: PrincipalRecipe,
  envMap: Readonly<Record<string, string>>,
): { ok: true } | { ok: false; reason: string } {
  const hostVars = new Set<string>();
  const runtimeVars = new Set<string>();
  const missingEnv = (name: string) => !envMap[name];
  const check = (texts: string[], where: string, allow: { runtime: boolean; request: boolean }): string | null => {
    for (const name of texts.flatMap(templateNames)) {
      if (name.startsWith('$')) {
        if (!allow.request || !REQUEST_TOKENS.has(name)) return `${where}: {{${name}}} is only available in headers and hmac_sign messages ($method, $path, $body, $timestamp)`;
        continue;
      }
      if (hostVars.has(name)) continue;
      if (runtimeVars.has(name)) {
        if (!allow.runtime) return `${where}: {{${name}}} comes from an app response, which exists only inside the sandbox; jwt_mint and hmac_sign can only use env_header/jwt_mint variables`;
        continue;
      }
      return `${where}: {{${name}}} is not set by an earlier step`;
    }
    return null;
  };
  for (const [index, step] of recipe.steps.entries()) {
    const where = `step ${index + 1} (${step.type})`;
    let problem: string | null = null;
    switch (step.type) {
      case 'env_header':
        if (missingEnv(step.envVar)) return { ok: false, reason: `${where}: env var ${step.envVar} is not set in the target env file` };
        hostVars.add(step.var);
        break;
      case 'jwt_mint':
        if (missingEnv(step.secretEnv)) return { ok: false, reason: `${where}: env var ${step.secretEnv} is not set in the target env file` };
        problem = check(stringsIn(step.claims), where, { runtime: false, request: false });
        hostVars.add(step.var);
        break;
      case 'hmac_sign':
        if (missingEnv(step.keyEnv)) return { ok: false, reason: `${where}: env var ${step.keyEnv} is not set in the target env file` };
        problem = check([step.message], where, { runtime: false, request: true });
        // A signature is per request: usable in headers only.
        hostVars.add(step.var);
        break;
      case 'http':
        problem = check(
          [step.request.path, ...Object.values(step.request.headers ?? {}), ...Object.values(step.request.query ?? {}), ...stringsIn(step.request.body)],
          where,
          { runtime: true, request: false },
        );
        for (const name of Object.keys(step.extract)) runtimeVars.add(name);
        break;
    }
    if (problem) return { ok: false, reason: problem };
  }
  const hmacVars = new Set(recipe.steps.filter((s) => s.type === 'hmac_sign').map((s) => s.var));
  for (const step of recipe.steps) {
    if (step.type === 'hmac_sign') continue;
    const texts = step.type === 'http' ? [step.request.path, ...Object.values(step.request.headers ?? {}), ...stringsIn(step.request.body)] : step.type === 'jwt_mint' ? stringsIn(step.claims) : [];
    const used = texts.flatMap(templateNames).find((name) => hmacVars.has(name));
    if (used) return { ok: false, reason: `{{${used}}} is a per-request signature; use it in headers only` };
  }
  const headerProblem = check(Object.values(recipe.headers), 'headers', { runtime: true, request: true });
  if (headerProblem) return { ok: false, reason: headerProblem };
  return { ok: true };
}

/**
 * Every principal a campaign can act as: manifest `testPrincipals` (optional override) plus
 * recipes agents registered. Resolution turns `{{principal:<name>}}` placeholders into a scenario
 * the sandbox can run: app-side steps become `setup` (replayed on that very boot), host-side steps
 * are computed here, and every produced value is tracked so it is redacted and masked back.
 */
export class PrincipalRegistry {
  private readonly recipesByName = new Map<string, PrincipalRecipe>();
  private readonly secretOwners = new Map<string, string>();
  private secretsVersion = 0;

  /**
   * `envMap` is the entry member's env. In a system (§14.6) `serviceEnvs` holds every member's env
   * by targetId: a recipe with `service` reads only that member's env, and its http steps are sent
   * to that member.
   */
  constructor(
    private readonly staticPrincipals: TestPrincipalMap,
    private readonly envMap: Readonly<Record<string, string>>,
    private readonly now: () => Date,
    private readonly serviceEnvs: Readonly<Record<string, Readonly<Record<string, string>>>> = {},
  ) {
    for (const p of staticPrincipals.values()) for (const value of Object.values(p.headers)) this.track(value, p.name);
  }

  has(name: string): boolean {
    return this.staticPrincipals.has(name) || this.recipesByName.has(name);
  }

  get size(): number {
    return this.staticPrincipals.size + this.recipesByName.size;
  }

  recipes(): PrincipalRecipe[] {
    return [...this.recipesByName.values()];
  }

  /** Bumps whenever a new secret value is tracked (redactors rebuild on change). */
  get version(): number {
    return this.secretsVersion;
  }

  /** Restores the state before a failed registration: the previous recipe, or none. */
  restore(name: string, previous: PrincipalRecipe | undefined): void {
    if (previous) this.recipesByName.set(name, previous);
    else this.recipesByName.delete(name);
  }

  get(name: string): PrincipalRecipe | undefined {
    return this.recipesByName.get(name);
  }

  /** Adds or replaces a recipe. Throws with a reason the agent can act on. */
  register(recipe: PrincipalRecipe): void {
    if (this.staticPrincipals.has(recipe.name)) {
      throw new ValidationError(`'${recipe.name}' is declared by the target manifest; pick another name`);
    }
    if (!this.recipesByName.has(recipe.name) && this.recipesByName.size >= MAX_PRINCIPAL_RECIPES) {
      throw new ValidationError(`At most ${MAX_PRINCIPAL_RECIPES} principals can be registered per campaign`);
    }
    if (recipe.service !== undefined && !this.serviceEnvs[recipe.service]) {
      throw new ValidationError(`'${recipe.service}' is not a member of this system`);
    }
    const review = reviewPrincipalRecipe(recipe, this.envOf(recipe));
    if (!review.ok) throw new ValidationError(`Recipe rejected: ${review.reason}`);
    this.recipesByName.set(recipe.name, recipe);
  }

  /** Every value that must never reach an LLM, a log or an audit payload. */
  secrets(): string[] {
    return [...this.secretOwners.keys()];
  }

  /** Real values back to `{{principal:<name>}}`, for anything shown to an agent. */
  mask<T>(value: T): T {
    const pairs = [...this.secretOwners.entries()]
      .filter(([secret]) => secret.length >= 6)
      .sort((a, b) => b[0].length - a[0].length);
    if (pairs.length === 0) return value;
    return mapStrings(value, (text) => {
      let out = text;
      for (const [secret, name] of pairs) out = out.split(secret).join(`{{principal:${name}}}`);
      return out;
    }) as T;
  }

  describeForPrompt(): string {
    const lines: string[] = [];
    for (const p of this.staticPrincipals.values()) {
      const headerUsage = Object.keys(p.headers).map((header) => `"${header}": "{{principal:${p.name}}}"`).join(', ');
      const owned = p.ownedObjects.length > 0 ? ` Owns: ${p.ownedObjects.join(', ')}.` : '';
      lines.push(`- ${p.name}: ${p.description}.${owned} To act as ${p.name}, send headers {${headerUsage}}.`);
    }
    for (const r of this.recipesByName.values()) {
      const carrier = Object.keys(r.headers)[0]!;
      const owned = r.ownedObjects.length > 0 ? ` Owns: ${r.ownedObjects.join(', ')}.` : '';
      const where = r.service ? ` Acquired on service ${r.service}.` : '';
      lines.push(
        `- ${r.name}: ${r.description}.${owned}${where} To act as ${r.name}, send {"${carrier}": "{{principal:${r.name}}}"}; the harness acquires its credential on every boot and adds all of its auth headers.`,
      );
    }
    if (lines.length === 0) {
      return [
        'No test principals exist yet; you can only act as an anonymous caller.',
        'If a route needs an identity, the campaign acquires it itself: identity-provisioner registers a recipe (sign up, log in, mint a token with a target env secret, or sign requests) and every agent then uses its `{{principal:<name>}}` placeholder.',
      ].join('\n');
    }
    return [
      'Test principals (credentials are acquired and substituted for you at send time; you never see the real values):',
      ...lines,
      'Need another identity (a second tenant, a merchant, an admin)? identity-provisioner can register more recipes.',
    ].join('\n');
  }

  /** `{{principal:x}}` header placeholders → a runnable scenario (setup + real/templated headers). */
  resolveScenario(scenario: VariantScenario): VariantScenario {
    const resolved = this.resolveRequests(scenario.requests, scenario.setup ?? []);
    return { ...scenario, requests: resolved.requests, ...(resolved.setup.length > 0 ? { setup: resolved.setup } : {}) };
  }

  resolveRequests(
    requests: readonly VariantRequest[],
    existingSetup: readonly VariantRequest[] = [],
  ): { requests: VariantRequest[]; setup: VariantRequest[] } {
    const referenced: string[] = [];
    for (const request of requests) {
      for (const value of Object.values(request.headers ?? {})) {
        const match = PLACEHOLDER.exec(value.trim());
        if (match && !referenced.includes(match[1]!)) referenced.push(match[1]!);
      }
    }
    const setup: VariantRequest[] = [...existingSetup];
    const hostVarsByPrincipal = new Map<string, Map<string, string>>();
    const recipeOrder = [...this.recipesByName.keys()];
    for (const name of referenced) {
      if (this.staticPrincipals.has(name)) continue;
      const recipe = this.recipesByName.get(name);
      if (!recipe) throw new ValidationError(`Unknown test principal '${name}'`);
      const prefix = `__pr${recipeOrder.indexOf(name)}_`;
      const { hostVars, steps } = this.runHostSteps(recipe, prefix);
      hostVarsByPrincipal.set(name, hostVars);
      setup.push(...steps);
    }

    const out = requests.map((request) => {
      if (!request.headers) return { ...request };
      const headers: Record<string, string> = {};
      const toApply: string[] = [];
      for (const [header, value] of Object.entries(request.headers)) {
        const match = PLACEHOLDER.exec(value.trim());
        if (!match) {
          headers[header] = value;
          continue;
        }
        const principal = this.staticPrincipals.get(match[1]!);
        if (principal) {
          const headerValue = Object.entries(principal.headers).find(([n]) => n.toLowerCase() === header.toLowerCase())?.[1];
          if (headerValue === undefined) throw new ValidationError(`Test principal '${principal.name}' does not define header ${header}`);
          headers[header] = headerValue;
          continue;
        }
        if (!toApply.includes(match[1]!)) toApply.push(match[1]!);
      }
      for (const name of toApply) {
        const recipe = this.recipesByName.get(name)!;
        const prefix = `__pr${recipeOrder.indexOf(name)}_`;
        const tokens = this.requestTokens(request);
        for (const [header, template] of Object.entries(recipe.headers)) {
          for (const existing of Object.keys(headers)) if (existing.toLowerCase() === header.toLowerCase()) delete headers[existing];
          headers[header] = this.renderHeader(recipe, template, hostVarsByPrincipal.get(name)!, prefix, tokens, request);
        }
      }
      return { ...request, headers };
    });
    return { requests: out, setup };
  }

  private track(value: string, name: string): void {
    if (value.length < 6 || this.secretOwners.has(value)) return;
    this.secretsVersion += 1;
    if (this.secretOwners.size >= MAX_TRACKED_SECRETS) {
      const oldest = this.secretOwners.keys().next().value;
      if (oldest !== undefined) this.secretOwners.delete(oldest);
    }
    this.secretOwners.set(value, name);
  }

  private envOf(recipe: PrincipalRecipe): Readonly<Record<string, string>> {
    return recipe.service !== undefined ? (this.serviceEnvs[recipe.service] ?? {}) : this.envMap;
  }

  /** Reads only the env of the recipe's own member (§14.6), never another member's. */
  private env(recipe: PrincipalRecipe, name: string): string {
    const value = this.envOf(recipe)[name];
    if (!value) throw new ValidationError(`Env var ${name} is not set in the target env file`);
    return value;
  }

  /** env_header / jwt_mint are computed here; http steps become sandbox setup with prefixed vars. */
  private runHostSteps(recipe: PrincipalRecipe, prefix: string): { hostVars: Map<string, string>; steps: VariantRequest[] } {
    const hostVars = new Map<string, string>();
    const steps: VariantRequest[] = [];
    const runtimeNames = new Set<string>();
    const renderStatic = (text: string): string =>
      text.replace(RECIPE_TEMPLATE, (whole, name: string) => {
        if (hostVars.has(name)) return hostVars.get(name)!;
        if (runtimeNames.has(name)) return `{{${prefix}${name}}}`;
        return whole;
      });
    for (const step of recipe.steps) {
      if (step.type === 'env_header') {
        const value = this.env(recipe, step.envVar);
        hostVars.set(step.var, value);
        this.track(value, recipe.name);
      } else if (step.type === 'jwt_mint') {
        const nowSec = Math.floor(this.now().getTime() / 1000);
        const claims = { ...(mapStrings(step.claims, renderStatic) as Record<string, unknown>), iat: nowSec, exp: nowSec + step.expiresInSeconds };
        const header = base64url(JSON.stringify({ alg: step.algorithm, typ: 'JWT' }));
        const payload = base64url(JSON.stringify(claims));
        const digest = { HS256: 'sha256', HS384: 'sha384', HS512: 'sha512' }[step.algorithm];
        const signature = base64url(createHmac(digest, this.env(recipe, step.secretEnv)).update(`${header}.${payload}`).digest());
        const token = `${header}.${payload}.${signature}`;
        hostVars.set(step.var, token);
        this.track(token, recipe.name);
        this.track(this.env(recipe, step.secretEnv), recipe.name);
      } else if (step.type === 'hmac_sign') {
        this.track(this.env(recipe, step.keyEnv), recipe.name);
      } else {
        steps.push({
          ...(recipe.service !== undefined ? { service: recipe.service } : {}),
          method: step.request.method,
          path: renderStatic(step.request.path),
          ...(step.request.headers ? { headers: Object.fromEntries(Object.entries(step.request.headers).map(([k, v]) => [k, renderStatic(v)])) } : {}),
          ...(step.request.query ? { query: Object.fromEntries(Object.entries(step.request.query).map(([k, v]) => [k, renderStatic(v)])) } : {}),
          ...(step.request.body !== undefined ? { body: mapStrings(step.request.body, renderStatic) } : {}),
          extract: Object.fromEntries(Object.entries(step.extract).map(([name, rule]) => [`${prefix}${name}`, rule])),
        });
        for (const name of Object.keys(step.extract)) runtimeNames.add(name);
      }
    }
    return { hostVars, steps };
  }

  private requestTokens(request: VariantRequest): RequestTokens {
    const query = request.query ? `?${new URLSearchParams(request.query).toString()}` : '';
    return {
      $method: request.method,
      $path: `${request.path}${query}`,
      $body: request.body === undefined ? '' : typeof request.body === 'string' ? request.body : JSON.stringify(request.body),
      $timestamp: String(Math.floor(this.now().getTime() / 1000)),
    };
  }

  private renderHeader(
    recipe: PrincipalRecipe,
    template: string,
    hostVars: Map<string, string>,
    prefix: string,
    tokens: RequestTokens,
    request: VariantRequest,
  ): string {
    const signatures = new Map(recipe.steps.flatMap((s) => (s.type === 'hmac_sign' ? [[s.var, s] as const] : [])));
    const rendered = template.replace(RECIPE_TEMPLATE, (whole, name: string) => {
      if (name.startsWith('$')) return tokens[name as keyof RequestTokens] ?? whole;
      if (hostVars.has(name)) return hostVars.get(name)!;
      const sign = signatures.get(name);
      if (sign) {
        const message = sign.message.replace(RECIPE_TEMPLATE, (inner, token: string) => {
          if (token.startsWith('$')) {
            if ((token === '$path' || token === '$body') && stringsIn(token === '$path' ? request.path : request.body).some((t) => t.includes('{{'))) {
              throw new ValidationError(`hmac_sign over ${token}: the request carries {{…}} values only known inside the sandbox, so the harness cannot sign it`);
            }
            return tokens[token as keyof RequestTokens] ?? inner;
          }
          return hostVars.get(token) ?? inner;
        });
        const value = createHmac(sign.algorithm, this.env(recipe, sign.keyEnv)).update(message).digest(sign.encoding);
        this.track(value, recipe.name);
        return value;
      }
      // An app-issued value: substituted inside the sandbox from this boot's setup.
      return `{{${prefix}${name}}}`;
    });
    this.track(rendered, recipe.name);
    return rendered;
  }
}

/** The owner swap in placeholder form: every header that carries a principal now names the owner. */
export function ownerPlaceholderHeaders(exploit: VariantScenario, owner: string): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const request of exploit.requests) {
    for (const [name, value] of Object.entries(request.headers ?? {})) {
      if (value.trim().startsWith('{{principal:')) headers[name] = `{{principal:${owner}}}`;
    }
  }
  if (Object.keys(headers).length === 0) {
    throw new ValidationError('owner_principal control: the exploit sends no {{principal:…}} header to swap');
  }
  return headers;
}

/** A redactor that follows the registry: every credential it ever produced stays redacted. */
export function createPrincipalAwareRedactor(baseSecrets: readonly string[], registry: PrincipalRegistry): SecretRedactor {
  let version = -1;
  let current = createSecretRedactor(baseSecrets);
  const get = () => {
    if (registry.version !== version) {
      current = createSecretRedactor([...baseSecrets, ...registry.secrets()]);
      version = registry.version;
    }
    return current;
  };
  return {
    redact: (text) => get().redact(text),
    redactObject: (value) => get().redactObject(value),
  };
}
