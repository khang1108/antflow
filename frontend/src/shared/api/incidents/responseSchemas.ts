import { z } from 'zod';
import { costRecordSchema, type IncidentSource, type IncidentStatus } from '@contracts/index';
import { securitySseEventTypeSchema } from '../securityApi';
import { targetImportOutcomeSchema, advisoryRecordSummarySchema } from './advisorySchemas';

export const importAdvisoryResponseSchema = z.object({
  advisory: advisoryRecordSummarySchema,
  createdNew: z.boolean(),
  results: z.array(targetImportOutcomeSchema),
});

export type ImportAdvisoryResponse = z.infer<typeof importAdvisoryResponseSchema>;

export const listAdvisoriesResponseSchema = z.object({
  advisories: z.array(advisoryRecordSummarySchema),
});

export const incidentStreamEventSchema = z.object({
  sequenceNumber: z.number().int().nonnegative(),
  eventType: securitySseEventTypeSchema.or(z.string().min(1)),
  payload: z.record(z.string(), z.unknown()).optional(),
  occurredAt: z.string().optional(),
  createdAt: z.string().optional(),
});

export type IncidentStreamEvent = z.infer<typeof incidentStreamEventSchema>;

export const costTotalsSchema = z.object({
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  estimatedUsd: z.number().nonnegative(),
  sandboxRuns: z.number().int().nonnegative(),
  sandboxMs: z.number().int().nonnegative(),
});

export const roleCostBreakdownSchema = costTotalsSchema.extend({
  role: z.string().min(1),
});

export const incidentCostResponseSchema = z.object({
  incidentId: z.string(),
  totals: costTotalsSchema,
  byRole: z.array(roleCostBreakdownSchema),
  records: z.array(costRecordSchema),
});

export type IncidentCostResponse = z.infer<typeof incidentCostResponseSchema>;

export interface IncidentListFilter {
  status?: IncidentStatus;
  source?: IncidentSource;
  targetId?: string;
}
