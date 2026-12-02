import { z } from 'zod';

/**
 * Design §14.3: a system is the unit a campaign attacks — one or more onboarded targets that call
 * each other. Systems are derived from fleet-graph connected components; an org admin may split or
 * merge them with an override. A target with no links is a system of one (§14.2 D4).
 */

/** §14.3: a larger component is refused and the admin is asked to split it. */
export const MAX_SYSTEM_MEMBERS = 8;

const TARGET_ID_PATTERN = /^[a-z0-9-]{1,80}$/;
export const SYSTEM_ID_PATTERN = /^sys-[a-f0-9]{12}$/;

export const systemTargetIdSchema = z.string().trim().regex(TARGET_ID_PATTERN, 'invalid targetId');

/**
 * §14.2 D3: every member may be attacked directly (assume-breach), but a finding records whether
 * its entry is public-facing or internal. `public` = fronted by the Shield Gateway
 * (`production.upstreamUrl`) or called by no other member; `internal` = only reached by peers.
 */
export const entryExposureSchema = z.enum(['public', 'internal']);
export type EntryExposure = z.infer<typeof entryExposureSchema>;

export interface SystemMember {
  targetId: string;
  displayName: string;
  exposure: EntryExposure;
}

export interface SystemLink {
  producerTargetId: string;
  consumerTargetId: string;
  protocol: string;
  channelName: string;
  trustGap: boolean;
}

export interface SystemDescriptor {
  systemId: string;
  members: SystemMember[];
  links: SystemLink[];
  /** `derived` = fleet component; `override` = admin-defined group. */
  origin: 'derived' | 'override';
  /** Set when the system cannot run (e.g. more than MAX_SYSTEM_MEMBERS); audits are refused. */
  error: string | null;
}

/**
 * Admin override document (one per org). Each group is an explicit system; targets not in any
 * group keep their derived component. A target may appear in at most one group, and only
 * onboarded targets are accepted (checked by the service at write time; deboarded targets are
 * dropped at read time).
 */
export const systemOverrideGroupSchema = z
  .object({
    targetIds: z.array(systemTargetIdSchema).min(1).max(MAX_SYSTEM_MEMBERS),
  })
  .strict();

export const systemOverridesSchema = z
  .object({
    groups: z.array(systemOverrideGroupSchema).max(200),
  })
  .strict()
  .superRefine((value, ctx) => {
    const seen = new Set<string>();
    for (const [index, group] of value.groups.entries()) {
      for (const targetId of group.targetIds) {
        if (seen.has(targetId)) {
          ctx.addIssue({
            code: 'custom',
            path: ['groups', index, 'targetIds'],
            message: `target '${targetId}' appears in more than one group`,
          });
        }
        seen.add(targetId);
      }
    }
  });
export type SystemOverrides = z.infer<typeof systemOverridesSchema>;

/** Frozen per campaign at start (§14.11 invariant 4): onboarding mid-campaign never changes it. */
export const systemSnapshotMemberSchema = z
  .object({
    targetId: systemTargetIdSchema,
    displayName: z.string().max(200),
    exposure: entryExposureSchema,
    commitSha: z.string().max(80).nullable(),
  })
  .strict();
export type SystemSnapshotMember = z.infer<typeof systemSnapshotMemberSchema>;

export const systemSnapshotSchema = z
  .object({
    systemId: z.string().regex(SYSTEM_ID_PATTERN),
    members: z.array(systemSnapshotMemberSchema).min(1).max(MAX_SYSTEM_MEMBERS),
  })
  .strict();
export type SystemSnapshot = z.infer<typeof systemSnapshotSchema>;
