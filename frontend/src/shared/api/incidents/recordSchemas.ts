import { z } from 'zod';
import { advisorySeveritySchema, incidentSourceSchema, incidentStatusSchema, incidentSummarySchema, type IncidentSummary } from '@contracts/index';

export const rawIncidentRecordSchema = z
  .object({
    id: z.string().min(1),
    orgId: z.string().min(1),
    source: incidentSourceSchema,
    targetId: z.string().min(1),
    advisoryId: z.string().nullable(),
    accountableHumanId: z.string().min(1),
    status: incidentStatusSchema,
    severity: advisorySeveritySchema.nullable(),
    title: z.string().optional(),
    detail: z.object({
      campaignCandidate: z.object({ campaignId: z.string().min(1), candidateId: z.string().min(1) }).nullable().optional(),
    }).optional(),
    containmentMode: z.enum(['none', 'active', 'lifted', 'expired']).optional(),
    findingsCount: z.number().int().nonnegative().optional(),
    openedAt: z.string().optional(),
    createdAt: z.string().optional(),
    updatedAt: z.string(),
    closedAt: z.string().nullable(),
  })
  .passthrough();

export function toIncidentSummary(raw: z.infer<typeof rawIncidentRecordSchema>): IncidentSummary {
  const openedAt = raw.openedAt ?? raw.createdAt ?? raw.updatedAt;
  return incidentSummarySchema.parse({
    id: raw.id,
    orgId: raw.orgId,
    source: raw.source,
    targetId: raw.targetId,
    advisoryId: raw.advisoryId,
    accountableHumanId: raw.accountableHumanId,
    status: raw.status,
    severity: raw.severity,
    title: raw.title ?? `${raw.advisoryId ?? raw.source.toUpperCase()} on ${raw.targetId}`,
    containmentMode: raw.containmentMode ?? 'none',
    findingsCount: raw.findingsCount ?? 0,
    openedAt,
    updatedAt: raw.updatedAt,
    closedAt: raw.closedAt,
  });
}

export const listIncidentsResponseSchema = z.object({
  incidents: z.array(rawIncidentRecordSchema),
});

export const rawIncidentDetailResponseSchema = z
  .object({
    incident: rawIncidentRecordSchema,
    findings: z.array(z.unknown()).optional(),
    artifacts: z.array(z.unknown()).optional(),
    cveBlock: z.unknown().optional(),
    impactBlock: z.unknown().optional(),
    evidenceBlock: z.unknown().optional(),
    remediationBlock: z.unknown().optional(),
  })
  .passthrough();
