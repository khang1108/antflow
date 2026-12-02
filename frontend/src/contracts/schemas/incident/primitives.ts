import { z } from 'zod';

export const ISO_DATETIME_MESSAGE = 'must be a valid ISO-8601 datetime with timezone offset';

export const SHA256_REGEX = /^[a-f0-9]{64}$/;

export const GITHUB_REPO_REGEX = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;

export const relativePathSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine(
    (value) => value.startsWith('/') && !value.startsWith('//') && !/^https?:/i.test(value),
    'must be a relative path starting with "/" (no external host or protocol)',
  );

export const advisoryEcosystemSchema = z.enum(['npm', 'pypi', 'maven', 'packagist']);

export type AdvisoryEcosystem = z.infer<typeof advisoryEcosystemSchema>;

export const vulnClassSchema = z.enum([
  'prototype_pollution',
  'rce',
  'ssrf',
  'path_traversal',
  'injection',
  'auth_bypass',
  'other',
]);

export type VulnClass = z.infer<typeof vulnClassSchema>;

export const advisorySeveritySchema = z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);

export type AdvisorySeverity = z.infer<typeof advisorySeveritySchema>;

export const incidentSourceSchema = z.enum(['cve', 'audit', 'runtime']);

export type IncidentSource = z.infer<typeof incidentSourceSchema>;

export const incidentStatusSchema = z.enum([
  'received',
  'triaging',
  'not_affected',
  'not_reachable',
  'unsupported_runtime',
  'exploiting',
  'not_exploitable',
  'inconclusive',
  'contained_remediating',
  'rolling_out',
  'awaiting_approval',
  'pr_opened',
  'escalated',
  'resolved',
  'failed',
  'cancelled',
]);

export type IncidentStatus = z.infer<typeof incidentStatusSchema>;

export const findingStatusSchema = z.enum([
  'confirmed',
  'engaging',
  'verified',
  'rolling_out',
  'reverted',
  'published',
  'merged',
  'escalated',
  'rejected',
]);

export type FindingStatus = z.infer<typeof findingStatusSchema>;

/** Mirrors the backend: 3 rounds per run, each human re-run grants 3 more, up to 12 per finding. */
export const MAX_ENGAGEMENT_ROUNDS_PER_FINDING = 12;

export const engagementRoundStatusSchema = z.enum([
  'blue_patching',
  'oracle_check',
  'red_reattack',
  'bypassed',
  'held',
  // Closed without a verdict: the engagement timed out or aborted mid-round.
  'abandoned',
]);

export type EngagementRoundStatus = z.infer<typeof engagementRoundStatusSchema>;

export const policyStatusSchema = z.enum(['active', 'expired', 'revoked']);

export type PolicyStatus = z.infer<typeof policyStatusSchema>;

export const publishModeSchema = z.enum(['auto_policy', 'human_approval', 'patch_export']);

export type PublishMode = z.infer<typeof publishModeSchema>;

export const notificationEventKindSchema = z.enum([
  'exploit_confirmed',
  'containment_activated',
  'containment_expiring',
  'containment_expired',
  'hunt_hit_before_disclosure',
  'escalated',
  'pr_opened',
  'awaiting_approval',
  'resolved',
  'failed',
  'rollout_started',
  'rollout_passed',
  'rollout_rolled_back',
]);

export type NotificationEventKind = z.infer<typeof notificationEventKindSchema>;

export const notificationChannelKindSchema = z.enum([
  'in_app',
  'slack',
  'teams',
  'jira',
  'github',
]);

export type NotificationChannelKind = z.infer<typeof notificationChannelKindSchema>;

export const notificationStatusSchema = z.enum(['pending', 'sent', 'failed']);

export type NotificationStatus = z.infer<typeof notificationStatusSchema>;
