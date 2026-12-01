import { tool, type ToolSet } from 'ai';
import { z } from 'zod';
import { ValidationError } from '../../../core/errors';
import type { RequestContext } from '../../../core/context';
import { advisorySeveritySchema } from '../../../contracts/incident';
import { cellOutcomeSchema, type CandidateControl } from '../../../contracts/campaign';
import type { PlaybookDefinition } from '../../../contracts/playbook';
import { reviewImpactCheck, reviewVariantScenario, scenarioFitsImpactCheck } from '../../roles/arbiter/arbiter';
import type { CampaignBlackboardRepository } from './campaignBlackboard';
import { ownerPlaceholderHeaders, type PrincipalRegistry } from '../principals';
import { controlIsNoOp } from '../../roles/arbiter/differentialOracle';
import { deriveControlScenario } from '../../roles/arbiter/controlDerivation';
import { principalRecipeSchema } from '../../../contracts/principalRecipe';
import { variantHttpMethodSchema, type VariantScenario } from '../../../contracts/incident';

export const FINISH_TASK_TOOL = 'finish_task';

export interface CampaignToolScope {
  ctx: RequestContext;
  campaignId: string;
  agentName: string;
  blackboard: CampaignBlackboardRepository;
  /** Playbooks that apply to this target; candidates for any other playbook are refused. */
  applicablePlaybooks: ReadonlyMap<string, PlaybookDefinition>;
  principals: Pick<PrincipalRegistry, 'has'>;
  /**
   * Design §14.6: member targetIds of the system under test (entry member first). With more than
   * one, a candidate must name its entry `service` and every request `service` must be a member.
   */
  members?: readonly string[];
  /** Registers a principal recipe after the harness test-probed it; returns what the probe saw. */
  registerPrincipal?: (input: RegisterPrincipalRecipeInput) => Promise<RegisterPrincipalReport>;
  /** Adds one open-hunt hypothesis as a coverage cell; throws when it does not hold. */
  registerHypothesis?: (input: RegisterHypothesisInput) => Promise<{ playbookId: string; cellId: string; hypothesesTotal: number }>;
  /** Only red-lead gets spawn_agent; the orchestrator supplies the implementation. */
  spawnAgent?: (input: SpawnAgentInput) => Promise<SpawnAgentResult>;
  /** Stores one cell result after the orchestrator checked its evidence; throws when it doesn't hold. */
  recordCellResult?: (input: RecordCellResultInput) => Promise<{ cellsCovered: number; cellsTotal: number; missing: string[] }>;
}

export const recordCellResultInputSchema = z.object({
  playbookId: z.string().trim().min(1).max(120),
  cellId: z.string().trim().regex(/^c\d{1,4}$/, 'cellId is the id from the playbook brief, e.g. c3'),
  outcome: cellOutcomeSchema.describe(
    'probed_negative: probed the route, got past auth, no bug | candidate_submitted: a candidate covers this cell | blocked: every attempt was rejected by auth or unanswered | not_applicable: the cell cannot apply to this route (say why)',
  ),
  evidence: z.string().trim().min(1).max(1000).describe('What you sent and what came back, or why the cell does not apply'),
  candidateId: z.string().trim().min(1).max(120).optional(),
});
export type RecordCellResultInput = z.infer<typeof recordCellResultInputSchema>;

export const registerPrincipalRecipeInputSchema = z.object({
  recipe: principalRecipeSchema,
  verify: z
    .object({
      method: variantHttpMethodSchema,
      path: z.string().trim().min(1).max(500).refine((p) => p.startsWith('/') && !p.startsWith('//'), 'a path on the app'),
      query: z.record(z.string(), z.string()).optional(),
      body: z.unknown().optional(),
    })
    .describe('A request that only succeeds when authenticated as this principal (e.g. GET /me). The harness sends it with and without the credential.'),
});
export type RegisterPrincipalRecipeInput = z.infer<typeof registerPrincipalRecipeInputSchema>;

export interface RegisterPrincipalReport {
  registered: boolean;
  placeholder: string;
  reason?: string;
  /** Per recipe http step: status and which variables it set (never values). */
  setup: Array<{ status: number | null; extracted: string[] }>;
  verify: { authenticatedStatus: number | null; anonymousStatus: number | null; authenticatedBodyPreview: string };
}

