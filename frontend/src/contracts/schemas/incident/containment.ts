import { z } from 'zod';
import { relativePathSchema } from './primitives';
import { variantHttpMethodSchema } from './scenarios';
import { containmentActionKindSchema } from './policies';
import { isoDatetime } from './rollouts';

export const gatewayRuleMatcherSchema = z.object({
  location: z.enum(['body', 'query', 'header', 'path']),
  /** Case-insensitive regex source, matched against the decoded location; bounded to limit ReDoS. */
  pattern: z.string().min(1).max(200),
});

export type GatewayRuleMatcher = z.infer<typeof gatewayRuleMatcherSchema>;

/** Deterministic block rule derived from a confirmed exploit (no LLM). */
export const gatewayRuleSchema = z.object({
  id: z.string().trim().min(1).max(120),
  kind: containmentActionKindSchema,
  method: variantHttpMethodSchema.nullable(),
  path: relativePathSchema,
  /** The request is blocked when method/path match and ANY matcher matches. */
  matchers: z.array(gatewayRuleMatcherSchema).min(1).max(20),
  description: z.string().trim().min(1).max(500),
});

export type GatewayRule = z.infer<typeof gatewayRuleSchema>;

export const containmentActionStatusSchema = z.enum(['pending_approval', 'active', 'lifted', 'expired']);

export type ContainmentActionStatus = z.infer<typeof containmentActionStatusSchema>;

export const containmentRenewalInputSchema = z.object({
  expectedExpiresAt: isoDatetime(),
  expiresAt: isoDatetime(),
  reason: z.string().trim().min(1).max(500),
}).strict();

export const containmentDeploymentInputSchema = z.object({
  environment: z.string().trim().min(1).max(100),
  revision: z.string().trim().min(1).max(200),
  evidence: z.string().trim().min(1).max(1000),
  note: z.string().trim().max(500).default(''),
}).strict();

export const containmentDeploymentSchema = z.object({
  environment: z.string().trim().min(1).max(100),
  revision: z.string().trim().min(1).max(200),
  evidence: z.string().trim().min(1).max(1000),
  note: z.string().max(500),
  confirmedBy: z.string().min(1),
  confirmedAt: isoDatetime(),
});

export const containmentHistoryEntrySchema = z.object({
  kind: z.enum(['activated', 'rejected', 'renewed', 'deployment_confirmed', 'lifted', 'expired']),
  at: isoDatetime(),
  actorId: z.string().min(1),
  note: z.string().max(1500),
});

/** containment-reviewer's advisory review: never changes the rule or the action's status. */
export const containmentReviewSchema = z.object({
  falsePositiveRate: z.number().min(0).max(1),
  sampledLegitRequests: z.number().int().nonnegative(),
  matchedLegitRequests: z.number().int().nonnegative(),
  rationale: z.string().max(1200).nullable(),
  reviewedBy: z.string().min(1).nullable(),
  reviewedAt: isoDatetime(),
});

export type ContainmentReview = z.infer<typeof containmentReviewSchema>;

export const containmentActionSchema = z.object({
  id: z.string().trim().min(1),
  orgId: z.string().trim().min(1),
  incidentId: z.string().trim().min(1),
  targetId: z.string().trim().min(1),
  kind: containmentActionKindSchema,
  status: containmentActionStatusSchema,
  rule: gatewayRuleSchema,
  policyId: z.string().trim().min(1).nullable(),
  approvalRequestId: z.string().trim().min(1).nullable(),
  activatedAt: isoDatetime().nullable(),
  expiresAt: isoDatetime(),
  liftedAt: isoDatetime().nullable(),
  liftedBy: z.string().trim().min(1).nullable(),
  liftReason: z.string().max(500).nullable(),
  deployment: containmentDeploymentSchema.nullable().default(null),
  history: z.array(containmentHistoryEntrySchema).default([]),
  review: containmentReviewSchema.nullable().default(null),
  createdAt: isoDatetime(),
});

export type ContainmentAction = z.infer<typeof containmentActionSchema>;

export const detectionRuleSchema = z.object({
  id: z.string().trim().min(1),
  orgId: z.string().trim().min(1),
  incidentId: z.string().trim().min(1),
  targetId: z.string().trim().min(1),
  rule: gatewayRuleSchema,
  hits: z.number().int().nonnegative(),
  lastHitAt: isoDatetime().nullable(),
  createdAt: isoDatetime(),
});

export type DetectionRule = z.infer<typeof detectionRuleSchema>;
