import { z } from 'zod';

export const kpisSchema = z.object({
    m1Exposure: z.object({
      measuredIncidents: z.number().int().nonnegative(),
      openIncidentsCount: z.number().int().nonnegative(),
      medianToContainmentMs: z.number().nonnegative().nullable(),
      medianToVerifiedFixMs: z.number().nonnegative().nullable(),
      medianToProtectedMs: z.number().nonnegative().nullable(),
      industryBenchmarkDays: z.number().int().positive(),
    }),
    m2m3Shield: z.object({
      totalRequests: z.number().int().nonnegative(),
      blockedRequests: z.number().int().nonnegative(),
      attackerRequests: z.number().int().nonnegative(),
      attackerBlocked: z.number().int().nonnegative(),
      attackerSucceeded: z.number().int().nonnegative(),
      attackBlockRatePct: z.number().min(0).max(100).nullable(),
      attackerPassRatePct: z.number().min(0).max(100).nullable(),
      legitRequests: z.number().int().nonnegative(),
      legitBlocked: z.number().int().nonnegative(),
      falsePositiveRatePct: z.number().min(0).max(100).nullable(),
      activeContainmentCount: z.number().int().nonnegative(),
    }),
    m4m5Trust: z.object({
      totalTrustEvaluations: z.number().int().nonnegative(),
      verifiedCount: z.number().int().nonnegative(),
      rejectedCount: z.number().int().nonnegative(),
      passRatePct: z.number().min(0).max(100).nullable(),
      round1FindingsCount: z.number().int().nonnegative(),
      round1BypassedCount: z.number().int().nonnegative(),
      round1BypassRatePct: z.number().min(0).max(100).nullable(),
      /** Design §9: failed patch-verification checks in the window. */
      checkRejections: z.object({
        tests: z.number().int().nonnegative(),
        judge_fixed: z.number().int().nonnegative(),
        integrity: z.number().int().nonnegative(),
      }),
    }),
    m6Rollout: z.object({
      totalRollouts: z.number().int().nonnegative(),
      passedCount: z.number().int().nonnegative(),
      rolledBackCount: z.number().int().nonnegative(),
      activeCount: z.number().int().nonnegative(),
      medianRollbackLatencyMs: z.number().nonnegative().nullable(),
    }),
    m7m8Operations: z.object({
      inputTokens: z.number().int().nonnegative(),
      outputTokens: z.number().int().nonnegative(),
      estimatedUsd: z.number().nonnegative(),
      sandboxRuns: z.number().int().nonnegative(),
      sandboxMs: z.number().int().nonnegative(),
      avgUsdPerIncident: z.number().nonnegative().nullable(),
      deterministicZeroTokenFixes: z.number().int().nonnegative(),
      totalVerifiedFixes: z.number().int().nonnegative(),
      iamDeniedCount: z.number().int().nonnegative(),
      iamUnauthorizedSuccessCount: z.literal(0),
    }),
  });
