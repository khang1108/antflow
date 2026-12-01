import { randomBytes } from 'node:crypto';
import { NotFoundError, ValidationError } from '../../core/errors';
import type { RequestContext } from '../../core/context';
import type { Campaign } from '../../contracts/campaign';
import type { SystemDescriptor, SystemLink } from '../../contracts/system';
import { resolveContainedPath } from '../../engine/guardrails/pathContainment';
import type { SecurityTargetsRepository } from '../../platform/targets/targets.repository';
import { systemIdFor } from '../../platform/systems/systemDerivation';
import type { CampaignSystemScope, SystemMemberScope } from '../campaign/targetCampaign';
import type { AuditWorkspace, PrepareAuditWorkspaceInput } from '../signals/audit/audits.service';

/**
 * Design §9 step 2 / §14.11 invariant 4: the judge rules on a fresh, COMPLETE system. For a patch
 * session that is the campaign's frozen membership, every member at the commit the campaign ran
 * (base branch when none was recorded) in its own throwaway worktree, except the fix target, which
 * runs the candidate worktree. Worktrees are removed when `run` settles.
 */
export async function withPatchedSystemScope<T>(
  input: {
    ctx: RequestContext;
    campaign: Pick<Campaign, 'id' | 'systemId' | 'members' | 'targetId'>;
    patched: { targetId: string; appRoot: string };
    targets: Pick<SecurityTargetsRepository, 'getByTargetId'>;
    targetsRoot: string;
    worktreesRoot: string;
    prepare: (input: PrepareAuditWorkspaceInput) => AuditWorkspace;
    /**
     * Fleet links of the system. The judge instance derives its aliases from them exactly like the
     * campaign's exploration instance, so a cross-service PoC reaches the same peer (§14.4).
     */
    links: readonly SystemLink[];
  },
  run: (scope: { systemId: string; system: CampaignSystemScope; entry: SystemMemberScope }) => Promise<T>,
): Promise<T> {
  const snapshot =
    input.campaign.members.length > 0
      ? input.campaign.members
      : [{ targetId: input.campaign.targetId, displayName: input.campaign.targetId, exposure: 'public' as const, commitSha: null }];
  if (!snapshot.some((m) => m.targetId === input.patched.targetId)) {
    throw new ValidationError(`Fix target '${input.patched.targetId}' is not a member of campaign ${input.campaign.id}'s system`);
  }
  const workspaces: AuditWorkspace[] = [];
  try {
    const members: SystemMemberScope[] = [];
    const nonce = randomBytes(3).toString('hex');
    for (const [index, member] of snapshot.entries()) {
      const target = await input.targets.getByTargetId(input.ctx.orgId, member.targetId);
      if (!target) throw new NotFoundError(`System member '${member.targetId}' is no longer registered`);
      const targetRoot = resolveContainedPath(input.targetsRoot, member.targetId, { mustExist: true, allowRoot: false });
      if (member.targetId === input.patched.targetId) {
        members.push({ target, targetRoot, appRoot: input.patched.appRoot, commitSha: null, exposure: member.exposure });
        continue;
      }
      const workspace = input.prepare({
        auditRunId: `pj${index}${nonce}`,
        targetRoot,
        worktreesRoot: input.worktreesRoot,
        baseRef: member.commitSha ?? target.manifest.baseBranch,
      });
      workspaces.push(workspace);
      members.push({ target, targetRoot, appRoot: workspace.appRoot, commitSha: workspace.headCommit, exposure: member.exposure });
    }
    const systemId = input.campaign.systemId ?? systemIdFor(snapshot.map((m) => m.targetId));
    const descriptor: SystemDescriptor = {
      systemId,
      members: snapshot.map((m) => ({ targetId: m.targetId, displayName: m.displayName, exposure: m.exposure })),
      // Only links between frozen members; a link to a service outside the snapshot cannot be served.
      links: input.links.filter(
        (l) => snapshot.some((m) => m.targetId === l.producerTargetId) && snapshot.some((m) => m.targetId === l.consumerTargetId),
      ),
      origin: 'derived',
      error: null,
    };
    return await run({ systemId, system: { descriptor, members }, entry: members[0]! });
  } finally {
    for (const workspace of workspaces) {
      try {
        workspace.cleanup();
      } catch {
        // Best effort: a leftover worktree is pruned with the target, never reused.
      }
    }
  }
}
