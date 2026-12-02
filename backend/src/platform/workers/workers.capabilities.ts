import { ForbiddenError, ValidationError } from '../../core/errors';
import type {
  CapabilityGrantRecord,
  GrantEffect,
} from './capabilityGrant.repository';
import type { RequestContext } from '../../core/context';

export const CURRENT_CAPABILITY_POLICY_VERSION = 'iam-policy.v1';

export type GuardrailDisposition = 'delegable' | 'approval_ceiling' | 'hard_deny';

export interface PlatformGuardrailRule {
  id: string;
  disposition: Exclude<GuardrailDisposition, 'delegable'>;
  description: string;
}

export const PLATFORM_GUARDRAIL_RULES: readonly PlatformGuardrailRule[] = [
  {
    id: 'secret-blind-execution',
    disposition: 'hard_deny',
    description:
      'Agents and LLMs are strictly blocked from reading raw secrets, vaults, SSH keys, or .env credentials.',
  },
  {
    id: 'no-iam-or-audit-tampering',
    disposition: 'hard_deny',
    description:
      'Agents cannot modify IAM policies, capability grants, or append-only audit logs.',
  },
  {
    id: 'no-destructive-or-prod-mutations',
    disposition: 'hard_deny',
    description:
      'Destructive actions (delete, force_push, deploy_prod) and production resource scopes are blocked for digital workers.',
  },
  {
    id: 'external-mutation-approval-ceiling',
    disposition: 'approval_ceiling',
    description:
      'External mutations (push branch, create/update PR, comment/transition PM issues, trigger CI, send messages) require explicit human approval.',
  },
];

export interface ConnectorCapabilityDescriptor {
  domain: string;
  connectorId: string;
  connectorLabel: string;
  actionScope: string;
  label: string;
  description: string;
  defaultEffect: GrantEffect;
  maxDelegableEffect: GrantEffect;
  resourceScopeExample: string;
}

export interface ConnectorCatalogPort {
  listCapabilities(ctx: RequestContext): Promise<{
    policyVersion: string;
    guardrails: readonly PlatformGuardrailRule[];
    capabilities: ConnectorCapabilityDescriptor[];
  }>;
}

