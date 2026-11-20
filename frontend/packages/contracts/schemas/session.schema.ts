import { z } from 'zod';

export const sessionStatusSchema = z.enum([
  'queued',
  'running',
  'awaiting_approval',
  'completed',
  'failed',
  'cancelled',
]);

export const createSessionInputSchema = z.object({
  orgId: z.string().min(1),
  workerId: z.string().min(1),
  assignmentId: z.string().min(1).optional(),
  title: z.string().trim().min(1).max(100),
  project: z.string().trim().min(1).max(80),
});

export const sendSessionMessageInputSchema = z.object({
  sessionId: z.string().min(1),
  body: z.string().trim().min(1).max(4000),
});

export type CreateSessionInput = z.infer<typeof createSessionInputSchema>;
export type SendSessionMessageInput = z.infer<typeof sendSessionMessageInputSchema>;
