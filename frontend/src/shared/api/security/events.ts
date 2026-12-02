import { z } from 'zod';

// ---------------------------------------------------------------------------
// SSE Event Contract
// ---------------------------------------------------------------------------

export const securitySseEventTypeSchema = z.enum([
  'AUDIT_QUEUED',
  'AUDIT_STARTED',
  'DAG_COMPILED',
  'REPO_INGESTED',
  'CODE_GRAPH_BUILT',
  'NODE_STARTED',
  'NODE_COMPLETED',
  'NODE_SKIPPED',
  'WORKER_STATUS_CHANGED',
  'TOOL_CALL_EXECUTED',
  'THREAT_MODEL_READY',
  'FINDING_FEEDBACK_RECORDED',
  'HYPOTHESIS_VERIFIED',
  'PATCH_GENERATED',
  'DUAL_ORACLE_RESULT',
  'ADVISORY_REVIEW_READY',
  'APPROVAL_REQUIRED',
  'DRAFT_PR_CREATED',
  'AUDIT_COMPLETED',
  'AUDIT_FAILED',
  'ADVISORY_RECEIVED',
  'INCIDENT_OPENED',
  'EXPOSURE_ASSESSED',
  'REACHABILITY_ASSESSED',
  'EXPLOIT_CONFIRMED',
  'IMPACT_ORACLE_FROZEN',
  'CONTAINMENT_ACTIVATED',
  'CONTAINMENT_LIFTED',
  'CONTAINMENT_EXPIRED',
  'DETECTION_RULE_CREATED',
  'HUNT_COMPLETED',
  'REMEDIATION_PLAN_READY',
  'ENGAGEMENT_ROUND_STARTED',
  'ROUND_BYPASSED',
  'ROUND_HELD',
  'FINAL_VERIFICATION_RESULT',
  'DRAFT_PR_AUTO_OPENED',
  'PR_MERGED',
  'INCIDENT_ESCALATED',
  'INCIDENT_RESOLVED',
  'NOTIFICATION_SENT',
  'NOTIFICATION_SENT_FAILED',
  'RUNTIME_DETECTION',
  'DEPENDENCY_UPGRADE_ATTEMPTED',
  'TRUST_GATE_RESULT',
  'CHANGE_CLASSIFIED',
  'COST_RECORDED',
  'AGENT_THINKING_STARTED',
  'AGENT_THINKING_FINISHED',
  'AGENT_ATTEMPT_TRACE',
  'ROLLOUT_STARTED',
  'ROLLOUT_STEP_PASSED',
  'ROLLOUT_ROLLED_BACK',
  'ROLLOUT_PASSED',
]);

export type SecuritySseEventType = z.infer<typeof securitySseEventTypeSchema>;

export const securitySseEventSchema = z.object({
  id: z.string(),
  incidentId: z.string(),
  correlationId: z.string().optional(),
  sequenceNumber: z.number().int().nonnegative(),
  eventType: securitySseEventTypeSchema,
  origin: z.string().optional(),
  payload: z.record(z.string(), z.unknown()).default({}),
  occurredAt: z.string(),
});

export type SecuritySseEventDto = z.infer<typeof securitySseEventSchema>;