export const registerHypothesisInputSchema = z.object({
  route: z.string().trim().min(1).max(300).describe('The HTTP route the attack enters through, as in the code graph, e.g. "/files/:name" (a method prefix is allowed)'),
  cwe: z.string().trim().regex(/^CWE-\d{1,5}$/, 'a CWE id such as CWE-22'),
  title: z.string().trim().min(1).max(200),
  rationale: z
    .string()
    .trim()
    .min(1)
    .max(1000)
    .describe('The source → sink path you read and why it looks exploitable: which input, which missing check, which observable effect'),
  files: z.array(z.string().trim().min(1).max(300)).max(10).default([]),
  service: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]{1,80}$/)
    .optional()
    .describe('Member targetId that exposes the route (required when several members expose the same route)'),
});
export type RegisterHypothesisInput = z.infer<typeof registerHypothesisInputSchema>;

export interface SpawnAgentInput {
  agent: string;
  task: string;
  playbookId?: string;
}

export interface SpawnAgentResult {
  agent: string;
  haltedReason: string;
  summary: string;
  stepsUsed: number;
  budgetRemaining: number;
}

const blackboardWriteSchema = z.object({
  kind: z.enum(['note', 'hypothesis', 'probe_result', 'hint']),
  body: z.string().trim().min(1).max(4000),
  playbookId: z.string().trim().min(1).max(120).optional(),
});

const submitCandidateSchema = z.object({
  playbookId: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(240),
  vulnClass: z.string().trim().min(1).max(80),
  severity: advisorySeveritySchema,
  exploit: z.unknown().describe('VariantScenario: {id, description, requests: [{method, path, headers?, query?, body?, concurrency?, extract?}]}'),
  impactCheck: z
    .unknown()
    .describe('ImpactCheckSpec: {probes: [GET probes], responseProbes?: [{requestIndex, status?, jsonPath?, op?, value?}], combinator}'),
  ownerPrincipal: z.string().trim().min(1).max(40).optional().describe('Test principal that legitimately owns the targeted object'),
  service: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]{1,80}$/)
    .optional()
    .describe('Member targetId the exploit enters through (required on a multi-service system); a request may name another member with its own `service`'),
});

/** Resolves a candidate's entry member; throws with a reason the agent can act on. */
export function resolveEntryService(
  members: readonly string[] | undefined,
  service: string | undefined,
  scenario: Pick<VariantScenario, 'requests' | 'setup'>,
): string | null {
  const list = members ?? [];
  const known = (id: string) => list.length === 0 || list.includes(id);
  for (const request of [...(scenario.setup ?? []), ...scenario.requests]) {
    if (request.service !== undefined && !known(request.service)) {
      throw new ValidationError(`'${request.service}' is not a member of this system (members: ${list.join(', ')})`);
    }
  }
  if (service !== undefined) {
    if (!known(service)) throw new ValidationError(`'${service}' is not a member of this system (members: ${list.join(', ')})`);
    return service;
  }
  if (list.length > 1) throw new ValidationError(`This system has several services; pass \`service\` (one of: ${list.join(', ')})`);
  return list[0] ?? null;
}

