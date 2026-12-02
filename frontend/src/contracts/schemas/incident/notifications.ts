import { z } from 'zod';
import { ISO_DATETIME_MESSAGE, advisorySeveritySchema, notificationEventKindSchema, notificationChannelKindSchema, notificationStatusSchema } from './primitives';

export const notificationSchema = z.object({
  id: z.string().trim().min(1),
  orgId: z.string().trim().min(1),
  incidentId: z.string().trim().min(1),
  eventKind: notificationEventKindSchema,
  channelId: z.string().trim().min(1),
  channelKind: notificationChannelKindSchema,
  severity: advisorySeveritySchema,
  title: z.string().trim().min(1).max(200),
  summary: z.string().trim().min(1).max(1000),
  deepLink: z.string().trim().min(1).max(300),
  status: notificationStatusSchema,
  attempts: z.number().int().nonnegative(),
  lastError: z.string().nullable(),
  readAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }).nullable(),
  createdAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }),
  sentAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }).nullable(),
});

export type Notification = z.infer<typeof notificationSchema>;

// ---------------------------------------------------------------------------
// P2: Trust Gate, change classification, cost and Bad Patch Bench (spec v6.0 §3.6, §3.7, §6.5)
// ---------------------------------------------------------------------------

export const costRecordSchema = z.object({
  incidentId: z.string().trim().min(1),
  role: z.string().trim().min(1),
  modelId: z.string().trim().min(1),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  estimatedUsd: z.number().nonnegative(),
  sandboxRuns: z.number().int().nonnegative(),
  sandboxMs: z.number().int().nonnegative(),
  recordedAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }),
});

export type CostRecord = z.infer<typeof costRecordSchema>;
