import { z } from 'zod';

export const approvalStateSchema = z.enum([
  'pending',
  'approved',
  'rejected',
  'expired',
  'consumed',
]);

export const approvalDecisionInputSchema = z.object({
  approvalId: z.string().min(1),
  decision: z.enum(['approved', 'rejected']),
});

export type ApprovalDecisionInput = z.infer<typeof approvalDecisionInputSchema>;
