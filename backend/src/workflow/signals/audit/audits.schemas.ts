import { z } from 'zod';
import { auditScopeSchema } from '../../../contracts/types';
import { auditHypothesisSchema } from '../../../contracts/incident';
import { SYSTEM_ID_PATTERN } from '../../../contracts/system';

/**
 * A git ref handed to `git worktree add`. It must not start with `-` (option injection) and must not
 * contain `..` or characters git refuses anyway.
 */
export const gitRefSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/, 'baseRef must be a plain branch, tag or commit')
  .refine((ref) => !ref.includes('..') && !ref.endsWith('.lock') && !ref.endsWith('/'), 'baseRef is not a valid git ref');

/** Design §14.6: an audit attacks a system; a `targetId` resolves to the system it belongs to. */
export const startAuditBodySchema = z
  .object({
    targetId: z.string().trim().min(1).max(120).optional(),
    systemId: z.string().trim().regex(SYSTEM_ID_PATTERN, 'invalid systemId').optional(),
    auditScope: auditScopeSchema.default('full_service'),
    baseRef: gitRefSchema.optional(),
  })
  .refine((body) => body.targetId !== undefined || body.systemId !== undefined, 'targetId or systemId is required');
export type StartAuditInput = z.infer<typeof startAuditBodySchema>;

/** `inconclusive`: nothing confirmed, but the campaign could not evidence every playbook cell (see `error`). */
export const auditRunStatusSchema = z.enum(['running', 'completed', 'inconclusive', 'failed', 'unsupported_runtime']);
export type AuditRunStatus = z.infer<typeof auditRunStatusSchema>;

export const auditRunIdParamsSchema = z.object({ id: z.string().trim().min(1).max(120) });

export const listAuditRunsQuerySchema = z.object({
  targetId: z.string().trim().min(1).max(120).optional(),
  systemId: z.string().trim().regex(SYSTEM_ID_PATTERN).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const storedHypothesesSchema = z.array(auditHypothesisSchema);
export const storedIncidentIdsSchema = z.array(z.string().min(1));

export interface AuditRunRecord {
  id: string;
  orgId: string;
  /** The entry member of the audited system. */
  targetId: string;
  systemId: string | null;
  /** Plan 6.12: the campaign this run drives, set as soon as the campaign exists. */
  campaignId: string | null;
  auditScope: string;
  trigger: string;
  baseRef: string | null;
  headCommit: string | null;
  status: AuditRunStatus;
  hypotheses: z.infer<typeof storedHypothesesSchema>;
  incidentIds: string[];
  error: string | null;
  requestedBy: string;
  startedAt: string;
  completedAt: string | null;
  modelId: string | null;
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number | null;
}
