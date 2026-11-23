import { z } from 'zod';

export const workerLifecycleSchema = z.enum([
  'draft',
  'qualifying',
  'active',
  'suspended',
  'retired',
]);
