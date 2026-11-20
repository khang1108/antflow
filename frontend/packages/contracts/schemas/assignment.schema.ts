import { z } from 'zod';

export const assignmentPrioritySchema = z.enum(['low', 'normal', 'high', 'critical']);
export const assignmentStateSchema = z.enum([
  'backlog',
  'running',
  'blocked',
  'done',
  'cancelled',
]);

export const createAssignmentInputSchema = z.object({
  orgId: z.string().min(1),
  workerId: z.string().min(1),
  title: z.string().trim().min(1).max(120),
  businessGoal: z.string().trim().min(1).max(500),
  project: z.string().trim().min(1).max(80),
  priority: assignmentPrioritySchema,
});

export type CreateAssignmentInput = z.infer<typeof createAssignmentInputSchema>;