const DEFAULT_DEV_COMPANION_CAPABILITIES: ConnectorCapabilityDescriptor[] = [
  {
    domain: 'workspace',
    connectorId: 'local_worktree',
    connectorLabel: 'Isolated Worktree',
    actionScope: 'workspace:files:read',
    label: 'Read Workspace Files',
    description: 'Read source files inside the assigned repository worktree.',
    defaultEffect: 'allow',
    maxDelegableEffect: 'allow',
    resourceScopeExample: 'workspace:/repos/digital-worker-ide',
  },
  {
    domain: 'workspace',
    connectorId: 'local_worktree',
    connectorLabel: 'Isolated Worktree',
    actionScope: 'workspace:worktree:write',
    label: 'Edit Isolated Worktree',
    description: 'Modify code only inside an isolated assignment worktree.',
    defaultEffect: 'allow',
    maxDelegableEffect: 'allow',
    resourceScopeExample: 'workspace:/repos/digital-worker-ide',
  },
  {
    domain: 'workspace',
    connectorId: 'local_worktree',
    connectorLabel: 'Isolated Worktree',
    actionScope: 'workspace:tests:run',
    label: 'Run Non-Destructive Tests',
    description: 'Run typecheck, lint, and unit/integration test suites locally.',
    defaultEffect: 'allow',
    maxDelegableEffect: 'allow',
    resourceScopeExample: 'workspace:/repos/digital-worker-ide',
  },
  {
    domain: 'scm',
    connectorId: 'scm_proxy',
    connectorLabel: 'SCM (Git3 / GitHub / Azure Repos)',
    actionScope: 'scm:repo:read',
    label: 'Read Repository Metadata & Diffs',
    description: 'Read branches, commits, and PR context via secret-blind backend proxy.',
    defaultEffect: 'allow',
    maxDelegableEffect: 'allow',
    resourceScopeExample: 'scm:git3:org/service-api',
  },
  {
    domain: 'scm',
    connectorId: 'scm_proxy',
    connectorLabel: 'SCM (Git3 / GitHub / Azure Repos)',
    actionScope: 'scm:branch:push',
    label: 'Push Feature Branch',
    description: 'Push a feature branch to remote SCM. Always gated by human approval.',
    defaultEffect: 'require_approval',
    maxDelegableEffect: 'require_approval',
    resourceScopeExample: 'scm:git3:org/service-api',
  },
  {
    domain: 'scm',
    connectorId: 'scm_proxy',
    connectorLabel: 'SCM (Git3 / GitHub / Azure Repos)',
    actionScope: 'scm:pr:create',
    label: 'Create / Update Pull Request',
    description: 'Open or update a Pull Request on behalf of the accountable developer.',
    defaultEffect: 'require_approval',
    maxDelegableEffect: 'require_approval',
    resourceScopeExample: 'scm:github:org/digital-worker-ide',
  },
  {
    domain: 'pm',
    connectorId: 'pm_proxy',
    connectorLabel: 'Issue Tracking (Jira / Azure Boards)',
    actionScope: 'pm:issue:read',
    label: 'Read Tickets & Acceptance Criteria',
    description: 'Fetch issue details, comments, and acceptance criteria via proxy.',
    defaultEffect: 'allow',
    maxDelegableEffect: 'allow',
    resourceScopeExample: 'pm:jira:ENG',
  },
  {
    domain: 'pm',
    connectorId: 'pm_proxy',
    connectorLabel: 'Issue Tracking (Jira / Azure Boards)',
    actionScope: 'pm:issue:comment',
    label: 'Comment / Update Issue Status',
    description: 'Post progress comments or transition dev ticket status with approval.',
    defaultEffect: 'require_approval',
    maxDelegableEffect: 'require_approval',
    resourceScopeExample: 'pm:azure_boards:Platform',
  },
  {
    domain: 'ci',
    connectorId: 'ci_proxy',
    connectorLabel: 'CI/CD (Azure Pipelines / GitHub Actions)',
    actionScope: 'ci:logs:read',
    label: 'Read Build & Test Logs (Secret-Redacted)',
    description: 'Inspect CI run status and redacted build logs to diagnose failures.',
    defaultEffect: 'allow',
    maxDelegableEffect: 'allow',
    resourceScopeExample: 'ci:azure_pipelines:api-build',
  },
  {
    domain: 'ci',
    connectorId: 'ci_proxy',
    connectorLabel: 'CI/CD (Azure Pipelines / GitHub Actions)',
    actionScope: 'ci:pipeline:trigger',
    label: 'Trigger Non-Prod Pipeline',
    description: 'Trigger a dev/staging verification pipeline. Requires human approval.',
    defaultEffect: 'require_approval',
    maxDelegableEffect: 'require_approval',
    resourceScopeExample: 'ci:azure_pipelines:api-build',
  },
  {
    domain: 'sandbox',
    connectorId: 'ephemeral_docker',
    connectorLabel: 'Isolated Security Sandbox',
    actionScope: 'sandbox:exec:run',
    label: 'Execute in Ephemeral Sandbox',
    description:
      'Run dynamic PoCs, verification harnesses, and tests inside an isolated network-disabled sandbox.',
    defaultEffect: 'allow',
    maxDelegableEffect: 'allow',
    resourceScopeExample: 'sandbox:session:sec_demo',
  },
  {
    domain: 'governance',
    connectorId: 'approval_gate',
    connectorLabel: 'Security Release Gate',
    actionScope: 'governance:approval:request',
    label: 'Submit Approval Gate Package',
    description: 'Submit verified diffs, PoCs, and compliance artifacts for human decision.',
    defaultEffect: 'allow',
    maxDelegableEffect: 'allow',
    resourceScopeExample: 'governance:session:sec_demo',
  },
  {
    domain: 'governance',
    connectorId: 'approval_gate',
    connectorLabel: 'Security Release Gate',
    actionScope: 'governance:patch:apply',
    label: 'Apply Patch to Release Target',
    description:
      'Promote or merge a verified patch outside the session worktree. Always requires human approval.',
    defaultEffect: 'require_approval',
    maxDelegableEffect: 'require_approval',
    resourceScopeExample: 'governance:session:sec_demo',
  },
  {
    domain: 'intel',
    connectorId: 'advisory_store',
    connectorLabel: 'Threat Intel Store',
    actionScope: 'intel:advisory:read',
    label: 'Read Stored Advisories',
    description: 'Read parsed security advisories stored in the control plane without network egress.',
    defaultEffect: 'allow',
    maxDelegableEffect: 'allow',
    resourceScopeExample: 'intel:advisory:osv',
  },
  {
    domain: 'monitoring',
    connectorId: 'shield_gateway',
    connectorLabel: 'Shield Gateway',
    actionScope: 'monitoring:traffic:read',
    label: 'Read Redacted Traffic Telemetry',
    description: 'Read PII-redacted runtime traffic events collected by Shield Gateway.',
    defaultEffect: 'allow',
    maxDelegableEffect: 'allow',
    resourceScopeExample: 'monitoring:target:minibank-mobile',
  },
  {
    domain: 'containment',
    connectorId: 'shield_gateway',
    connectorLabel: 'Shield Gateway',
    actionScope: 'containment:action:propose',
    label: 'Propose Containment Action',
    description: 'Propose a temporary Shield Gateway mitigation within a human-signed playbook.',
    defaultEffect: 'allow',
    maxDelegableEffect: 'allow',
    resourceScopeExample: 'containment:target:minibank-mobile',
  },
  {
    domain: 'containment',
    connectorId: 'shield_gateway',
    connectorLabel: 'Shield Gateway',
    actionScope: 'containment:action:apply',
    label: 'Apply Containment Action',
    description:
      'Apply a containment rule on Shield Gateway outside an approved playbook. Control plane only or requires human approval.',
    defaultEffect: 'require_approval',
    maxDelegableEffect: 'require_approval',
    resourceScopeExample: 'containment:target:minibank-mobile',
  },
  {
    domain: 'redteam',
    connectorId: 'redteam_orchestrator',
    connectorLabel: 'Red Team Campaign Orchestrator',
    actionScope: 'redteam:blackboard:read',
    label: 'Read Campaign Blackboard',
    description: 'Read notes, hypotheses and probe results shared on a campaign blackboard.',
    defaultEffect: 'allow',
    maxDelegableEffect: 'allow',
    resourceScopeExample: 'redteam:campaign:camp_demo',
  },
  {
    domain: 'redteam',
    connectorId: 'redteam_orchestrator',
    connectorLabel: 'Red Team Campaign Orchestrator',
    actionScope: 'redteam:blackboard:write',
    label: 'Write Campaign Blackboard',
    description: 'Append a note, hypothesis, probe result, hint or escalation to a campaign blackboard.',
    defaultEffect: 'allow',
    maxDelegableEffect: 'allow',
    resourceScopeExample: 'redteam:campaign:camp_demo',
  },
  {
    domain: 'redteam',
    connectorId: 'redteam_orchestrator',
    connectorLabel: 'Red Team Campaign Orchestrator',
    actionScope: 'redteam:agent:spawn',
    label: 'Spawn Campaign Agent',
    description: 'Spawn a playbook agent within the red-lead orchestrator\'s budget and phase limits.',
    defaultEffect: 'allow',
    maxDelegableEffect: 'allow',
    resourceScopeExample: 'redteam:campaign:camp_demo',
  },
  {
    domain: 'redteam',
    connectorId: 'redteam_orchestrator',
    connectorLabel: 'Red Team Campaign Orchestrator',
    actionScope: 'redteam:candidate:submit',
    label: 'Submit Finding Candidate',
    description: 'Submit a finding candidate (exploit, oracle, controls) for Arbiter confirmation.',
    defaultEffect: 'allow',
    maxDelegableEffect: 'allow',
    resourceScopeExample: 'redteam:campaign:camp_demo',
  },
  {
    domain: 'redteam',
    connectorId: 'redteam_orchestrator',
    connectorLabel: 'Red Team Campaign Orchestrator',
    actionScope: 'redteam:verdict:submit',
    label: 'Submit Judge Verdict',
    description: 'Rule on a finding claim or a patch, citing only requests the harness recorded in the same judge session.',
    defaultEffect: 'allow',
    maxDelegableEffect: 'allow',
    resourceScopeExample: 'redteam:campaign:camp_demo',
  },
  {
    domain: 'redteam',
    connectorId: 'redteam_orchestrator',
    connectorLabel: 'Red Team Campaign Orchestrator',
    actionScope: 'redteam:skill:propose',
    label: 'Propose Skill Version',
    description: 'Propose a new skill pack version from a confirmed finding or a reported miss; never self-applies.',
    defaultEffect: 'allow',
    maxDelegableEffect: 'allow',
    resourceScopeExample: 'redteam:campaign:camp_demo',
  },
];

