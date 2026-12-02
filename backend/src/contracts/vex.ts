import { z } from 'zod';
import { reachablePathSchema } from './incident';

const isoDatetime = () => z.string().datetime({ offset: true, message: 'must be a valid ISO-8601 datetime with timezone offset' });

/**
 * Design §6: where an advisory campaign ended. Steps 1-3 exit early with a negative status (a
 * reviewed "this CVE does not affect us, because …"); step 4 `exploitable` opens an incident.
 * `under_investigation` is the honest result when the chain could not decide (an ungraphable
 * runtime, or a trigger the analyst judged satisfiable that no hunter could confirm).
 */
export const vexStatusSchema = z.enum([
  'not_present',
  'present_not_reachable',
  'reachable_not_triggerable',
  'exploitable',
  'under_investigation',
]);
export type VexStatus = z.infer<typeof vexStatusSchema>;

export const fixCommitEvidenceSchema = z.object({
  url: z.string().url().max(500),
  repo: z.string().max(200),
  sha: z.string().regex(/^[0-9a-f]{7,40}$/),
  filesChanged: z.array(z.string().max(500)).max(50),
  /** True when the diff was cut at the byte budget before reaching the analyst. */
  truncated: z.boolean(),
});
export type FixCommitEvidence = z.infer<typeof fixCommitEvidenceSchema>;

export const triggerAssessmentSchema = z.object({
  triggerable: z.boolean(),
  /** Which symbol, which argument, what value shape (from the fix diff when one was found). */
  condition: z.string().trim().min(1).max(1500),
  /** Which route and request part carries the value, or why none can. */
  carrier: z.string().trim().min(1).max(1000),
  observableImpact: z.string().trim().max(1000).default(''),
  /** Code locations the judgement rests on (file:line), from the given call-site excerpts. */
  evidence: z.array(z.string().trim().min(1).max(300)).max(20).default([]),
});
export type TriggerAssessment = z.infer<typeof triggerAssessmentSchema>;

/** One step of the §6 chain, in order; the last one present is where the chain stopped. */
export const vexEvidenceStepSchema = z.discriminatedUnion('step', [
  z.object({
    step: z.literal(1),
    question: z.literal('installed'),
    package: z.string().max(214),
    resolvedVersion: z.string().max(100).nullable(),
    lockfilePath: z.string().max(500).nullable(),
    affectedRanges: z.array(z.string().max(200)).max(50),
    detail: z.string().max(1000),
  }),
  z.object({
    step: z.literal(2),
    question: z.literal('called'),
    vulnerableSymbols: z.array(z.string().max(200)).max(50),
    symbolsVerified: z.boolean(),
    reachablePaths: z.array(reachablePathSchema).max(50),
    detail: z.string().max(1000),
  }),
  z.object({
    step: z.literal(3),
    question: z.literal('triggerable'),
    fixCommits: z.array(fixCommitEvidenceSchema).max(5),
    assessment: triggerAssessmentSchema.nullable(),
    detail: z.string().max(1000),
  }),
  z.object({
    step: z.literal(4),
    question: z.literal('exploitable'),
    campaignId: z.string().max(120),
    candidateId: z.string().max(120).nullable(),
    incidentId: z.string().max(120).nullable(),
    detail: z.string().max(1000),
  }),
]);
export type VexEvidenceStep = z.infer<typeof vexEvidenceStepSchema>;

export const vexStatementSchema = z.object({
  id: z.string(),
  targetId: z.string(),
  advisoryId: z.string(),
  aliases: z.array(z.string()),
  package: z.string(),
  status: vexStatusSchema,
  evidence: z.array(vexEvidenceStepSchema).min(1),
  campaignId: z.string().nullable(),
  incidentId: z.string().nullable(),
  reviewedBy: z.string().nullable(),
  reviewedAt: isoDatetime().nullable(),
  reviewNote: z.string().nullable(),
  createdAt: isoDatetime(),
  updatedAt: isoDatetime(),
});
export type VexStatement = z.infer<typeof vexStatementSchema>;

/** OpenVEX v0.2.0 status + justification for one of our statuses. */
export function openVexStatusFor(status: VexStatus): {
  status: 'not_affected' | 'affected' | 'under_investigation';
  justification?: 'component_not_present' | 'vulnerable_code_not_in_execute_path' | 'vulnerable_code_cannot_be_controlled_by_adversary';
} {
  switch (status) {
    case 'not_present':
      return { status: 'not_affected', justification: 'component_not_present' };
    case 'present_not_reachable':
      return { status: 'not_affected', justification: 'vulnerable_code_not_in_execute_path' };
    case 'reachable_not_triggerable':
      return { status: 'not_affected', justification: 'vulnerable_code_cannot_be_controlled_by_adversary' };
    case 'exploitable':
      return { status: 'affected' };
    case 'under_investigation':
      return { status: 'under_investigation' };
  }
}

function lastDetail(statement: VexStatement): string {
  return statement.evidence[statement.evidence.length - 1]!.detail;
}

/**
 * An OpenVEX document for a set of statements. Products are named by target id (`antflow:target/…`)
 * with the package as a subcomponent; unreviewed negative statements are exported as
 * `under_investigation`, never as a `not_affected` nobody signed off.
 */
export function toOpenVexDocument(input: {
  documentId: string;
  author: string;
  timestamp: string;
  statements: readonly VexStatement[];
}): Record<string, unknown> {
  return {
    '@context': 'https://openvex.dev/ns/v0.2.0',
    '@id': input.documentId,
    author: input.author,
    timestamp: input.timestamp,
    version: 1,
    statements: input.statements.map((s) => {
      const mapped = openVexStatusFor(s.status);
      const unreviewedNegative = mapped.status === 'not_affected' && s.reviewedAt === null;
      const effective = unreviewedNegative ? { status: 'under_investigation' as const } : mapped;
      return {
        vulnerability: { name: s.advisoryId, ...(s.aliases.length > 0 ? { aliases: s.aliases } : {}) },
        products: [{ '@id': `antflow:target/${s.targetId}`, subcomponents: [{ '@id': `pkg:${s.package}` }] }],
        status: effective.status,
        ...(effective.justification ? { justification: effective.justification } : {}),
        ...(effective.status === 'not_affected' ? { impact_statement: lastDetail(s) } : {}),
        ...(effective.status === 'affected' ? { action_statement: `Tracked as incident ${s.incidentId ?? 'pending'}` } : {}),
        ...(unreviewedNegative ? { status_notes: `Chain result '${s.status}' awaits human review: ${lastDetail(s)}` } : {}),
        timestamp: s.updatedAt,
      };
    }),
  };
}
