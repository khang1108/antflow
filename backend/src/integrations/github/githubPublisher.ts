import { createHash, randomUUID } from 'node:crypto';
import { and, desc, eq, lte } from 'drizzle-orm';
import { z } from 'zod';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../core/errors';
import type { Clock } from '../../core/security';
import type { DatabaseClient } from '../../db/client';
import { approvalRequests, workSessions } from '../../db/schema';
import type { AuditRepository } from '../../core/auditRepository';
import type { OrganizationRepository } from '../../platform/auth/organization.repository';
import type { RequestContext } from '../../core/context';
import type { IncidentService, IncidentDetailResult } from '../../workflow/incident/incidents.service';
import type { IncidentsRepository, SecurityFindingRecord } from '../../workflow/incident/incidents.repository';
import type { SecurityTargetsRepository } from '../../platform/targets/targets.repository';
import type { PoliciesService } from '../../platform/policies/policies.service';
import { approvalDecisionSchema, approvalSchema } from '../../platform/policies/policies.schemas';
import type { RemediationPolicy, Rollout, TrustReport, VariantMetrics } from '../../contracts/incident';
import { createSecretRedactor } from '../../engine/guardrails/secretRedactor';
import type { GitHubPublisherPort, WorktreeResolver } from './githubPublisherPort';
import type { JudgeSessionRecord } from '../../contracts/judge';
import type { JudgeEvidenceRepository } from '../../workforce/roles/arbiter/judgeEvidence.repository';
import { enforceVerdictBoundary, type RecordedRequestRef } from '../../workforce/roles/arbiter/verdictBoundary';

export function computeActionFingerprint(policyId: string | null | undefined, incidentId: string, findingId: string, diffSha256: string) {
  return createHash('sha256').update(`github_draft_pr:${policyId ?? 'manual'}:${incidentId}:${findingId}:${diffSha256}`).digest('hex');
}
export function publishIdempotencyKey(incidentId: string, findingId: string, diffSha256: string) { return `pr:${incidentId}:${findingId}:${diffSha256}`; }
/** NFR-02 / AC-07: nothing is published without a stored `verified` verification report for exactly this diff. */
export function trustReportProblem(report: TrustReport | null, finding: SecurityFindingRecord, currentDiffSha256: string): string | null {
  if (!report) return 'No verification report for this finding';
  if (report.findingId !== finding.id || report.incidentId !== finding.incidentId) return 'Verification report belongs to another finding';
  if (report.verdict !== 'verified') return 'Verification report verdict is not verified';
  if (report.diffSha256 !== currentDiffSha256 || report.diffSha256 !== finding.diffSha256) return 'Verification report was issued for a different diff';
  if (!report.judgeSessionId) return 'Verification report names no arbiter-judge patch session';
  return null;
}

export interface PublishJudgeEvidence {
  session: JudgeSessionRecord | null;
  /** Requests the harness recorded in that session. */
  requests: readonly RecordedRequestRef[];
}

/**
 * Design §9 / §14.8: publish only on an arbiter-judge `patch` session that ruled `fixed` for THIS
 * finding, the one the verification report and the finding's final verification name, and whose
 * citations still satisfy the citation rule against what the harness recorded (re-checked here, in
 * code, never taken from the stored verdict alone). The fix target must be a member it ran.
 */
export function judgeFixedProblem(finding: SecurityFindingRecord, report: TrustReport | null, judge: PublishJudgeEvidence): string | null {
  const { session } = judge;
  if (!session) return 'No arbiter-judge patch session for this finding';
  if (session.orgId !== finding.orgId || session.findingId !== finding.id) return 'Judge session belongs to another finding';
  if (session.purpose !== 'patch') return 'Judge session did not judge a patch';
  if (session.id !== report?.judgeSessionId || session.id !== finding.finalVerification?.judgeSessionId) {
    return 'Judge session is not the one that verified this diff';
  }
  if (session.verdict !== 'fixed' || session.verdictDowngraded) return `Judge session ruled ${session.verdict ?? 'nothing'}, not fixed`;
  if (enforceVerdictBoundary(session.verdict, session.citedRequestIds, judge.requests).verdict !== 'fixed') {
    return 'Judge verdict does not cite a recorded PoC replay and a recorded control from its own session';
  }
  const fixTarget = finding.fixTargetId;
  const ranOn = finding.finalVerification?.verifiedOn ?? [];
  if (fixTarget && ranOn.length > 0 && !ranOn.some((m) => m.targetId === fixTarget && m.patched)) {
    return 'Fix target is not the patched member of the system the judge ran';
  }
  return null;
}