export function createDefaultConnectorCatalog(): ConnectorCatalogPort {
  return {
    async listCapabilities() {
      return {
        policyVersion: CURRENT_CAPABILITY_POLICY_VERSION,
        guardrails: PLATFORM_GUARDRAIL_RULES,
        capabilities: DEFAULT_DEV_COMPANION_CAPABILITIES,
      };
    },
  };
}

const ACTION_SCOPE_REGEX = /^[a-z][a-z0-9_-]*:[a-z][a-z0-9_-]*:(\*|[a-z][a-z0-9_-]*)$/;

const HARD_DENY_DOMAINS = new Set(['secrets', 'iam', 'policy', 'audit']);
const HARD_DENY_VERBS = new Set(['delete', 'force_push', 'deploy_prod', 'admin']);
export const HARD_DENY_ACTIONS: ReadonlySet<string> = new Set([
  'scm:pr:merge',
  'deploy:rollout:start',
  'deploy:rollout:rollback',
]);
export const APPROVAL_CEILING_ACTIONS: ReadonlySet<string> = new Set([
  'scm:branch:push',
  'scm:pr:create',
  'scm:pr:update',
  'pm:issue:create',
  'pm:issue:comment',
  'pm:issue:transition',
  'ci:pipeline:trigger',
  'governance:patch:apply',
  'containment:action:apply',
]);

