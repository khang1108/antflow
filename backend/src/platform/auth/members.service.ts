import { z } from 'zod';
import type { AuditRepository } from '../../core/auditRepository';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../core/errors';
import type { Clock, PasswordHasher, TokenGenerator } from '../../core/security';
import type { AuthRepository, StoredPrincipal } from './auth.repository';

/**
 * Design §10.1: org roles. `security_engineer` edits playbooks, invariants, scope, hints and
 * proposals; it cannot approve merges. Activation of playbook/skill versions and suppression rules
 * additionally needs a second person (activation requests), so an org needs more than one member:
 * an org_admin adds them here. Only org_admin manages members; the last org_admin cannot be removed.
 */
export const ORG_ROLES = ['org_admin', 'approver', 'security_engineer', 'member'] as const;
export const orgRoleSchema = z.enum(ORG_ROLES);
const rolesSchema = z.array(orgRoleSchema).min(1).max(ORG_ROLES.length).transform((roles) => [...new Set(roles)]);

export const createMemberBodySchema = z
  .object({
    email: z.string().trim().email().toLowerCase(),
    displayName: z.string().trim().min(2).max(80),
    password: z.string().min(12, 'Password must be at least 12 characters').max(128),
    roles: rolesSchema,
  })
  .strict();
export const updateMemberRolesBodySchema = z.object({ roles: rolesSchema }).strict();

export interface MemberView {
  id: string;
  email: string;
  displayName: string;
  roles: string[];
  authSource: string;
  isActive: boolean;
  lastLoginAt: string | null;
}

export interface MemberActor {
  orgId: string;
  actorId: string;
  roles: readonly string[];
  correlationId: string;
}

export interface MembersService {
  list(actor: MemberActor): Promise<MemberView[]>;
  create(actor: MemberActor, input: unknown): Promise<MemberView>;
  updateRoles(actor: MemberActor, principalId: string, input: unknown): Promise<MemberView>;
}

const view = (p: StoredPrincipal): MemberView => ({
  id: p.id,
  email: p.email,
  displayName: p.displayName,
  roles: [...p.roles],
  authSource: p.authSource,
  isActive: p.isActive,
  lastLoginAt: p.lastLoginAt,
});

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('');
}

export function createMembersService(deps: {
  authRepo: AuthRepository;
  auditRepo: Pick<AuditRepository, 'append'>;
  passwordHasher: PasswordHasher;
  tokenGenerator: TokenGenerator;
  clock: Clock;
}): MembersService {
  const requireAdmin = (actor: MemberActor) => {
    if (!actor.roles.includes('org_admin')) throw new ForbiddenError('Only an org_admin manages members');
  };
  const audit = (actor: MemberActor, action: string, targetId: string, evidence: Record<string, unknown>) =>
    deps.auditRepo.append(
      { orgId: actor.orgId, actorId: actor.actorId, correlationId: actor.correlationId },
      { action, targetType: 'human_principal', targetId, outcome: 'success', evidence },
    );

  return {
    async list(actor) {
      return (await deps.authRepo.listPrincipalsByOrg(actor.orgId)).map(view).sort((a, b) => a.email.localeCompare(b.email));
    },

    async create(actor, rawInput) {
      requireAdmin(actor);
      const input = createMemberBodySchema.parse(rawInput);
      if (await deps.authRepo.findPrincipalByEmail(input.email)) throw new ConflictError('An account with this email already exists.');
      const nowIso = deps.clock.now().toISOString();
      const { saltHex, hashHex } = deps.passwordHasher.hash(input.password);
      const principal = {
        id: deps.tokenGenerator.generateId('human'),
        orgId: actor.orgId,
        email: input.email,
        displayName: input.displayName,
        initials: initials(input.displayName),
        roles: input.roles,
        authSource: 'local_session' as const,
        passwordSalt: saltHex,
        passwordHash: hashHex,
        isActive: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await deps.authRepo.createPrincipal(principal);
      await audit(actor, 'auth.member_created', principal.id, { email: principal.email, roles: principal.roles });
      return view({ ...principal, lastLoginAt: null });
    },

    async updateRoles(actor, principalId, rawInput) {
      requireAdmin(actor);
      const { roles } = updateMemberRolesBodySchema.parse(rawInput);
      const members = await deps.authRepo.listPrincipalsByOrg(actor.orgId);
      const target = members.find((m) => m.id === principalId);
      if (!target) throw new NotFoundError(`Member '${principalId}' not found`);
      const removesAdmin = target.roles.includes('org_admin') && !roles.includes('org_admin');
      if (removesAdmin && members.filter((m) => m.isActive && m.roles.includes('org_admin')).length <= 1) {
        throw new ValidationError('The organization must keep at least one org_admin');
      }
      const nowIso = deps.clock.now().toISOString();
      await deps.authRepo.updatePrincipalRoles({ orgId: actor.orgId, principalId, roles, updatedAt: nowIso });
      await audit(actor, 'auth.member_roles_updated', principalId, { before: target.roles, after: roles });
      return view({ ...target, roles, updatedAt: nowIso });
    },
  };
}