export function evaluatePublishEligibility(input: {
  policy: RemediationPolicy | null; nowIso: string; finding: SecurityFindingRecord;
  currentDiffSha256: string; protection: { requiresReview: boolean } | null; trustReport: TrustReport | null;
  judge: PublishJudgeEvidence;
}): { kind: 'rejected'; reason: string } | { kind: 'approval_required'; reason: string } | { kind: 'auto_draft_pr'; policyId: string } {
  const { policy, finding, currentDiffSha256, protection, nowIso } = input;
  if (finding.status !== 'verified') return { kind: 'rejected', reason: 'Finding must be verified' };
  if (!finding.diffSha256 || finding.diffSha256 !== currentDiffSha256) return { kind: 'rejected', reason: 'Worktree diff changed after verification' };
  const trustProblem = trustReportProblem(input.trustReport, finding, currentDiffSha256);
  if (trustProblem) return { kind: 'rejected', reason: trustProblem };
  const judgeProblem = judgeFixedProblem(finding, input.trustReport, input.judge);
  if (judgeProblem) return { kind: 'rejected', reason: judgeProblem };
  if (!policy) return { kind: 'approval_required', reason: 'No active remediation policy' };
  if (policy.orgId !== finding.orgId) return { kind: 'approval_required', reason: 'Policy does not belong to the finding organization' };
  if (policy.status !== 'active' || !Number.isFinite(Date.parse(policy.expiresAt)) || Date.parse(policy.expiresAt) <= Date.parse(nowIso)) return { kind: 'approval_required', reason: 'Policy is revoked or expired' };
  if (!protection?.requiresReview) return { kind: 'approval_required', reason: 'Base branch protection does not require review' };
  if (!finding.branchName?.startsWith(policy.branchPrefix)) return { kind: 'approval_required', reason: 'Branch does not match policy prefix' };
  const verification = finding.finalVerification;
  // Policy check names predate design §9 and stay stable (signed policies): `phase1_oracle` is the
  // fix repo's tests; `engagement_held` and `held_out_variants` are the judge's `fixed` verdict on
  // its own variants, which Blue never saw.
  const judgeFixed = verification !== null && verification.judgeVerdict === 'fixed' && verification.judgeSessionId.length > 0;
  const checks: Record<string, boolean> = {
    phase1_oracle: verification?.testCommandPassed === true && verification.existingTestsUnmodified === true,
    engagement_held: judgeFixed,
    held_out_variants: judgeFixed,
  };
  if (!verification || verification.findingId !== finding.id || verification.diffSha256 !== currentDiffSha256 ||
    !['phase1_oracle', 'engagement_held', 'held_out_variants', ...policy.requiredChecks].every(check => checks[check] === true)) {
    return { kind: 'approval_required', reason: 'Required verification checks are missing' };
  }
  return { kind: 'auto_draft_pr', policyId: policy.id };
}

function fmtMetrics(m: VariantMetrics | null): string {
  if (!m) return 'n/a';
  return `${m.requests} req, 5xx ${m.err5xxPct.toFixed(1)}%, p95 ${Math.round(m.p95Ms)}ms, business ok ${m.businessSuccessPct.toFixed(1)}%`;
}

/** Staging canary results for the PR body; only a `passed` rollout of this exact diff counts. */
export function renderCanaryEvidence(canary: Rollout | null, finding: SecurityFindingRecord): string[] {
  if (!canary || canary.status !== 'passed' || canary.diffSha256 !== finding.diffSha256) return [];
  return [
    '## Staging canary (pre-merge verification)',
    `This commit (${canary.commitSha.slice(0, 12)}) ran on a staging replica behind the AntFlow Shield Gateway with synthetic traffic only; no real user was routed to it. Steps ${canary.canary.steps.join(' → ')}%:`,
    ...canary.steps.map(st => `Step ${st.index + 1} (${st.weightPct}%): ${st.verdict.toUpperCase()}; candidate ${fmtMetrics(st.candidate)}; stable ${fmtMetrics(st.stable)}; exploit replay blocked: ${st.exploitReplayBlocked === true ? 'yes' : 'no'}; invariants: ${st.invariantsPassed === true ? 'hold' : 'not verified'}`),
    'Merging this PR is the only way the fix reaches production, through your normal CI/CD.',
  ];
}

