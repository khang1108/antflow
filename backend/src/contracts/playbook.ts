import { z } from 'zod';
import { REASONING_EFFORTS } from './reasoningEffort';

/**
 * Design §4/§5: agents, playbooks and skill packs are markdown files (YAML frontmatter + body)
 * validated against these schemas at boot. `tools:` on an agent is its allowlist: the loader
 * rejects a tool above the team's ceiling or one only a human may trigger, and every call is
 * checked again at runtime (`workforce/harness/agentPermissions.ts`).
 */

/** The response team is these four teams of agents; a team is the unit of model config and kill switch. */
export const AGENT_TEAMS = ['red', 'blue', 'arbiter', 'intel'] as const;
export const agentTeamSchema = z.enum(AGENT_TEAMS);
export type AgentTeam = z.infer<typeof agentTeamSchema>;

/**
 * An agent runs on its team's model (or an org override) and declares how hard it reasons. Required, with no
 * default: an agent that omits it would silently run at the provider's own (often high) default.
 */
export const agentEffortSchema = z.enum(REASONING_EFFORTS);

/**
 * Design §4 `output:`: the registered result contract an agent must end with. Each name is the
 * Zod schema of a terminal tool's input (the tool validates it); a run that ends without one
 * successful call of any listed tool has no output, whatever its text says.
 */
export const AGENT_OUTPUT_CONTRACTS = {
  rootCauseSchema: ['submit_root_cause'],
  remediationPlanSchema: ['submit_remediation_plan', 'report_unpatchable'],
  regressionTestSchema: ['submit_regression_test'],
  variantsSchema: ['submit_variants'],
  judgeVerdictSchema: ['submit_verdict'],
  triggerAssessmentSchema: ['submit_trigger_assessment'],
  findingCandidateSchema: ['submit_candidate'],
  taskSummarySchema: ['finish_task'],
  environmentPlanSchema: ['finish_task'],
} as const satisfies Record<string, readonly string[]>;
export type AgentOutputContract = keyof typeof AGENT_OUTPUT_CONTRACTS;
const agentOutputNames = Object.keys(AGENT_OUTPUT_CONTRACTS) as [AgentOutputContract, ...AgentOutputContract[]];

const SLUG_REGEX = /^[a-z][a-z0-9-]*$/;

export const agentDefinitionFrontmatterSchema = z.object({
  name: z.string().trim().regex(SLUG_REGEX, 'name must be a lowercase-hyphen slug'),
  team: agentTeamSchema,
  effort: agentEffortSchema,
  /** Allowlist; empty for a text-only agent (e.g. containment-reviewer). */
  tools: z.array(z.string().trim().min(1).max(80)).default([]),
  skills: z.array(z.string().trim().min(1).max(80)).default([]),
  playbooks: z.array(z.string().trim().min(1).max(80)).default([]),
  max_steps: z.number().int().positive().max(200).default(30),
  /**
   * Where the agent runs: inside a red-team campaign (red-lead may spawn it), or inside the
   * Red <-> Blue engagement of a confirmed finding (05-engagement only, never spawnable), or
   * `standalone`: run directly by a service for one task (e.g. skill-improver), `review`: an
   * advisory review of a deterministic decision it can never change (gatekeeper, containment), or
   * `signal`: reads one incoming signal (advisory digest, anomaly triage).
   */
  stage: z.enum(['campaign', 'engagement', 'standalone', 'review', 'signal']).default('campaign'),
  output: z.enum(agentOutputNames).optional(),
})
  // Unknown keys fail boot, so a stale field (e.g. the removed `model_tier`) cannot linger unnoticed.
  .strict();
export type AgentDefinitionFrontmatter = z.infer<typeof agentDefinitionFrontmatterSchema>;

export interface AgentDefinition {
  frontmatter: AgentDefinitionFrontmatter;
  /** System prompt body, everything after the closing `---` of the frontmatter block. */
  systemPrompt: string;
  sourcePath: string;
}

