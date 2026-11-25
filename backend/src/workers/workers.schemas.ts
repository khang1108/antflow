import { z } from 'zod';
import { workerModelSelectionSchema } from '../integrations/llm/llmProvider.schemas';

export const workerLifecycleStateSchema = z.enum([
  'draft',
  'qualifying',
  'active',
  'suspended',
  'retired',
]);

export const workerAccentColorSchema = z.enum(['purple', 'teal', 'blue', 'pink']);

const nonEmptyStringList = z.array(z.string().trim().min(1).max(300)).max(50);

export const jobDescriptionInputSchema = z.object({
  mission: z.string().trim().min(1).max(1000),
  responsibilities: nonEmptyStringList.default([]),
  permittedOutcomes: nonEmptyStringList.default([]),
  capabilities: nonEmptyStringList.default([]),
  escalationPolicy: z.string().trim().min(1).max(500).default('Escalate to accountable human on policy or approval gate.'),
  kpis: nonEmptyStringList.default([]),
  policyRefs: nonEmptyStringList.default([]),
});
export type JobDescriptionInput = z.infer<typeof jobDescriptionInputSchema>;

export const grantEffectSchema = z.enum(['allow', 'require_approval', 'deny']);

export const capabilityGrantInputSchema = z.object({
  effect: grantEffectSchema.default('allow'),
  actionScope: z.string().trim().min(3).max(120),
  resourceScope: z.string().trim().min(3).max(260),
  conditions: z.record(z.string(), z.unknown()).default({}),
  expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
});

/**
 * Pick from the admin-curated catalog (GET /integrations/llm/available-models); null clears it
 * so the worker follows the org default. Raw runtimeBindingRef input only carries skillPacks.
 */
const modelSelectionInputSchema = workerModelSelectionSchema.nullable().optional();

/**
 * Unified worker creation schema used by both the detailed UI form and JSON import.
 */
export const createWorkerSchema = z.object({
  displayName: z.string().trim().min(1).max(80),
  roleTitle: z.string().trim().min(1).max(100),
  department: z.string().trim().max(80).default(''),
  summary: z.string().trim().max(500).default(''),
  accentColor: workerAccentColorSchema.default('purple'),
  accountableHumanId: z.string().trim().min(1).max(120).optional(),
  runtimeBindingRef: z.string().trim().min(1).max(512).nullable().optional(),
  modelSelection: modelSelectionInputSchema,
  initialJd: jobDescriptionInputSchema,
  initialGrants: z.array(capabilityGrantInputSchema).max(25).default([]),
});

export const updateWorkerProfileSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    displayName: z.string().trim().min(1).max(80).optional(),
    roleTitle: z.string().trim().min(1).max(100).optional(),
    department: z.string().trim().max(80).optional(),
    summary: z.string().trim().max(500).optional(),
    accentColor: workerAccentColorSchema.optional(),
    accountableHumanId: z.string().trim().min(1).max(120).optional(),
    runtimeBindingRef: z.string().trim().min(1).max(512).nullable().optional(),
    modelSelection: modelSelectionInputSchema,
  })
  .refine(
    (val) =>
      val.displayName !== undefined ||
      val.roleTitle !== undefined ||
      val.department !== undefined ||
      val.summary !== undefined ||
      val.accentColor !== undefined ||
      val.accountableHumanId !== undefined ||
      val.runtimeBindingRef !== undefined ||
      val.modelSelection !== undefined,
    { message: 'At least one profile field must be provided for update' },
  );

export const transitionWorkerLifecycleSchema = z.object({
  expectedVersion: z.number().int().positive(),
  nextState: workerLifecycleStateSchema,
  reason: z.string().trim().max(300).optional(),
});

export const createJdVersionBodySchema = jobDescriptionInputSchema;

export const grantCapabilitiesBodySchema = z.object({
  grants: z.array(capabilityGrantInputSchema).min(1).max(25),
});

export const workerIdParamsSchema = z.object({
  workerId: z.string().trim().min(1).max(120),
});

export const workerGrantParamsSchema = z.object({
  workerId: z.string().trim().min(1).max(120),
  grantId: z.string().trim().min(1).max(120),
});

export type CreateWorkerInput = z.infer<typeof createWorkerSchema>;
export type UpdateWorkerProfileInput = z.infer<typeof updateWorkerProfileSchema>;
export type TransitionWorkerLifecycleInput = z.infer<typeof transitionWorkerLifecycleSchema>;
export type CreateJdVersionBodyInput = z.infer<typeof createJdVersionBodySchema>;
export type GrantCapabilitiesBodyInput = z.infer<typeof grantCapabilitiesBodySchema>;