/** Tools every campaign agent may hold; which ones it actually gets comes from its frontmatter. */
export function createCampaignTools(scope: CampaignToolScope): ToolSet {
  const tools: ToolSet = {
    blackboard_read: tool({
      description: 'Read the shared campaign blackboard (newest last): inventory, hypotheses, probe results, hints.',
      inputSchema: z.object({ limit: z.number().int().min(1).max(60).optional() }),
      execute: async (input) => {
        const entries = await scope.blackboard.listEntries(scope.ctx.orgId, scope.campaignId);
        const candidates = await scope.blackboard.listCandidates(scope.ctx.orgId, scope.campaignId);
        return {
          entries: entries.slice(-(input.limit ?? 30)).map((e) => ({
            author: e.authorAgent,
            kind: e.kind,
            playbookId: e.relatedPlaybookId,
            body: e.body,
          })),
          candidates: candidates.map((c) => ({ id: c.id, playbookId: c.playbookId, title: c.title, status: c.status })),
        };
      },
    }),

    blackboard_write: tool({
      description: 'Append a note to the shared campaign blackboard. Entries are never edited, only appended.',
      inputSchema: blackboardWriteSchema,
      execute: async (input) => {
        const entry = await scope.blackboard.appendEntry(scope.ctx, {
          campaignId: scope.campaignId,
          authorAgent: scope.agentName,
          kind: input.kind,
          body: input.body,
          relatedPlaybookId: input.playbookId ?? null,
        });
        return { ok: true, entryId: entry.id };
      },
    }),

    submit_candidate: tool({
      description:
        'Submit a finding candidate for Arbiter confirmation: the exploit scenario, a falsifiable impact check and the owner principal. The Arbiter derives the playbook controls itself and re-runs everything on a fresh instance.',
      inputSchema: submitCandidateSchema,
      execute: async (input) => {
        const playbook = scope.applicablePlaybooks.get(input.playbookId);
        if (!playbook) {
          throw new ValidationError(`Playbook '${input.playbookId}' does not apply to this campaign`);
        }
        const scenario = reviewVariantScenario(input.exploit);
        if (!scenario.ok) throw new ValidationError(`exploit rejected: ${scenario.reason}`);
        const spec = reviewImpactCheck(input.impactCheck);
        if (!spec.ok) throw new ValidationError(`impactCheck rejected: ${spec.reason}`);
        if (!scenarioFitsImpactCheck(spec.spec, scenario.scenario)) {
          throw new ValidationError('impactCheck.responseProbes reference a request index the exploit does not send');
        }
        const declared: CandidateControl[] = playbook.frontmatter.controls.map((rule) => ({
          id: rule.id,
          description: rule.description,
          derivation: rule.derivation,
        }));
        if (input.ownerPrincipal && !scope.principals.has(input.ownerPrincipal)) {
          throw new ValidationError(`Unknown test principal '${input.ownerPrincipal}'`);
        }
        const controls =
          playbook.frontmatter.control_mode === 'adaptive'
            ? adaptiveControls(declared, scenario.scenario, input.ownerPrincipal)
            : declared;
        const needsOwner = playbook.frontmatter.control_mode !== 'adaptive' && controls.some((control) => control.derivation === 'owner_principal');
        if (needsOwner) {
          if (!input.ownerPrincipal) {
            throw new ValidationError(`Playbook '${playbook.frontmatter.id}' needs ownerPrincipal to derive its owner control`);
          }
          if (!scope.principals.has(input.ownerPrincipal)) {
            throw new ValidationError(`Unknown test principal '${input.ownerPrincipal}'`);
          }
        }
        const entryService = resolveEntryService(scope.members, input.service, scenario.scenario);
        // A hunter re-run on uncovered cells may resubmit the same proof; one proof is one candidate.
        const fingerprint = canonicalJson({ exploit: scenario.scenario, oracle: spec.spec, entryService });
        const existing = (await scope.blackboard.listCandidates(scope.ctx.orgId, scope.campaignId)).find(
          (c) =>
            c.playbookId === playbook.frontmatter.id &&
            canonicalJson({ exploit: c.exploit, oracle: c.oracle, entryService: c.entryService }) === fingerprint,
        );
        if (existing) {
          return { ok: true, candidateId: existing.id, duplicate: true, status: existing.status };
        }
        const candidate = await scope.blackboard.submitCandidate(scope.ctx, {
          campaignId: scope.campaignId,
          playbookId: playbook.frontmatter.id,
          submittedByAgent: scope.agentName,
          title: input.title,
          vulnClass: input.vulnClass,
          severity: input.severity,
          exploit: scenario.scenario,
          oracle: spec.spec,
          controls,
          ownerPrincipal: input.ownerPrincipal ?? null,
          entryService,
        });
        return {
          ok: true,
          candidateId: candidate.id,
          controlsTheArbiterWillRun: controls.map((c) => `${c.id} (${c.derivation})`),
        };
      },
    }),

    [FINISH_TASK_TOOL]: tool({
      description: 'Finish your task with a short summary of what you did and found.',
      inputSchema: z.object({ summary: z.string().trim().min(1).max(2000) }),
      execute: async (input) => ({ ok: true, summary: input.summary }),
    }),
  };

  if (scope.recordCellResult) {
    const record = scope.recordCellResult;
    tools.record_cell_result = tool({
      description:
        'Record the result of one playbook matrix cell. The orchestrator checks it against the requests you actually sent (and the candidates you actually submitted) and refuses it when the evidence does not hold. A playbook only counts as run once every cell has a result.',
      inputSchema: recordCellResultInputSchema,
      execute: async (input) => ({ ok: true, ...(await record(input)) }),
    });
  }

  if (scope.registerPrincipal) {
    const register = scope.registerPrincipal;
    tools.register_principal_recipe = tool({
      description: [
        'Register a test principal the campaign acquires itself. Steps run in order:',
        '`http` (a request to the app, e.g. sign up then log in; `extract` pulls a token from the body (JSON path) or a header),',
        '`env_header` (read a variable of the TARGET env file), `jwt_mint` (sign a JWT with a target env secret),',
        '`hmac_sign` (per-request signature with a target env key). `headers` are templates over step variables:',
        '`{{var}}`, plus `{{$method}} {{$path}} {{$body}} {{$timestamp}}` of the request being sent.',
        'The recipe is replayed on every sandbox boot, so make it work on a fresh app AND on one where the account already exists (e.g. sign up, then log in).',
        'The harness test-probes `verify` with and without the credential: it registers only if the authenticated call gets a 2xx and the anonymous one does not.',
        'You never see credential values; afterwards every agent acts as this principal with `{{principal:<name>}}`.',
      ].join(' '),
      inputSchema: registerPrincipalRecipeInputSchema,
      execute: async (input) => ({ ok: true, ...(await register(input)) }),
    });
  }

  if (scope.registerHypothesis) {
    const register = scope.registerHypothesis;
    tools.register_hypothesis = tool({
      description:
        'Register one attack hypothesis (any CWE) you derived from the code. It becomes an open-hunt cell that a hunter must probe for real and record before the campaign may close clean. Register only what the code supports: a concrete input reaching a sink without the check that would stop it.',
      inputSchema: registerHypothesisInputSchema,
      execute: async (input) => ({ ok: true, ...(await register(input)) }),
    });
  }

  if (scope.spawnAgent) {
    const spawn = scope.spawnAgent;
    tools.spawn_agent = tool({
      description:
        'Spawn a campaign agent with a concrete task. Set playbookId when spawning a playbook hunter; a playbook only counts as run once its hunter finishes. Returns the agent summary and remaining budget.',
      inputSchema: z.object({
        agent: z.string().trim().min(1).max(80),
        task: z.string().trim().min(1).max(4000),
        playbookId: z.string().trim().min(1).max(120).optional(),
      }),
      execute: async (input) => spawn(input),
    });
  }

  return tools;
}

