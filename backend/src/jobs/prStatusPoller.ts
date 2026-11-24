import type { DatabaseClient } from '../db/client';
import { organizations } from '../db/schema';
import type { IncidentService } from '../modules/incidents/incidents.service';
import type { SecurityTargetsRepository } from '../modules/incidents/securityTargets.repository';
import type { GitHubPublisherPort } from '../modules/integrations/github/githubPublisherPort';
import type { AuditRepository } from '../repositories/auditRepository';

const RESOLVABLE_FINDING_STATUSES: ReadonlySet<string> = new Set(['merged', 'rejected', 'escalated']);

export function createPrStatusPoller(deps: {
  dbClient: DatabaseClient; incidents: IncidentService; targets: SecurityTargetsRepository;
  audits: AuditRepository; portForOrg: (orgId: string) => GitHubPublisherPort; intervalMs?: number;
  /** Runs after the incident is resolved (outside the transaction), e.g. lifting containment. */
  onResolved?: (ctx: { orgId: string; actorId: string; correlationId: string }, incidentId: string) => Promise<void>;
  /**
   * Level 2: the provisional fix's PR was merged. Confirms the rollout (candidate becomes stable);
   * returns false when the rollout is no longer promoted (e.g. it just expired and reverted).
   */
  confirmProvisional?: (ctx: { orgId: string; actorId: string; correlationId: string }, incidentId: string, findingId: string) => Promise<boolean>;
}) {
  let timer: ReturnType<typeof setInterval> | undefined;
  let running: Promise<void> | undefined;
  async function scan() {
    const orgs = await deps.dbClient.db.select({ id: organizations.id }).from(organizations);
    for (const org of orgs) {
      const ctx = { orgId: org.id, actorId: 'system:pr-status-poller', correlationId: `pr-poll:${org.id}` };
      for (const incident of await deps.incidents.list(ctx, { status: 'pr_opened' })) {
        try {
          const target = await deps.targets.getByTargetId(org.id, incident.targetId);
          if (!target?.githubRepo) continue;
          const detail = await deps.incidents.get(ctx, incident.id);
          const mergedIds: string[] = [];
          for (const finding of detail.findings) {
            if (finding.status === 'published' && finding.prNumber !== null && await deps.portForOrg(org.id).getPullRequestState(target.githubRepo, finding.prNumber) === 'merged') mergedIds.push(finding.id);
          }
          const resolved = await deps.dbClient.withTransaction(async () => {
            const current = await deps.incidents.get(ctx, incident.id);
            if (current.incident.status !== 'pr_opened') return false;
            for (const id of mergedIds) {
              const finding = current.findings.find(f => f.id === id);
              if (finding?.status !== 'published') continue;
              await deps.incidents.transitionFinding(ctx, incident.id, id, 'merged');
              await deps.incidents.emitEvent(ctx, incident.id, 'PR_MERGED', { findingId: id, prNumber: finding.prNumber });
              await deps.audits.append(ctx, { action: 'publisher.pr.merged', targetType: 'security_finding', targetId: id, outcome: 'success', evidence: { incidentId: incident.id, prNumber: finding.prNumber } });
            }
            const updated = await deps.incidents.get(ctx, incident.id);
            // Resolve once every PR is merged and no finding is still on its way to a PR. An
            // escalated finding is a human's to handle and must not keep the incident open.
            if (updated.findings.some(f => f.status === 'merged') && updated.findings.every(f => RESOLVABLE_FINDING_STATUSES.has(f.status))) {
              await deps.incidents.transition(ctx, incident.id, 'resolved', { reason: 'All published pull requests have been merged by humans on GitHub' });
              return true;
            }
            return false;
          });
          if (resolved) await deps.onResolved?.(ctx, incident.id);
        } catch { /* A failed lookup leaves the incident unchanged; retry on the next poll. */ }
      }
      await scanProvisional(ctx);
    }
  }
  /**
   * Level-2 PRs: `provisional` findings (fix live, incident provisional_fix) and `reverted` ones
   * whose confirm window lapsed (incident awaiting_approval) but whose PR a human merged later.
   */
  async function scanProvisional(ctx: { orgId: string; actorId: string; correlationId: string }) {
    for (const incident of [
      ...await deps.incidents.list(ctx, { status: 'provisional_fix' }),
      ...await deps.incidents.list(ctx, { status: 'awaiting_approval' }),
    ]) {
      try {
        const target = await deps.targets.getByTargetId(ctx.orgId, incident.targetId);
        if (!target?.githubRepo) continue;
        const detail = await deps.incidents.get(ctx, incident.id);
        for (const finding of detail.findings) {
          if ((finding.status !== 'provisional' && finding.status !== 'reverted') || finding.prNumber === null) continue;
          if (await deps.portForOrg(ctx.orgId).getPullRequestState(target.githubRepo, finding.prNumber) !== 'merged') continue;
          if (finding.status === 'provisional') {
            // Confirm first (CAS on the rollout): losing the race to expiry leaves it for the next poll.
            if (!deps.confirmProvisional || !await deps.confirmProvisional(ctx, incident.id, finding.id)) continue;
          }
          const resolved = await deps.dbClient.withTransaction(async () => {
            const current = await deps.incidents.get(ctx, incident.id);
            const fresh = current.findings.find(f => f.id === finding.id);
            if (fresh?.status !== 'provisional' && fresh?.status !== 'reverted') return false;
            await deps.incidents.transitionFinding(ctx, incident.id, finding.id, 'merged');
            await deps.incidents.emitEvent(ctx, incident.id, 'PR_MERGED', { findingId: finding.id, prNumber: finding.prNumber, provisional: fresh.status === 'provisional' });
            await deps.audits.append(ctx, { action: 'publisher.pr.merged', targetType: 'security_finding', targetId: finding.id, outcome: 'success', evidence: { incidentId: incident.id, prNumber: finding.prNumber, provisional: fresh.status === 'provisional' } });
            const updated = await deps.incidents.get(ctx, incident.id);
            if (!updated.findings.every(f => RESOLVABLE_FINDING_STATUSES.has(f.status))) return false;
            const reason = 'The provisional fix\'s pull request was merged by a human on GitHub';
            if (updated.incident.status === 'awaiting_approval') await deps.incidents.transition(ctx, incident.id, 'pr_opened', { reason });
            await deps.incidents.transition(ctx, incident.id, 'resolved', { reason });
            return true;
          });
          if (resolved) await deps.onResolved?.(ctx, incident.id);
        }
      } catch { /* Retry on the next poll. */ }
    }
  }
  async function pollOnce() {
    if (running) return running;
    running = scan();
    try { await running; } finally { running = undefined; }
  }
  return {
    pollOnce,
    start() {
      if (timer) return;
      timer = setInterval(() => { void pollOnce().catch(() => { /* Retry on next interval. */ }); }, deps.intervalMs ?? 60000);
      timer.unref();
    },
    async stop() { if (timer) clearInterval(timer); timer = undefined; await running; },
  };
}
