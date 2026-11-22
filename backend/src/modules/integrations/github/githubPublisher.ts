import { createHash, randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../../core/errors';
import type { Clock } from '../../../core/security';
import type { DatabaseClient } from '../../../db/client';
import { approvalRequests, workSessions } from '../../../db/schema';
import type { AuditRepository } from '../../../repositories/auditRepository';
import type { OrganizationRepository } from '../../../repositories/organizationRepository';
import type { RequestContext } from '../../../repositories/types';
import type { IncidentService, IncidentDetailResult } from '../../incidents/incidents.service';
import type { IncidentsRepository, SecurityFindingRecord } from '../../incidents/incidents.repository';
import type { SecurityTargetsRepository } from '../../incidents/securityTargets.repository';
import type { PoliciesService } from '../../policies/policies.service';
import { approvalDecisionSchema, approvalSchema } from '../../policies/policies.schemas';
import type { RemediationPolicy } from '../../security-engine/contracts/incident';
import { createSecretRedactor } from '../../security-engine/guardrails/secretRedactor';
import type { GitHubPublisherPort, WorktreeResolver } from './githubPublisherPort';

export function computeActionFingerprint(policyId: string | null | undefined, incidentId: string, findingId: string, diffSha256: string) {
  return createHash('sha256').update(`github_draft_pr:${policyId ?? 'manual'}:${incidentId}:${findingId}:${diffSha256}`).digest('hex');
}
export function publishIdempotencyKey(incidentId: string, findingId: string, diffSha256: string) { return `pr:${incidentId}:${findingId}:${diffSha256}`; }
export function evaluatePublishEligibility(input: {
  policy: RemediationPolicy | null; nowIso: string; finding: SecurityFindingRecord;
  currentDiffSha256: string; protection: { requiresReview: boolean } | null;
}): { kind: 'rejected'; reason: string } | { kind: 'approval_required'; reason: string } | { kind: 'auto_draft_pr'; policyId: string } {
  const { policy, finding, currentDiffSha256, protection, nowIso } = input;
  if (finding.status !== 'verified') return { kind: 'rejected', reason: 'Finding must be verified' };
  if (!finding.diffSha256 || finding.diffSha256 !== currentDiffSha256) return { kind: 'rejected', reason: 'Worktree diff changed after verification' };
  if (!policy) return { kind: 'approval_required', reason: 'No active remediation policy' };
  if (policy.orgId !== finding.orgId) return { kind: 'approval_required', reason: 'Policy does not belong to the finding organization' };
  if (policy.status !== 'active' || !Number.isFinite(Date.parse(policy.expiresAt)) || Date.parse(policy.expiresAt) <= Date.parse(nowIso)) return { kind: 'approval_required', reason: 'Policy is revoked or expired' };
  if (!protection?.requiresReview) return { kind: 'approval_required', reason: 'Base branch protection does not require review' };
  if (!finding.branchName?.startsWith(policy.branchPrefix)) return { kind: 'approval_required', reason: 'Branch does not match policy prefix' };
  const verification = finding.finalVerification;
  const checks: Record<string, boolean> = {
    phase1_oracle: verification?.testCommandPassed === true && verification.existingTestsUnmodified === true,
    engagement_held: verification !== null && verification.hiddenVariantsWon === 0,
    held_out_variants: verification !== null && verification.hiddenVariantsTried > 0 && verification.hiddenVariantsWon === 0,
  };
  if (!verification || verification.findingId !== finding.id || verification.diffSha256 !== currentDiffSha256 ||
    !['phase1_oracle', 'engagement_held', 'held_out_variants', ...policy.requiredChecks].every(check => checks[check] === true)) {
    return { kind: 'approval_required', reason: 'Required verification checks are missing' };
  }
  return { kind: 'auto_draft_pr', policyId: policy.id };
}

export function renderDraftPrBody(detail: IncidentDetailResult, finding: SecurityFindingRecord, fingerprint: string) {
  const rounds = detail.findings.find(f => f.id === finding.id)?.rounds ?? [];
  const lines = [
    '## Security remediation (Draft)',
    `Incident: /incidents/${detail.incident.id}`,
    `Digest: ${detail.incident.detail.digest?.advisoryId ?? 'Audit finding'}`,
    `Summary: ${detail.incident.detail.digest?.summary ?? finding.title}`,
    `Exposure: ${detail.incident.detail.exposure?.businessFunctions.join(', ') ?? 'See incident evidence'}`,
    `Oracle: ${finding.oracle?.scriptSha256 ?? 'See incident evidence'}`,
    '## Red ↔ Blue timeline',
    ...rounds.map(r => `Round ${r.roundNumber}: ${r.status}; Phase 1: ${r.phase1Passed === true ? 'PASS' : 'not passed'}; variants tried: ${r.variantsTried}; bypasses: ${r.winningVariantIds.length}`),
    '## Held-out verification',
    `Tried: ${finding.finalVerification?.hiddenVariantsTried ?? 0}; passed: ${(finding.finalVerification?.hiddenVariantsTried ?? 0) - (finding.finalVerification?.hiddenVariantsWon ?? 0)}; failed: ${finding.finalVerification?.hiddenVariantsWon ?? 0}`,
    `Regression tests: ${finding.finalVerification?.testCommandPassed ? 'PASS' : 'not verified'}`,
    `TT-77: ${detail.incident.detail.tt77SeverityRef ?? 'Not mapped'}`,
    `Action fingerprint: ${fingerprint}`,
    'Human review and merge on GitHub are required. AntFlow never merges pull requests.',
  ];
  return createSecretRedactor().redact(lines.join('\n\n')).slice(0, 30000);
}

const publishInputSchema = z.object({ incidentId: z.string().min(1), findingId: z.string().min(1) });
const resolverResultSchema = z.object({ worktreePath: z.string().min(1), currentDiffSha256: z.string().regex(/^[a-f0-9]{64}$/) });
export function createGitHubPublisher(deps: {
  dbClient: DatabaseClient; incidents: IncidentService; repo: IncidentsRepository; targets: SecurityTargetsRepository;
  policies: PoliciesService; audits: AuditRepository; organizations: OrganizationRepository; clock: Clock;
  portForOrg: (orgId: string) => GitHubPublisherPort; worktreeResolver: WorktreeResolver;
}) {
  const { dbClient, incidents, repo, targets, policies, audits, organizations, clock, portForOrg, worktreeResolver } = deps;
  async function load(ctx: RequestContext, incidentId: string, findingId: string) {
    const detail = await incidents.get(ctx, incidentId);
    const finding = detail.findings.find(f => f.id === findingId);
    if (!finding) throw new NotFoundError('Finding not found');
    const target = await targets.getByTargetId(ctx.orgId, detail.incident.targetId);
    if (!target?.githubRepo) throw new ValidationError('Registered GitHub target is not connected');
    if (!finding.branchName || !/^antflow\/fix-[A-Za-z0-9/_-]+$/.test(finding.branchName)) throw new ValidationError('Finding has no valid publication branch');
    return { detail, finding, target, githubRepo: target.githubRepo };
  }
  async function resolve(ctx: RequestContext, data: Awaited<ReturnType<typeof load>>) {
    const resolved = resolverResultSchema.parse(await worktreeResolver.resolve({ orgId: ctx.orgId, targetId: data.target.targetId, incidentId: data.detail.incident.id, findingId: data.finding.id, branchName: data.finding.branchName! }));
    if (resolved.currentDiffSha256 !== data.finding.diffSha256) throw new ConflictError('Worktree diff changed after verification');
    return resolved;
  }
  async function openPr(ctx: RequestContext, data: Awaited<ReturnType<typeof load>>, policyId: string | null, approvalId?: string) {
    const { detail, finding, target, githubRepo } = data;
    if (!['contained_remediating', 'awaiting_approval', 'pr_opened'].includes(detail.incident.status)) throw new ConflictError('Incident is not ready to publish');
    if (finding.status !== 'verified') throw new ConflictError('Finding must be verified');
    const worktree = await resolve(ctx, data);
    const fingerprint = computeActionFingerprint(policyId, detail.incident.id, finding.id, worktree.currentDiffSha256);
    const key = publishIdempotencyKey(detail.incident.id, finding.id, worktree.currentDiffSha256);
    const port = portForOrg(ctx.orgId);
    await port.pushBranch(worktree.worktreePath, githubRepo, finding.branchName!);
    await resolve(ctx, data);
    if (!approvalId) {
      const active = await policies.getActivePolicy(ctx, target.targetId, githubRepo, clock.now().toISOString());
      if (active?.id !== policyId) throw new ConflictError('Policy is no longer active');
    }
    const pr = z.object({ number: z.number().int().positive(), htmlUrl: z.string().url() }).parse(await port.createDraftPullRequest({ repo: githubRepo, title: createSecretRedactor().redact(finding.title).slice(0, 200), head: finding.branchName!, base: target.baseBranch, body: renderDraftPrBody(detail, finding, fingerprint) }));
    const updated = await incidents.transitionFinding(ctx, detail.incident.id, finding.id, 'published', { prNumber: pr.number, prUrl: pr.htmlUrl, publishedIdempotencyKey: key, publishMode: approvalId ? 'human_approval' : 'auto_policy', policyId: policyId ?? undefined, approvalRequestId: approvalId });
    if (detail.incident.status !== 'pr_opened') {
      await incidents.transition(ctx, detail.incident.id, 'pr_opened', { reason: 'Draft pull request opened', eventType: 'DRAFT_PR_AUTO_OPENED', evidence: { findingId: finding.id, actionFingerprint: fingerprint, prNumber: pr.number } });
    } else {
      await incidents.emitEvent(ctx, detail.incident.id, 'DRAFT_PR_AUTO_OPENED', { findingId: finding.id, prNumber: pr.number, actionFingerprint: fingerprint });
    }
    await audits.append(ctx, { action: 'publisher.draft_pr.opened', targetType: 'security_finding', targetId: finding.id, outcome: 'success', evidence: { actionFingerprint: fingerprint, idempotencyKey: key, prNumber: pr.number, publishMode: updated.publishMode } });
    return updated;
  }
  const publisher = {
    async publishFinding(ctx: RequestContext, raw: unknown) {
      const input = publishInputSchema.parse(raw);
      return dbClient.withTransaction(async () => {
        const data = await load(ctx, input.incidentId, input.findingId);
        if (data.finding.publishedIdempotencyKey) {
          if (!data.finding.diffSha256 || data.finding.publishedIdempotencyKey !== publishIdempotencyKey(input.incidentId, input.findingId, data.finding.diffSha256)) throw new ConflictError('Published finding diff changed');
          return data.finding;
        }
        await resolve(ctx, data);
        if (data.finding.approvalRequestId) return data.finding;
        if (!['contained_remediating', 'awaiting_approval', 'pr_opened'].includes(data.detail.incident.status)) throw new ConflictError('Incident is not ready to publish');
        const policy = await policies.getActivePolicy(ctx, data.target.targetId, data.githubRepo, clock.now().toISOString());
        let protection: { requiresReview: boolean } | null = null;
        try { protection = await portForOrg(ctx.orgId).getBranchProtection(data.githubRepo, data.target.baseBranch); } catch { /* Unavailable protection fails closed to human approval. */ }
        const result = evaluatePublishEligibility({ policy, finding: data.finding, currentDiffSha256: data.finding.diffSha256!, protection, nowIso: clock.now().toISOString() });
        if (result.kind === 'rejected') throw new ConflictError(result.reason);
        if (result.kind === 'auto_draft_pr') return openPr(ctx, data, result.policyId);
        const session = await dbClient.db.select().from(workSessions).where(and(eq(workSessions.orgId, ctx.orgId), eq(workSessions.id, data.detail.incident.sessionId))).get();
        if (!session) throw new NotFoundError('Incident session not found');
        const nowIso = clock.now().toISOString();
        const id = `apr_${randomUUID()}`;
        await dbClient.db.insert(approvalRequests).values({ id, orgId: ctx.orgId, sessionId: session.id, workerId: session.workerId,
          actionFingerprint: computeActionFingerprint(policy?.id, input.incidentId, input.findingId, data.finding.diffSha256!),
          subject: 'Open GitHub Draft PR', resource: JSON.stringify({ ...input, diffSha256: data.finding.diffSha256, policyId: policy?.id ?? null, githubRepo: data.githubRepo, branchName: data.finding.branchName, baseBranch: data.target.baseBranch }), scope: 'github_draft_pr', policyVersion: 'B10-v1', status: 'pending',
          decisionReason: result.reason, createdAt: nowIso, expiresAt: new Date(clock.now().getTime() + 86400000).toISOString() });
        const updated = await repo.updateFinding(ctx, { ...input, status: 'verified', approvalRequestId: id, nowIso });
        if (data.detail.incident.status === 'contained_remediating') await incidents.transition(ctx, input.incidentId, 'awaiting_approval', { reason: result.reason });
        await audits.append(ctx, { action: 'publisher.approval.created', targetType: 'approval_request', targetId: id, outcome: 'success', evidence: { reason: result.reason, findingId: input.findingId } });
        return updated;
      });
    },
    async listApprovals(ctx: RequestContext) {
      const rows = await dbClient.db.select().from(approvalRequests).where(and(eq(approvalRequests.orgId, ctx.orgId), eq(approvalRequests.scope, 'github_draft_pr')));
      return rows.map(row => approvalSchema.parse(row));
    },
    async decideApproval(ctx: RequestContext, approvalId: string, decision: 'approved' | 'rejected', note?: string) {
      const input = approvalDecisionSchema.parse({ decision, note });
      return dbClient.withTransaction(async () => {
        const approval = await dbClient.db.select().from(approvalRequests).where(and(eq(approvalRequests.orgId, ctx.orgId), eq(approvalRequests.id, approvalId), eq(approvalRequests.scope, 'github_draft_pr'))).get();
        if (!approval) throw new NotFoundError('Approval not found');
        const resource = z.object({ incidentId: z.string(), findingId: z.string(), diffSha256: z.string(), policyId: z.string().nullable(), githubRepo: z.string(), branchName: z.string(), baseBranch: z.string() }).parse(JSON.parse(approval.resource) as unknown);
        const data = await load(ctx, resource.incidentId, resource.findingId);
        const principal = await organizations.getPrincipalById(ctx.orgId, ctx.actorId);
        if (!principal || principal.isActive === false || (ctx.actorId !== data.detail.incident.accountableHumanId && !principal.roles.some(r => r === 'admin' || r === 'owner'))) throw new ForbiddenError('Only an admin, owner or accountable human may decide this approval');
        if (approval.status !== 'pending' || data.finding.publishedIdempotencyKey) throw new ConflictError('Approval is no longer pending');
        if (Date.parse(approval.expiresAt) <= clock.now().getTime()) throw new ConflictError('Approval expired');
        if (data.finding.approvalRequestId !== approvalId || data.finding.diffSha256 !== resource.diffSha256 || data.githubRepo !== resource.githubRepo || data.finding.branchName !== resource.branchName || data.target.baseBranch !== resource.baseBranch || approval.actionFingerprint !== computeActionFingerprint(resource.policyId, resource.incidentId, resource.findingId, resource.diffSha256)) throw new ConflictError('Approval action changed');
        await resolve(ctx, data);
        if (input.decision === 'approved') await openPr(ctx, data, resource.policyId, approvalId);
        else await incidents.transitionFinding(ctx, resource.incidentId, resource.findingId, 'rejected', { reason: 'Human rejected publication' });
        const nowIso = clock.now().toISOString();
        await dbClient.db.update(approvalRequests).set({ status: input.decision === 'approved' ? 'consumed' : 'rejected', consumedAt: input.decision === 'approved' ? nowIso : null, decidedAt: nowIso, decisionByPrincipalId: ctx.actorId, decisionReason: createSecretRedactor().redact(input.note ?? '') }).where(and(eq(approvalRequests.orgId, ctx.orgId), eq(approvalRequests.id, approvalId), eq(approvalRequests.status, 'pending')));
        await audits.append(ctx, { action: `publisher.approval.${input.decision}`, targetType: 'approval_request', targetId: approvalId, outcome: 'success', evidence: { actionFingerprint: approval.actionFingerprint } });
        const updated = await dbClient.db.select().from(approvalRequests).where(and(eq(approvalRequests.orgId, ctx.orgId), eq(approvalRequests.id, approvalId))).get();
        return approvalSchema.parse(updated);
      });
    },
  };
  return publisher;
}
export type GitHubPublisher = ReturnType<typeof createGitHubPublisher>;
