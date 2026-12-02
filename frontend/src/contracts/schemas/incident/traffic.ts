import { z } from 'zod';
import { isoDatetime, deploymentVariantSchema } from './rollouts';

/** Display-only traffic tag from the demo generator; never used for block or rollback decisions. */
export const demoActorSchema = z.enum(['legit', 'attacker']);

export type DemoActor = z.infer<typeof demoActorSchema>;

export const trafficEventSchema = z.object({
  id: z.string().trim().min(1),
  orgId: z.string().trim().min(1),
  targetId: z.string().trim().min(1),
  variant: deploymentVariantSchema.nullable(),
  method: z.string().max(10),
  /** PII-masked path (no query string). */
  path: z.string().max(500),
  status: z.number().int().min(0).max(999),
  latencyMs: z.number().int().nonnegative(),
  blockedByRuleId: z.string().nullable(),
  demoActor: demoActorSchema.nullable(),
  /** Attacker request that actually changed state (demo generator self-check); null if unknown. */
  attackSucceeded: z.boolean().nullable(),
  occurredAt: isoDatetime(),
});

export type TrafficEvent = z.infer<typeof trafficEventSchema>;

export const ratioSchema = z.object({
  numerator: z.number().int().nonnegative(),
  denominator: z.number().int().nonnegative(),
  /** null when denominator is 0 (no data, never a fake 0%). */
  pct: z.number().min(0).max(100).nullable(),
});

/** Demo metrics measured from real events (spec §9.3); null = not reached / no data yet. */
export const incidentMetricsSchema = z.object({
  incidentId: z.string().trim().min(1),
  m1: z.object({
    openedAt: isoDatetime(),
    containedAt: isoDatetime().nullable(),
    verifiedFixAt: isoDatetime().nullable(),
    protectedAt: isoDatetime().nullable(),
    toContainmentMs: z.number().int().nonnegative().nullable(),
    toVerifiedFixMs: z.number().int().nonnegative().nullable(),
    toProtectedMs: z.number().int().nonnegative().nullable(),
  }),
  m2: z.object({
    attackerSuccessBefore: ratioSchema,
    attackerSuccessAfterContainment: ratioSchema,
    attackerSuccessAfterRollback: ratioSchema,
  }),
  m3: z.object({ legitBlocked: ratioSchema }),
  m6: z.object({
    rollbackLatencyMs: z.number().int().nonnegative().nullable(),
    candidateRequestsBeforeRollback: z.number().int().nonnegative().nullable(),
  }),
});

export type IncidentMetrics = z.infer<typeof incidentMetricsSchema>;