export const playbookBasisSchema = z.string().trim().min(1).max(80);

/**
 * `applies_when` is evaluated by code against the live code graph (design §5 part 1); kept as an
 * opaque, versioned query string here (e.g. a code-graph DSL expression) rather than a fixed Zod
 * shape, so new query capability can be added without a schema migration on every playbook file.
 */
export const playbookAppliesWhenSchema = z.object({
  graphQuery: z.string().trim().min(1).max(2000),
});
export type PlaybookAppliesWhen = z.infer<typeof playbookAppliesWhenSchema>;

export const playbookMatrixDimensionSchema = z.object({
  name: z.string().trim().min(1).max(60),
  /** Either a literal value list, or `<applies_when>` meaning "one cell per matched graph node". */
  values: z.union([z.array(z.string().trim().min(1).max(200)).min(1), z.literal('<applies_when>')]),
});
export type PlaybookMatrixDimension = z.infer<typeof playbookMatrixDimensionSchema>;

export const playbookControlRuleSchema = z.object({
  id: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(300),
  derivation: z.enum(['owner_principal', 'anonymous_principal', 'sequential_replay', 'benign_replay', 'custom']),
});
export type PlaybookControlRule = z.infer<typeof playbookControlRuleSchema>;

export const playbookFrontmatterSchema = z.object({
  id: z.string().trim().regex(SLUG_REGEX, 'id must be a lowercase-hyphen slug'),
  version: z.number().int().positive(),
  basis: z.array(playbookBasisSchema).min(1),
  applies_when: playbookAppliesWhenSchema,
  setup: z.array(z.string().trim().min(1).max(200)).default([]),
  matrix: z.array(playbookMatrixDimensionSchema).default([]),
  techniques: z.array(z.string().trim().min(1).max(200)).default([]),
  oracle_hint: z.string().trim().min(1).max(500),
  controls: z.array(playbookControlRuleSchema).min(1),
  /**
   * `fixed`: every control listed runs. `adaptive` (open-ended hunting, where the bug class is not
   * known up front): the harness runs every listed control that discriminates for the submitted
   * exploit, and refuses a candidate unless one of them shows causation (payload, identity or
   * concurrency). Red never picks.
   */
  control_mode: z.enum(['fixed', 'adaptive']).default('fixed'),
  /**
   * Which campaign kinds run this playbook. Graph-wide playbooks (BOLA, race) belong to audits;
   * an advisory campaign only verifies its advisory, never sweeps the whole target.
   */
  campaign_kinds: z.array(z.enum(['audit', 'advisory', 'runtime'])).min(1).default(['audit']),
  impact: z.array(z.string().trim().min(1).max(80)).default([]),
});
export type PlaybookFrontmatter = z.infer<typeof playbookFrontmatterSchema>;

export interface PlaybookDefinition {
  frontmatter: PlaybookFrontmatter;
  /** Prose body: setup narrative, technique descriptions, worked notes for the agent. */
  body: string;
  sourcePath: string;
}

export const skillPackFrontmatterSchema = z.object({
  id: z.string().trim().regex(SLUG_REGEX, 'id must be a lowercase-hyphen slug'),
  label: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(500),
  basis: z.array(playbookBasisSchema).default([]),
});
export type SkillPackFrontmatter = z.infer<typeof skillPackFrontmatterSchema>;

export interface SkillPackDefinition {
  frontmatter: SkillPackFrontmatter;
  body: string;
  sourcePath: string;
}

/** True when the agent declares no output, or one of its contract's tools succeeded at least once. */
export function declaredOutputSatisfied(
  frontmatter: Pick<AgentDefinitionFrontmatter, 'output'>,
  calls: ReadonlyArray<{ toolName: string; isError?: boolean }>,
): boolean {
  if (!frontmatter.output) return true;
  const tools: readonly string[] = AGENT_OUTPUT_CONTRACTS[frontmatter.output];
  return calls.some((c) => tools.includes(c.toolName) && !c.isError);
}
