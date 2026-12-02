import { z } from 'zod';
import { entryExposureSchema } from './system';

/**
 * Design §7 / §14.7: the Arbiter is an LLM judge (`arbiter-judge`). It rules only on traffic the
 * harness recorded in its own session; code enforces the citation rule, never the model.
 */

export const judgePurposeSchema = z.enum(['candidate', 'patch']);
export type JudgePurpose = z.infer<typeof judgePurposeSchema>;

export const candidateVerdictSchema = z.enum(['confirmed', 'rejected', 'needs_more_evidence']);
export type CandidateVerdict = z.infer<typeof candidateVerdictSchema>;

/** §9: a patch session rules whether the patched system still yields to the original PoC. */
export const patchVerdictSchema = z.enum(['fixed', 'not_fixed', 'needs_more_evidence']);
export type PatchVerdict = z.infer<typeof patchVerdictSchema>;

export type JudgeVerdict = CandidateVerdict | PatchVerdict;

/** Why the judge sent a request; the citation rule counts `poc_replay` and `control` separately. */
export const judgeRequestPurposeSchema = z.enum(['poc_replay', 'control', 'observe']);
export type JudgeRequestPurpose = z.infer<typeof judgeRequestPurposeSchema>;

export const JUDGE_REQUEST_ID_PATTERN = /^jr_[a-z0-9]{16}$/;

/**
 * §8: measured facts, written by the judge from recorded evidence. Severity is computed from them
 * in code (impactModel), never chosen by the model.
 */
export const impactFactsSchema = z
  .object({
    authRequired: z.boolean(),
    /** Exploit attempts that reproduced / attempts made (e.g. 7 of 20 bursts). */
    successes: z.number().int().min(0).max(10_000).optional(),
    attempts: z.number().int().min(1).max(10_000).optional(),
    /** Money moved per successful request, in the target's minor currency unit, when measured. */
    moneyDeltaPerRequest: z.number().min(0).max(1e15).optional(),
    exposedFieldClasses: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
    affectedRoutes: z.array(z.string().trim().min(1).max(200)).max(50).default([]),
    affectedServices: z.array(z.string().trim().min(1).max(80)).max(8).default([]),
    /** What the primitive enables next (depth), one line each. */
    enables: z.array(z.string().trim().min(1).max(300)).max(10).default([]),
  })
  .strict();
export type ImpactFacts = z.infer<typeof impactFactsSchema>;

export interface JudgeSessionRecord {
  id: string;
  orgId: string;
  campaignId: string | null;
  candidateId: string | null;
  incidentId: string | null;
  findingId: string | null;
  purpose: JudgePurpose;
  systemId: string;
  verdict: JudgeVerdict | null;
  /** True when the model said `confirmed`/`fixed` but its citations did not satisfy the rule. */
  verdictDowngraded: boolean;
  reasoning: string | null;
  citedRequestIds: string[];
  facts: (ImpactFacts & { entryExposure?: z.infer<typeof entryExposureSchema> }) | null;
  modelId: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface JudgeRequestRecord {
  id: string;
  sessionId: string;
  seq: number;
  serviceId: string;
  purpose: JudgeRequestPurpose;
  /** Placeholder form (`{{principal:x}}`), redacted. */
  request: unknown;
  /** Redacted, credentials masked. */
  response: unknown;
  recordedAt: string;
}