/** The Security Gatekeeper's advisory review (it can only ever have lowered autonomy). */
export function renderGatekeeperReview(report: TrustReport | null): string[] {
  const review = report?.advisoryReview;
  if (!review) return [];
  return [
    '## Security Gatekeeper review (advisory)',
    `Verdict: ${review.verdict}${report.autonomyLevel !== null ? `; autonomy level ${report.autonomyLevel}` : ''}`,
    ...review.findings.slice(0, 10).map((f) => `- ${f.severity} · ${f.ruleRef}: ${f.rationale} → ${f.recommendedAction}`),
    ...(review.summaryMarkdown.trim() ? [review.summaryMarkdown.trim().slice(0, 3000)] : []),
  ];
}

/** §14.8: the system, the entry path and every member's commit the judge verified on. */
export function renderSystemEvidence(detail: IncidentDetailResult, finding: SecurityFindingRecord): string[] {
  const original = (detail.incident.detail.winningExploits ?? []).find((w) => w.findingId === finding.findingKey && w.round === 0);
  const entry = finding.entryServiceId ?? detail.incident.targetId;
  const path = (original?.exploit.requests ?? []).slice(0, 6).map((r) => `${r.service ? `${r.service}: ` : ''}${r.method} ${r.path.split('?')[0]}`);
  const members = finding.finalVerification?.verifiedOn ?? [];
  return [
    '## System',
    `System: ${finding.systemId ?? 'single service'}; entry: ${entry}${finding.entryExposure ? ` (${finding.entryExposure})` : ''}; fixed in: ${finding.fixTargetId ?? detail.incident.targetId}`,
    ...(path.length > 0 ? [`Entry path: ${path.join(' → ')}`] : []),
    ...(members.length > 0
      ? [`Verified together: ${members.map((m) => `${m.targetId}@${m.commitSha ? m.commitSha.slice(0, 12) : 'unknown'}${m.patched ? ' (patched)' : ''}`).join(', ')}`]
      : []),
  ];
}

export function renderDraftPrBody(detail: IncidentDetailResult, finding: SecurityFindingRecord, fingerprint: string, canary: Rollout | null = null, trustReport: TrustReport | null = null) {
  const rounds = detail.findings.find(f => f.id === finding.id)?.rounds ?? [];
  const lines = [
    '## Security remediation (Draft)',
    `Incident: /incidents/${detail.incident.id}`,
    `Digest: ${detail.incident.detail.digest?.advisoryId ?? 'Audit finding'}`,
    `Summary: ${detail.incident.detail.digest?.summary ?? finding.title}`,
    `Exposure: ${detail.incident.detail.exposure?.businessFunctions.join(', ') ?? 'See incident evidence'}`,
    `Oracle: ${finding.oracle?.scriptSha256 ?? 'See incident evidence'}`,
    ...renderSystemEvidence(detail, finding),
    '## Red ↔ Blue timeline',
    ...rounds.map(r => `Round ${r.roundNumber}: ${r.status}; judge ruled fixed: ${r.phase1Passed === true ? 'yes' : 'no'}; Red variants offered: ${r.variantsTried}`),
    '## Verification (design §9)',
    `Fix repo tests: ${finding.finalVerification?.testCommandPassed ? 'PASS (pre-existing tests unchanged)' : 'not verified'}`,
    `Arbiter-judge patch session: ${finding.finalVerification ? `${finding.finalVerification.judgeSessionId} ruled ${finding.finalVerification.judgeVerdict} on a fresh system with this commit` : 'none'}`,
    ...renderCanaryEvidence(canary, finding),
    ...renderGatekeeperReview(trustReport),
    `TT-77: ${detail.incident.detail.tt77SeverityRef ?? 'Not mapped'}`,
    `Action fingerprint: ${fingerprint}`,
    'Human review and merge on GitHub are required. AntFlow never merges pull requests.',
  ];
  return createSecretRedactor().redact(lines.join('\n\n')).slice(0, 30000);
}

const publishInputSchema = z.object({ incidentId: z.string().min(1), findingId: z.string().min(1) });
const resolverResultSchema = z.object({ worktreePath: z.string().min(1), currentDiffSha256: z.string().regex(/^[a-f0-9]{64}$/) });
const draftPrResultSchema = z.object({ number: z.number().int().positive(), htmlUrl: z.string().url() });
const approvalResourceSchema = z.object({
  incidentId: z.string(), findingId: z.string(), diffSha256: z.string(), policyId: z.string().nullable(),
  githubRepo: z.string(), branchName: z.string(), baseBranch: z.string(),
});
const PUBLISHABLE_INCIDENT_STATUSES: readonly string[] = ['contained_remediating', 'awaiting_approval', 'pr_opened'];
const APPROVAL_TTL_MS = 86_400_000;

