import { z } from 'zod';
import {
  type CanaryConfig,
  notificationSchema,
  remediationPolicySchema,
  type Notification,
  type RemediationPolicy,
} from '@contracts/index';
import { httpClient } from '@/shared/auth/authClient';

export const securityApprovalSchema = z.object({
  id: z.string(),
  orgId: z.string(),
  incidentId: z.string().nullable(),
  requestedBy: z.string(),
  actionFingerprint: z.string(),
  subject: z.string(),
  resource: z.string(),
  scope: z.string(),
  policyVersion: z.string(),
  status: z.enum(['pending', 'consumed', 'rejected', 'expired']),
  decisionByPrincipalId: z.string().nullable(),
  decisionReason: z.string().nullable(),
  expiresAt: z.string(),
  decidedAt: z.string().nullable(),
  consumedAt: z.string().nullable(),
  createdAt: z.string(),
});

export type SecurityApproval = z.infer<typeof securityApprovalSchema>;

/** JSON stored in `SecurityApproval.resource` by the backend publisher (B10). */
export const securityApprovalResourceSchema = z.object({
  incidentId: z.string(),
  findingId: z.string(),
  diffSha256: z.string(),
  policyId: z.string().nullable(),
  githubRepo: z.string(),
  branchName: z.string(),
  baseBranch: z.string(),
});
export type SecurityApprovalResource = z.infer<typeof securityApprovalResourceSchema>;

export function parseSecurityApprovalResource(raw: string): SecurityApprovalResource | null {
  try {
    const parsed = securityApprovalResourceSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export const securityTargetSummarySchema = z.object({
  id: z.string(),
  targetId: z.string(),
  name: z.string().optional(),
  githubRepo: z.string().nullable().optional(),
  language: z.string().optional(),
});

export type SecurityTargetSummary = z.infer<typeof securityTargetSummarySchema>;

const listPoliciesResponseSchema = z.object({
  policies: z.array(remediationPolicySchema),
});

const policyResponseSchema = z.object({
  policy: remediationPolicySchema,
});

const listApprovalsResponseSchema = z.object({
  approvals: z.array(securityApprovalSchema),
});

const approvalResponseSchema = z.object({
  approval: securityApprovalSchema,
});

const listNotificationsResponseSchema = z.object({
  notifications: z.array(notificationSchema),
});

const notificationResponseSchema = z.object({
  notification: notificationSchema,
});

const listTargetsResponseSchema = z.object({
  targets: z.array(securityTargetSummarySchema),
});

export interface SignRemediationPolicyInput {
  targetId: string;
  githubRepo: string;
  branchPrefix?: 'antflow/fix-';
  requiredChecks?: Array<'phase1_oracle' | 'engagement_held' | 'held_out_variants'>;
  expiresAt: string;
  /** Lets a Trust-Gate-verified stateless fix run a staging canary before its Draft PR. */
  level2Enabled?: boolean;
  protectedPaths?: string[];
  canary?: CanaryConfig;
}

export const policiesApi = {
  async list(params?: { targetId?: string; status?: string }): Promise<RemediationPolicy[]> {
    const search = new URLSearchParams();
    if (params?.targetId) search.set('targetId', params.targetId);
    if (params?.status) search.set('status', params.status);
    const qs = search.toString();
    const raw = await httpClient.get<unknown>(
      `/security/policies/autonomy${qs ? `?${qs}` : ''}`,
    );
    return listPoliciesResponseSchema.parse(raw).policies;
  },

  async sign(input: SignRemediationPolicyInput): Promise<RemediationPolicy> {
    const raw = await httpClient.post<unknown>('/security/policies/autonomy', {
      ...input,
      branchPrefix: 'antflow/fix-',
    });
    return policyResponseSchema.parse(raw).policy;
  },

  async revoke(id: string, reason?: string): Promise<RemediationPolicy> {
    const raw = await httpClient.post<unknown>(
      `/security/policies/autonomy/${encodeURIComponent(id)}/revoke`,
      reason ? { reason } : {},
    );
    return policyResponseSchema.parse(raw).policy;
  },

  async listTargets(): Promise<SecurityTargetSummary[]> {
    const raw = await httpClient.get<unknown>('/security/targets');
    return listTargetsResponseSchema.parse(raw).targets;
  },
};

export const approvalsApi = {
  async list(): Promise<SecurityApproval[]> {
    const raw = await httpClient.get<unknown>('/security/approvals');
    return listApprovalsResponseSchema.parse(raw).approvals;
  },

  async decide(
    id: string,
    decision: 'approved' | 'rejected',
    note?: string,
  ): Promise<SecurityApproval> {
    const raw = await httpClient.post<unknown>(
      `/security/approvals/${encodeURIComponent(id)}/decision`,
      note ? { decision, note } : { decision },
    );
    return approvalResponseSchema.parse(raw).approval;
  },
};

export const notificationsApi = {
  async list(params?: { unreadOnly?: boolean; limit?: number }): Promise<Notification[]> {
    const search = new URLSearchParams();
    if (params?.unreadOnly !== undefined) search.set('unreadOnly', String(params.unreadOnly));
    if (params?.limit !== undefined) search.set('limit', String(params.limit));
    const qs = search.toString();
    const raw = await httpClient.get<unknown>(
      `/security/notifications${qs ? `?${qs}` : ''}`,
    );
    return listNotificationsResponseSchema.parse(raw).notifications;
  },

  async markRead(id: string): Promise<Notification> {
    const raw = await httpClient.post<unknown>(
      `/security/notifications/${encodeURIComponent(id)}/read`,
      {},
    );
    return notificationResponseSchema.parse(raw).notification;
  },
};
