import { z } from 'zod';
import { variantHttpMethodSchema } from './incident';

/**
 * A test principal the red team acquires itself (no per-target config): a short recipe the
 * harness replays on every sandbox boot. The LLM writes the recipe; the harness holds every value
 * it produces (env secrets, minted tokens, signatures, app-issued tokens) and agents only ever see
 * the `{{principal:<name>}}` placeholder.
 *
 * Template syntax inside a recipe: `{{var}}` reads a variable an earlier step set. In `headers`
 * and an `hmac_sign` message, `{{$method}}`, `{{$path}}`, `{{$body}}` and `{{$timestamp}}` read
 * the request being signed (`$timestamp` = Unix seconds, the same value everywhere in one request).
 */

export const RECIPE_VAR_REGEX = /^[A-Za-z][A-Za-z0-9_]{0,19}$/;
export const PRINCIPAL_NAME_REGEX = /^[a-z0-9_]{1,40}$/;
export const MAX_PRINCIPAL_RECIPES = 10;
export const MAX_RECIPE_STEPS = 6;

const recipeVarSchema = z.string().regex(RECIPE_VAR_REGEX, 'variable names match ^[A-Za-z][A-Za-z0-9_]{0,19}$');
const envVarNameSchema = z.string().regex(/^[A-Z][A-Z0-9_]{0,79}$/, 'must be an env var name of the target');
const templateSchema = z.string().max(2000);

const recipePathSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine((value) => value.startsWith('/') && !value.startsWith('//'), 'must be a path on the sandboxed app, starting with "/"');

const httpStepSchema = z.object({
  type: z.literal('http'),
  /** A request to the app itself (register, log in, exchange a code). Runs inside the sandbox. */
  request: z.object({
    method: variantHttpMethodSchema,
    path: recipePathSchema,
    headers: z.record(z.string().min(1).max(80), templateSchema).optional(),
    query: z.record(z.string().min(1).max(80), templateSchema).optional(),
    body: z.unknown().optional(),
  }),
  extract: z
    .record(recipeVarSchema, z.object({ from: z.enum(['body', 'header']), path: z.string().trim().min(1).max(200) }))
    .refine((record) => Object.keys(record).length >= 1 && Object.keys(record).length <= 5, 'extract 1–5 variables'),
});

const envHeaderStepSchema = z.object({
  type: z.literal('env_header'),
  /** Reads one variable of the TARGET's sandbox env file (never the control plane's environment). */
  var: recipeVarSchema,
  envVar: envVarNameSchema,
});

const jwtMintStepSchema = z.object({
  type: z.literal('jwt_mint'),
  var: recipeVarSchema,
  /** The target env var holding the HMAC signing secret the app verifies tokens with. */
  secretEnv: envVarNameSchema,
  algorithm: z.enum(['HS256', 'HS384', 'HS512']).default('HS256'),
  /** Claims; string values may use `{{var}}` of earlier env/jwt steps. `iat`/`exp` are added. */
  claims: z.record(z.string().min(1).max(80), z.unknown()),
  expiresInSeconds: z.number().int().min(60).max(7 * 24 * 3600).default(24 * 3600),
});

const hmacSignStepSchema = z.object({
  type: z.literal('hmac_sign'),
  var: recipeVarSchema,
  keyEnv: envVarNameSchema,
  algorithm: z.enum(['sha256', 'sha512']).default('sha256'),
  /** e.g. `{{$timestamp}}.{{$method}}.{{$path}}.{{$body}}`; computed per request. */
  message: templateSchema.min(1),
  encoding: z.enum(['hex', 'base64']).default('hex'),
});

export const recipeStepSchema = z.discriminatedUnion('type', [
  httpStepSchema,
  envHeaderStepSchema,
  jwtMintStepSchema,
  hmacSignStepSchema,
]);
export type RecipeStep = z.infer<typeof recipeStepSchema>;

export const principalRecipeSchema = z.object({
  name: z.string().trim().regex(PRINCIPAL_NAME_REGEX, 'principal name must be lowercase snake_case'),
  description: z.string().trim().min(1).max(300),
  /**
   * Design §14.6: the system member (targetId) this identity belongs to. Its env steps read only
   * that member's env and its http steps go to that member. Omitted = the entry service.
   */
  service: z.string().trim().regex(/^[a-z0-9-]{1,80}$/, 'service must be a member targetId').optional(),
  ownedObjects: z.array(z.string().trim().min(1).max(200)).max(50).default([]),
  steps: z.array(recipeStepSchema).max(MAX_RECIPE_STEPS).default([]),
  /** Headers that authenticate this principal, as templates over the step variables. */
  headers: z
    .record(z.string().trim().regex(/^[A-Za-z0-9-]{1,80}$/, 'header name'), templateSchema.min(1))
    .refine((record) => Object.keys(record).length >= 1 && Object.keys(record).length <= 6, '1–6 headers'),
});
export type PrincipalRecipe = z.infer<typeof principalRecipeSchema>;
