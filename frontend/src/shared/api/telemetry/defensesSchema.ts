import { z } from 'zod';

export const activeDefensesSchema = z.object({
    containmentShields: z.array(
      z.object({
        id: z.string(),
        incidentId: z.string(),
        targetId: z.string(),
        status: z.enum(['pending_approval', 'active']),
        activatedAt: z.string().nullable(),
        expiresAt: z.string(),
        ruleSummary: z.string(),
      }),
    ),
    recentRollouts: z.array(
      z.object({
        id: z.string(),
        incidentId: z.string(),
        findingId: z.string(),
        targetId: z.string(),
        status: z.string(),
        currentWeightPct: z.number().nullable(),
        rollbackReason: z.string().nullable(),
        rollbackLatencyMs: z.number().nullable(),
        startedAt: z.string(),
        endedAt: z.string().nullable(),
      }),
    ),
    openAnomalyClusters: z.array(
      z.object({
        id: z.string(),
        targetId: z.string(),
        kind: z.string(),
        path: z.string(),
        eventCount: z.number().int().nonnegative(),
        triageLabel: z.string().nullable(),
        incidentId: z.string().nullable(),
        lastSeenAt: z.string(),
        evidence: z.record(z.string(), z.unknown()).optional(),
      }),
    ),
    pendingApprovals: z
      .array(
        z.object({
          id: z.string(),
          incidentId: z.string().nullable(),
          findingId: z.string().nullable(),
          targetId: z.string().nullable(),
          githubRepo: z.string().nullable(),
          branchName: z.string().nullable(),
          expiresAt: z.string(),
          createdAt: z.string(),
        }),
      )
      .default([]),
  });
