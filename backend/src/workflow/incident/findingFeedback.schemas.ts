import { z } from 'zod';

/** Design §10.1 verdicts. Everything but `true_positive` closes a still-open incident. */
export const findingFeedbackVerdictSchema = z.enum(['true_positive', 'false_positive', 'accepted_risk', 'duplicate']);
export type FindingFeedbackVerdict = z.infer<typeof findingFeedbackVerdictSchema>;

export const recordFindingFeedbackBodySchema = z
  .object({
    verdict: findingFeedbackVerdictSchema,
    note: z.string().trim().min(1).max(1000).optional(),
    duplicateOfIncidentId: z.string().trim().min(1).max(120).optional(),
  })
  .refine((body) => (body.verdict === 'duplicate') === (body.duplicateOfIncidentId !== undefined), {
    message: 'duplicateOfIncidentId is required for, and only for, a duplicate verdict',
  })
  .refine((body) => body.verdict === 'true_positive' || body.verdict === 'duplicate' || body.note !== undefined, {
    message: 'a false_positive or accepted_risk verdict needs a note explaining why',
  });
export type RecordFindingFeedbackInput = z.infer<typeof recordFindingFeedbackBodySchema>;

export interface FindingFeedbackRecord {
  id: string;
  incidentId: string;
  verdict: FindingFeedbackVerdict;
  note: string | null;
  duplicateOfIncidentId: string | null;
  actorId: string;
  createdAt: string;
}