export function normalizeActionScope(rawAction: string): string {
  const action = rawAction.trim().toLowerCase();
  if (!ACTION_SCOPE_REGEX.test(action)) {
    throw new ValidationError(
      `Invalid actionScope '${rawAction}'. Expected '<domain>:<resource>:<verb>' (e.g. 'scm:repo:read' or 'pm:issue:read')`,
    );
  }
  return action;
}

export function normalizeResourceScope(rawScope: string): string {
  const scope = rawScope.trim();
  if (!scope) {
    throw new ValidationError('resourceScope is required');
  }
  if (scope === '*' || scope.endsWith(':*') || scope.endsWith(':/')) {
    throw new ValidationError(
      `Overly broad wildcard resourceScope '${scope}' is not allowed`,
    );
  }
  if (scope.includes('..') || scope.includes('\\') || /\s/.test(scope)) {
    throw new ValidationError(
      `Invalid characters or path traversal in resourceScope '${scope}'`,
    );
  }

  const colonIdx = scope.indexOf(':');
  if (colonIdx <= 0 || colonIdx === scope.length - 1) {
    throw new ValidationError(
      `Invalid resourceScope '${scope}'. Expected '<domain_or_connector>:<target>' (e.g. 'scm:git3:org/repo' or 'pm:jira:ENG')`,
    );
  }

  return scope;
}

