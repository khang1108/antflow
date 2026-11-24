import { z } from 'zod';
import {
  DEFAULT_CANARY_CONFIG,
  canaryConfigSchema,
  containmentActionKindSchema,
  remediationPolicySchema,
} from '../security-engine/contracts/incident';

/** Signing input for the Autonomy Policy; level 2 stays off unless the signer opts in explicitly. */
export const createRemediationPolicySchema = z.object({
  targetId: z.string().trim().min(1).max(120),
  githubRepo: remediationPolicySchema.shape.githubRepo,
  branchPrefix: z.literal('antflow/fix-').default('antflow/fix-'),
  requiredChecks: z.array(z.enum(['phase1_oracle', 'engagement_held', 'held_out_variants'])).min(3)
    .refine(v => new Set(v).size === 3, 'All mandatory checks are required')
    .default(['phase1_oracle', 'engagement_held', 'held_out_variants']),
  expiresAt: z.string().datetime({ offset: true }),
  level2Enabled: z.boolean().default(false),
  protectedPaths: z.array(z.string().trim().min(1).max(300)).max(100).default([]),
  canary: canaryConfigSchema.default(DEFAULT_CANARY_CONFIG),
  confirmWindowMinutes: z.number().int().min(5).max(10_080).default(10),
  containmentActions: z.array(containmentActionKindSchema).max(10)
    .refine(v => new Set(v).size === v.length, 'containmentActions must not repeat').default([]),
});
export const createAutonomyPolicySchema = createRemediationPolicySchema;
export const revokeRemediationPolicySchema = z.object({ reason: z.string().trim().max(1000).optional() });
export const listPoliciesQuerySchema = z.object({
  targetId: z.string().trim().min(1).max(120).optional(),
  status: z.enum(['active', 'revoked', 'expired']).optional(),
});
export const approvalDecisionSchema = z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().trim().max(1000).optional() });
export const approvalSchema = z.object({
  id: z.string(), orgId: z.string(), sessionId: z.string(), workerId: z.string(),
  actionFingerprint: z.string(), subject: z.string(), resource: z.string(), scope: z.string(),
  policyVersion: z.string(), status: z.enum(['pending', 'consumed', 'rejected', 'expired']),
  decisionByPrincipalId: z.string().nullable(), decisionReason: z.string().nullable(),
  expiresAt: z.string().datetime({ offset: true }), decidedAt: z.string().nullable(),
  consumedAt: z.string().nullable(), createdAt: z.string().datetime({ offset: true }),
});