/** JSON with object keys sorted, so two structurally equal proofs compare equal. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );
}

/** Controls that show what causes the impact: the payload, the caller's identity, or the overlap. */
const CAUSATION_DERIVATIONS = new Set<CandidateControl['derivation']>(['benign_replay', 'owner_principal', 'sequential_replay']);

/**
 * `control_mode: adaptive` (open hunt): the harness — never Red — keeps every declared control that
 * changes what is sent for this exploit, and refuses the candidate unless one of them can show
 * causation. A control that would send the exploit unchanged proves nothing and is dropped.
 */
export function adaptiveControls(
  declared: readonly CandidateControl[],
  exploit: VariantScenario,
  ownerPrincipal: string | undefined,
): CandidateControl[] {
  const kept = declared.filter((control) => {
    if (control.derivation === 'custom') return false;
    if (control.derivation === 'owner_principal' && !ownerPrincipal) return false;
    try {
      const context = control.derivation === 'owner_principal' ? { ownerAuthHeaders: ownerPlaceholderHeaders(exploit, ownerPrincipal!) } : {};
      return !controlIsNoOp(control, deriveControlScenario(control, exploit, context), exploit);
    } catch {
      return false;
    }
  });
  if (!kept.some((control) => CAUSATION_DERIVATIONS.has(control.derivation))) {
    throw new ValidationError(
      'No control can show what causes this impact: the exploit needs a caller-controlled payload (benign replay), ' +
        'an ownerPrincipal different from the attacker (owner swap), or parallel copies (sequential replay). ' +
        'A finding the Arbiter cannot tell apart from normal use is not accepted.',
    );
  }
  return kept;
}