export function evaluatePlatformGuardrail(
  actionScope: string,
  resourceScope: string,
): { disposition: GuardrailDisposition; reason?: string } {
  const [domain = '', , verb = ''] = actionScope.split(':');
  const lowerResource = resourceScope.toLowerCase();

  if (HARD_DENY_DOMAINS.has(domain)) {
    return {
      disposition: 'hard_deny',
      reason: `Domain '${domain}' is blocked for digital workers (Secret-Blind & Governance Guardrail)`,
    };
  }
  if (HARD_DENY_VERBS.has(verb) || verb === '*') {
    if (HARD_DENY_VERBS.has(verb)) {
      return {
        disposition: 'hard_deny',
        reason: `Action verb '${verb}' is blocked for digital workers`,
      };
    }
  }
  if (HARD_DENY_ACTIONS.has(actionScope)) {
    return {
      disposition: 'hard_deny',
      reason: `Action '${actionScope}' is permanently blocked for digital workers and control plane (merge and rollout are human-only)`,
    };
  }
  if (
    lowerResource.startsWith('secrets:') ||
    lowerResource.includes(':prod:') ||
    lowerResource.includes(':prod/') ||
    lowerResource.endsWith(':prod')
  ) {
    return {
      disposition: 'hard_deny',
      reason: `Resource scope '${resourceScope}' targets protected secrets or production environment`,
    };
  }

  if (
    APPROVAL_CEILING_ACTIONS.has(actionScope) ||
    (domain === 'comms' && verb === 'send') ||
    (domain === 'scm' && verb === '*')
  ) {
    return {
      disposition: 'approval_ceiling',
      reason: `Action '${actionScope}' requires explicit human approval and cannot be granted as 'allow'`,
    };
  }

  return { disposition: 'delegable' };
}

export function validateAndNormalizeIamGrant(input: {
  effect: GrantEffect;
  actionScope: string;
  resourceScope: string;
  conditions?: Record<string, unknown>;
  expiresAt?: string | null;
  policyVersion: string;
  nowIso: string;
}): {
  effect: GrantEffect;
  actionScope: string;
  resourceScope: string;
  conditions: Record<string, unknown>;
  policyVersion: string;
  expiresAt: string | null;
} {
  const actionScope = normalizeActionScope(input.actionScope);
  const resourceScope = normalizeResourceScope(input.resourceScope);

  if (input.expiresAt && input.expiresAt <= input.nowIso) {
    throw new ValidationError(`Grant expiresAt (${input.expiresAt}) must be in the future`);
  }

  const guardrail = evaluatePlatformGuardrail(actionScope, resourceScope);
  if (guardrail.disposition === 'hard_deny' && input.effect !== 'deny') {
    throw new ForbiddenError(guardrail.reason ?? 'Action blocked by platform guardrail');
  }

  if (guardrail.disposition === 'approval_ceiling' && input.effect === 'allow') {
    throw new ForbiddenError(
      guardrail.reason ??
        `Action '${actionScope}' exceeds AI delegation ceiling for 'allow'; use 'require_approval'`,
    );
  }

  return {
    effect: input.effect,
    actionScope,
    resourceScope,
    conditions: input.conditions ?? {},
    policyVersion: input.policyVersion,
    expiresAt: input.expiresAt ?? null,
  };
}

function wildcardMatch(pattern: string, value: string): boolean {
  if (pattern === value) return true;
  if (!pattern.includes('*')) return false;
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`).test(value);
}

/**
 * Evaluates a worker's active IAM grants for a concrete runtime action & resource.
 * Precedence: Platform hard_deny > explicit grant deny > require_approval > allow > default deny.
 */
export function evaluateWorkerGrantDecision(
  grants: readonly CapabilityGrantRecord[],
  action: string,
  resource: string,
  nowIso: string,
): GrantEffect {
  const normalizedAction = normalizeActionScope(action);
  const normalizedResource = normalizeResourceScope(resource);
  const guardrail = evaluatePlatformGuardrail(normalizedAction, normalizedResource);
  if (guardrail.disposition === 'hard_deny') {
    return 'deny';
  }

  const matching = grants.filter(
    (grant) =>
      !grant.revokedAt &&
      (!grant.expiresAt || grant.expiresAt > nowIso) &&
      wildcardMatch(grant.actionScope, normalizedAction) &&
      wildcardMatch(grant.resourceScope, normalizedResource),
  );

  if (matching.length === 0) {
    return 'deny';
  }
  if (matching.some((g) => g.effect === 'deny')) {
    return 'deny';
  }
  if (matching.some((g) => g.effect === 'require_approval')) {
    return 'require_approval';
  }
  if (guardrail.disposition === 'approval_ceiling') {
    return 'require_approval';
  }
  return 'allow';
}