/**
 * Control-plane Draft PR publisher. Every operation runs in three phases:
 *   1. a short transaction that reads and validates state,
 *   2. network work (git push, GitHub API) with NO transaction held — the SQLite connection is
 *      shared, so an open transaction would stall every other writer and roll back their writes,
 *   3. a short transaction that re-checks the state from phase 1 and records the result.
 * Phase 2 is idempotent (push of the same commit, Draft PR adoption by head/base), so a crash or a
 * lost response between phases is safe to retry. Work on one finding is serialized in-process.
 */
export function createGitHubPublisher(deps: {
  dbClient: DatabaseClient; incidents: IncidentService; repo: IncidentsRepository; targets: SecurityTargetsRepository;
  policies: PoliciesService; audits: AuditRepository; organizations: OrganizationRepository; clock: Clock;
  portForOrg: (orgId: string) => GitHubPublisherPort; worktreeResolver: WorktreeResolver;
  /** Latest staging canary for the finding (evidence only; it never gates publication). */
  canaryFor?: (orgId: string, incidentId: string, findingId: string) => Promise<Rollout | null>;
  /** Design §9: the judge `patch` session behind the verification; absent = nothing is publishable. */
  judgeEvidence?: Pick<JudgeEvidenceRepository, 'getSession' | 'listRequests'>;
}) {
  const { dbClient, incidents, repo, targets, policies, audits, organizations, clock, portForOrg, worktreeResolver } = deps;
  const redactor = createSecretRedactor();

  const inflight = new Map<string, Promise<unknown>>();
  function serialize<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const previous = inflight.get(key) ?? Promise.resolve();
    const result = previous.then(fn, fn);
    const tail = result.then(() => undefined, () => undefined);
    inflight.set(key, tail);
    void tail.then(() => { if (inflight.get(key) === tail) inflight.delete(key); });
    return result;
  }

  async function load(ctx: RequestContext, incidentId: string, findingId: string) {
    const detail = await incidents.get(ctx, incidentId);
    const finding = detail.findings.find(f => f.id === findingId);
    if (!finding) throw new NotFoundError('Finding not found');
    // §14.8: the Draft PR goes to the repo Blue patched (the fix target), not necessarily the entry.
    const target = await targets.getByTargetId(ctx.orgId, finding.fixTargetId ?? detail.incident.targetId);
    if (!target?.githubRepo) throw new ValidationError('Registered GitHub target is not connected');
    if (!finding.branchName || !/^antflow\/fix-[A-Za-z0-9/_-]+$/.test(finding.branchName)) throw new ValidationError('Finding has no valid publication branch');
    return { detail, finding, target, githubRepo: target.githubRepo, branchName: finding.branchName };
  }
  type Loaded = Awaited<ReturnType<typeof load>>;

  async function resolveWorktree(ctx: RequestContext, data: Loaded) {
    const resolved = resolverResultSchema.parse(await worktreeResolver.resolve({ orgId: ctx.orgId, targetId: data.target.targetId, incidentId: data.detail.incident.id, findingId: data.finding.id, branchName: data.branchName }));
    if (resolved.currentDiffSha256 !== data.finding.diffSha256) throw new ConflictError('Worktree diff changed after verification');
    return resolved;
  }

  /** Phase 3 guard: the finding must still be exactly what phases 1-2 acted on. */
  function assertUnchanged(fresh: Loaded, snapshot: Loaded) {
    if (fresh.finding.status !== 'verified' || fresh.finding.diffSha256 !== snapshot.finding.diffSha256 ||
      fresh.branchName !== snapshot.branchName || fresh.githubRepo !== snapshot.githubRepo ||
      fresh.target.baseBranch !== snapshot.target.baseBranch) {
      throw new ConflictError('Finding changed during publication');
    }
    if (!PUBLISHABLE_INCIDENT_STATUSES.includes(fresh.detail.incident.status)) throw new ConflictError('Incident is not ready to publish');
  }

  /** Phase 2: push the verified commit and open (or adopt) the Draft PR. No transaction is held. */
  async function judgeEvidenceFor(ctx: RequestContext, report: TrustReport | null): Promise<PublishJudgeEvidence> {
    if (!report?.judgeSessionId || !deps.judgeEvidence) return { session: null, requests: [] };
    const session = await deps.judgeEvidence.getSession(ctx.orgId, report.judgeSessionId);
    const requests = session ? await deps.judgeEvidence.listRequests(ctx.orgId, session.id) : [];
    return { session, requests: requests.map((r) => ({ id: r.id, purpose: r.purpose })) };
  }

  async function assertTrustVerified(ctx: RequestContext, data: Loaded, currentDiffSha256: string) {
    const report = await repo.getLatestTrustReportByFinding(ctx.orgId, data.finding.id);
    const problem =
      trustReportProblem(report, data.finding, currentDiffSha256) ?? judgeFixedProblem(data.finding, report, await judgeEvidenceFor(ctx, report));
    if (problem) throw new ConflictError(problem);
  }

  async function pushAndOpenDraft(ctx: RequestContext, data: Loaded, fingerprint: string, beforeCreate?: () => Promise<void>) {
    const worktree = await resolveWorktree(ctx, data);
    // Approval path too: a human approval never substitutes for a verified Trust Report (NFR-02).
    await assertTrustVerified(ctx, data, worktree.currentDiffSha256);
    const port = portForOrg(ctx.orgId);
    await port.pushBranch(worktree.worktreePath, data.githubRepo, data.branchName);
    await resolveWorktree(ctx, data);
    if (beforeCreate) await beforeCreate();
    const canary = await deps.canaryFor?.(ctx.orgId, data.detail.incident.id, data.finding.id).catch(() => null) ?? null;
    return draftPrResultSchema.parse(await port.createDraftPullRequest({
      repo: data.githubRepo, title: redactor.redact(data.finding.title).slice(0, 200), head: data.branchName,
      base: data.target.baseBranch,
      body: renderDraftPrBody(data.detail, data.finding, fingerprint, canary, await repo.getLatestTrustReportByFinding(ctx.orgId, data.finding.id)),
    }));
  }

  /** Phase 3 write; the caller holds the transaction and has run assertUnchanged. */
  async function recordPublished(ctx: RequestContext, data: Loaded, pr: { number: number; htmlUrl: string }, policyId: string | null, approvalId: string | null, fingerprint: string) {
    const key = publishIdempotencyKey(data.detail.incident.id, data.finding.id, data.finding.diffSha256!);
    const updated = await incidents.transitionFinding(ctx, data.detail.incident.id, data.finding.id, 'published', { prNumber: pr.number, prUrl: pr.htmlUrl, publishedIdempotencyKey: key, publishMode: approvalId ? 'human_approval' : 'auto_policy', policyId: policyId ?? undefined, approvalRequestId: approvalId ?? undefined });
    if (data.detail.incident.status !== 'pr_opened') {
      await incidents.transition(ctx, data.detail.incident.id, 'pr_opened', { reason: 'Draft pull request opened', eventType: 'DRAFT_PR_AUTO_OPENED', evidence: { findingId: data.finding.id, actionFingerprint: fingerprint, prNumber: pr.number } });
    } else {
      await incidents.emitEvent(ctx, data.detail.incident.id, 'DRAFT_PR_AUTO_OPENED', { findingId: data.finding.id, prNumber: pr.number, actionFingerprint: fingerprint });
    }
    await audits.append(ctx, { action: 'publisher.draft_pr.opened', targetType: 'security_finding', targetId: data.finding.id, outcome: 'success', evidence: { actionFingerprint: fingerprint, idempotencyKey: key, prNumber: pr.number, publishMode: updated.publishMode } });
    return updated;
  }

  async function getApproval(orgId: string, approvalId: string) {
    return dbClient.db.select().from(approvalRequests).where(and(eq(approvalRequests.orgId, orgId), eq(approvalRequests.id, approvalId), eq(approvalRequests.scope, 'github_draft_pr'))).get();
  }

  async function markApprovalExpired(ctx: RequestContext, approvalId: string, nowIso: string) {
    await dbClient.db.update(approvalRequests).set({ status: 'expired', decidedAt: nowIso, decisionReason: 'Approval expired before a decision' })
      .where(and(eq(approvalRequests.orgId, ctx.orgId), eq(approvalRequests.id, approvalId), eq(approvalRequests.status, 'pending')));
    await audits.append(ctx, { action: 'publisher.approval.expired', targetType: 'approval_request', targetId: approvalId, outcome: 'success', evidence: { approvalId } });
  }

  /**
   * Inside a transaction: true when the finding's approval is still live (pending, unexpired).
   * An expired or dangling approval is closed and detached so a fresh request can be created.
   */
  async function approvalStillLive(ctx: RequestContext, data: Loaded): Promise<boolean> {
    const approvalId = data.finding.approvalRequestId;
    if (!approvalId) return false;
    const row = await getApproval(ctx.orgId, approvalId);
    const nowIso = clock.now().toISOString();
    if (row?.status === 'pending' && Date.parse(row.expiresAt) > Date.parse(nowIso)) return true;
    if (row && row.status !== 'pending' && row.status !== 'expired') return true;
    if (row?.status === 'pending') await markApprovalExpired(ctx, approvalId, nowIso);
    await repo.updateFinding(ctx, { incidentId: data.detail.incident.id, findingId: data.finding.id, status: data.finding.status, approvalRequestId: null, nowIso });
    return false;
  }

  async function publishFindingLocked(ctx: RequestContext, input: z.infer<typeof publishInputSchema>): Promise<SecurityFindingRecord> {
    // Phase 1: validate and settle stale approvals.
    const pre = await dbClient.withTransaction(async () => {
      let data = await load(ctx, input.incidentId, input.findingId);
      if (data.finding.publishedIdempotencyKey) {
        if (!data.finding.diffSha256 || data.finding.publishedIdempotencyKey !== publishIdempotencyKey(input.incidentId, input.findingId, data.finding.diffSha256)) throw new ConflictError('Published finding diff changed');
        return { kind: 'done', finding: data.finding } as const;
      }
      if (data.finding.approvalRequestId) {
        if (await approvalStillLive(ctx, data)) return { kind: 'done', finding: data.finding } as const;
        data = await load(ctx, input.incidentId, input.findingId);
      }
      if (!PUBLISHABLE_INCIDENT_STATUSES.includes(data.detail.incident.status)) throw new ConflictError('Incident is not ready to publish');
      const policy = await policies.getActivePolicy(ctx, data.target.targetId, data.githubRepo, clock.now().toISOString());
      return { kind: 'proceed', data, policy } as const;
    });
    if (pre.kind === 'done') return pre.finding;
    const { data, policy } = pre;

    // Phase 2: worktree + branch protection + Trust Report, no transaction.
    const worktree = await resolveWorktree(ctx, data);
    let protection: { requiresReview: boolean } | null = null;
    try { protection = await portForOrg(ctx.orgId).getBranchProtection(data.githubRepo, data.target.baseBranch); } catch { /* Unavailable protection fails closed to human approval. */ }
    const trustReport = await repo.getLatestTrustReportByFinding(ctx.orgId, data.finding.id);
    const judge = await judgeEvidenceFor(ctx, trustReport);
    const result = evaluatePublishEligibility({ policy, finding: data.finding, currentDiffSha256: worktree.currentDiffSha256, protection, trustReport, judge, nowIso: clock.now().toISOString() });
    if (result.kind === 'rejected') throw new ConflictError(result.reason);

    if (result.kind === 'auto_draft_pr') {
      const fingerprint = computeActionFingerprint(result.policyId, input.incidentId, input.findingId, data.finding.diffSha256!);
      const pr = await pushAndOpenDraft(ctx, data, fingerprint, async () => {
        const active = await policies.getActivePolicy(ctx, data.target.targetId, data.githubRepo, clock.now().toISOString());
        if (active?.id !== result.policyId) throw new ConflictError('Policy is no longer active');
      });
      // Phase 3: record.
      return dbClient.withTransaction(async () => {
        const fresh = await load(ctx, input.incidentId, input.findingId);
        if (fresh.finding.publishedIdempotencyKey) return fresh.finding;
        assertUnchanged(fresh, data);
        return recordPublished(ctx, fresh, pr, result.policyId, null, fingerprint);
      });
    }

    // Phase 3: open an ApprovalRequest instead.
    return dbClient.withTransaction(async () => {
      const fresh = await load(ctx, input.incidentId, input.findingId);
      if (fresh.finding.publishedIdempotencyKey || fresh.finding.approvalRequestId) return fresh.finding;
      assertUnchanged(fresh, data);
      const session = await dbClient.db.select().from(workSessions).where(and(eq(workSessions.orgId, ctx.orgId), eq(workSessions.id, fresh.detail.incident.sessionId))).get();
      if (!session) throw new NotFoundError('Incident session not found');
      const now = clock.now();
      const id = `apr_${randomUUID()}`;
      await dbClient.db.insert(approvalRequests).values({ id, orgId: ctx.orgId, sessionId: session.id, workerId: session.workerId,
        actionFingerprint: computeActionFingerprint(policy?.id, input.incidentId, input.findingId, fresh.finding.diffSha256!),
        subject: 'Open GitHub Draft PR', resource: JSON.stringify({ ...input, diffSha256: fresh.finding.diffSha256, policyId: policy?.id ?? null, githubRepo: fresh.githubRepo, branchName: fresh.branchName, baseBranch: fresh.target.baseBranch }), scope: 'github_draft_pr', policyVersion: 'B10-v1', status: 'pending',
        decisionReason: result.reason, createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + APPROVAL_TTL_MS).toISOString() });
      const updated = await repo.updateFinding(ctx, { ...input, status: 'verified', approvalRequestId: id, nowIso: now.toISOString() });
      if (fresh.detail.incident.status === 'contained_remediating') await incidents.transition(ctx, input.incidentId, 'awaiting_approval', { reason: result.reason });
      await audits.append(ctx, { action: 'publisher.approval.created', targetType: 'approval_request', targetId: id, outcome: 'success', evidence: { reason: result.reason, findingId: input.findingId } });
      return updated;
    });
  }

  const publisher = {
    async publishFinding(ctx: RequestContext, raw: unknown) {
      const input = publishInputSchema.parse(raw);
      return serialize(`${ctx.orgId}:${input.findingId}`, () => publishFindingLocked(ctx, input));
    },

    async listApprovals(ctx: RequestContext) {
      const nowIso = clock.now().toISOString();
      return dbClient.withTransaction(async () => {
        const stale = await dbClient.db.select({ id: approvalRequests.id }).from(approvalRequests).where(and(eq(approvalRequests.orgId, ctx.orgId), eq(approvalRequests.scope, 'github_draft_pr'), eq(approvalRequests.status, 'pending'), lte(approvalRequests.expiresAt, nowIso)));
        for (const row of stale) await markApprovalExpired(ctx, row.id, nowIso);
        const rows = await dbClient.db.select().from(approvalRequests).where(and(eq(approvalRequests.orgId, ctx.orgId), eq(approvalRequests.scope, 'github_draft_pr'))).orderBy(desc(approvalRequests.createdAt));
        return rows.map(row => approvalSchema.parse(row));
      });
    },

    async decideApproval(ctx: RequestContext, approvalId: string, decision: 'approved' | 'rejected', note?: string): Promise<z.infer<typeof approvalSchema>> {
      const input = approvalDecisionSchema.parse({ decision, note });
      // Phase 1: authorize, check integrity; a rejection completes here (no network).
      const pre = await dbClient.withTransaction(async () => {
        const approval = await getApproval(ctx.orgId, approvalId);
        if (!approval) throw new NotFoundError('Approval not found');
        const resource = approvalResourceSchema.parse(JSON.parse(approval.resource) as unknown);
        const data = await load(ctx, resource.incidentId, resource.findingId);
        const principal = await organizations.getPrincipalById(ctx.orgId, ctx.actorId);
        if (!principal || principal.isActive === false || (ctx.actorId !== data.detail.incident.accountableHumanId && !principal.roles.includes('org_admin'))) throw new ForbiddenError('Only an organization admin (org_admin) or the accountable human may decide this approval');
        if (approval.status !== 'pending' || data.finding.publishedIdempotencyKey) throw new ConflictError('Approval is no longer pending');
        const nowIso = clock.now().toISOString();
        if (Date.parse(approval.expiresAt) <= Date.parse(nowIso)) {
          await markApprovalExpired(ctx, approvalId, nowIso);
          return { kind: 'expired' } as const;
        }
        if (data.finding.approvalRequestId !== approvalId || data.finding.diffSha256 !== resource.diffSha256 || data.githubRepo !== resource.githubRepo || data.branchName !== resource.branchName || data.target.baseBranch !== resource.baseBranch || approval.actionFingerprint !== computeActionFingerprint(resource.policyId, resource.incidentId, resource.findingId, resource.diffSha256)) throw new ConflictError('Approval action changed');
        if (input.decision === 'rejected') {
          await incidents.transitionFinding(ctx, resource.incidentId, resource.findingId, 'rejected', { reason: 'Human rejected publication' });
          await dbClient.db.update(approvalRequests).set({ status: 'rejected', decidedAt: nowIso, decisionByPrincipalId: ctx.actorId, decisionReason: redactor.redact(input.note ?? '') }).where(and(eq(approvalRequests.orgId, ctx.orgId), eq(approvalRequests.id, approvalId), eq(approvalRequests.status, 'pending')));
          await audits.append(ctx, { action: 'publisher.approval.rejected', targetType: 'approval_request', targetId: approvalId, outcome: 'success', evidence: { actionFingerprint: approval.actionFingerprint } });

          const afterReject = await incidents.get(ctx, resource.incidentId);
          const pendingApprovalRows = await dbClient.db
            .select({ id: approvalRequests.id, resource: approvalRequests.resource, expiresAt: approvalRequests.expiresAt })
            .from(approvalRequests)
            .where(and(eq(approvalRequests.orgId, ctx.orgId), eq(approvalRequests.scope, 'github_draft_pr'), eq(approvalRequests.status, 'pending')));
          const hasLiveSiblingApproval = pendingApprovalRows.some((row) => {
            if (Date.parse(row.expiresAt) <= Date.parse(nowIso)) return false;
            try {
              const parsed = approvalResourceSchema.safeParse(JSON.parse(row.resource) as unknown);
              return parsed.success && parsed.data.incidentId === resource.incidentId && parsed.data.findingId !== resource.findingId;
            } catch {
              return false;
            }
          });
          const hasInProgressSibling = afterReject.findings.some(
            (f) =>
              f.status === 'confirmed' ||
              f.status === 'engaging' ||
              f.status === 'verified' ||
              f.status === 'rolling_out' ||
              f.status === 'reverted',
          );

          if (!hasInProgressSibling && !hasLiveSiblingApproval) {
            if (afterReject.incident.status === 'awaiting_approval') {
              if (afterReject.findings.some((f) => f.status === 'published')) {
                await incidents.transition(ctx, resource.incidentId, 'pr_opened', {
                  reason: 'Sibling finding already has an open pull request',
                });
              } else if (afterReject.findings.some((f) => f.status === 'merged')) {
                await incidents.transition(ctx, resource.incidentId, 'pr_opened', {
                  reason: 'Sibling pull request was published',
                });
                await incidents.transition(ctx, resource.incidentId, 'resolved', {
                  reason: 'All published pull requests were merged and remaining approval was rejected',
                });
              } else {
                await incidents.transition(ctx, resource.incidentId, 'escalated', {
                  reason: 'Human rejected Draft PR publication; no verified findings remain',
                  eventType: 'INCIDENT_ESCALATED',
                });
              }
            } else if (afterReject.incident.status === 'pr_opened' && !afterReject.findings.some((f) => f.status === 'published')) {
              if (afterReject.findings.some((f) => f.status === 'merged')) {
                await incidents.transition(ctx, resource.incidentId, 'resolved', {
                  reason: 'All published pull requests have been merged and remaining approval was rejected',
                });
              } else {
                await incidents.transition(ctx, resource.incidentId, 'escalated', {
                  reason: 'Human rejected Draft PR publication; no open pull requests remain',
                  eventType: 'INCIDENT_ESCALATED',
                });
              }
            }
          }

          return { kind: 'final', approval: approvalSchema.parse(await getApproval(ctx.orgId, approvalId)) } as const;
        }
        return { kind: 'proceed', resource, data, fingerprint: approval.actionFingerprint } as const;
      });
      if (pre.kind === 'expired') throw new ConflictError('Approval expired');
      if (pre.kind === 'final') return pre.approval;
      const { resource, data, fingerprint } = pre;

      return serialize(`${ctx.orgId}:${resource.findingId}`, async () => {
        // Phase 2: push + Draft PR, no transaction.
        const pr = await pushAndOpenDraft(ctx, data, fingerprint);
        // Phase 3: consume the approval exactly once.
        return dbClient.withTransaction(async () => {
          const approval = await getApproval(ctx.orgId, approvalId);
          if (!approval) throw new NotFoundError('Approval not found');
          const fresh = await load(ctx, resource.incidentId, resource.findingId);
          if (approval.status !== 'pending') {
            if (approval.status === 'consumed' && fresh.finding.publishedIdempotencyKey) return approvalSchema.parse(approval);
            throw new ConflictError('Approval is no longer pending');
          }
          if (fresh.finding.approvalRequestId !== approvalId) throw new ConflictError('Approval action changed');
          assertUnchanged(fresh, data);
          await recordPublished(ctx, fresh, pr, resource.policyId, approvalId, fingerprint);
          const nowIso = clock.now().toISOString();
          await dbClient.db.update(approvalRequests).set({ status: 'consumed', consumedAt: nowIso, decidedAt: nowIso, decisionByPrincipalId: ctx.actorId, decisionReason: redactor.redact(input.note ?? '') }).where(and(eq(approvalRequests.orgId, ctx.orgId), eq(approvalRequests.id, approvalId), eq(approvalRequests.status, 'pending')));
          await audits.append(ctx, { action: 'publisher.approval.approved', targetType: 'approval_request', targetId: approvalId, outcome: 'success', evidence: { actionFingerprint: fingerprint } });
          return approvalSchema.parse(await getApproval(ctx.orgId, approvalId));
        });
      });
    },
  };
  return publisher;
}
export type GitHubPublisher = ReturnType<typeof createGitHubPublisher>;
