import { z } from 'zod';

export const workerLifecycleSchema = z.enum([
  'draft',
  'qualifying',
  'active',
  'suspended',
  'retired',
]);

export const createWorkerInputSchema = z.object({
  orgId: z.string().min(1),
  name: z.string().trim().min(1).max(40),
  role: z.string().trim().min(1).max(80),
  department: z.string().trim().min(1).max(50),
  accountableHumanName: z.string().trim().min(1).max(80),
  purpose: z.string().trim().min(1).max(500),
});

export type CreateWorkerInput = z.infer<typeof createWorkerInputSchema>;
