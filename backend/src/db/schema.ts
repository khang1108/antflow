import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const organizations = sqliteTable('organizations', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().default(''),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const humanPrincipals = sqliteTable('human_principals', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  displayName: text('display_name').notNull(),
  initials: text('initials').notNull().default(''),
  rolesJson: text('roles_json').notNull(),
  authSource: text('auth_source').notNull(),
  passwordSalt: text('password_salt'),
  passwordHash: text('password_hash'),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  lastLoginAt: text('last_login_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const authSessions = sqliteTable('auth_sessions', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  principalId: text('principal_id')
    .notNull()
    .references(() => humanPrincipals.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull(),
  authSource: text('auth_source').notNull(),
  userAgent: text('user_agent'),
  ipAddress: text('ip_address'),
  expiresAt: text('expires_at').notNull(),
  revokedAt: text('revoked_at'),
  lastSeenAt: text('last_seen_at').notNull(),
  createdAt: text('created_at').notNull(),
});

export const principalIdentities = sqliteTable('principal_identities', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  principalId: text('principal_id')
    .notNull()
    .references(() => humanPrincipals.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(),
  providerSubjectId: text('provider_subject_id').notNull(),
  emailAtProvider: text('email_at_provider').notNull(),
  avatarUrl: text('avatar_url'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const oauthStates = sqliteTable('oauth_states', {
  state: text('state').primaryKey(),
  provider: text('provider').notNull(),
  codeVerifier: text('code_verifier').notNull(),
  nonce: text('nonce').notNull(),
  browserBindingHash: text('browser_binding_hash'),
  clientType: text('client_type').notNull(),
  desktopCallbackUrl: text('desktop_callback_url'),
  expiresAt: text('expires_at').notNull(),
  consumedAt: text('consumed_at'),
  createdAt: text('created_at').notNull(),
});

export const oauthTickets = sqliteTable('oauth_tickets', {
  ticketHash: text('ticket_hash').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  principalId: text('principal_id')
    .notNull()
    .references(() => humanPrincipals.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(),
  expiresAt: text('expires_at').notNull(),
  consumedAt: text('consumed_at'),
  createdAt: text('created_at').notNull(),
});

export const digitalWorkers = sqliteTable('digital_workers', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  displayName: text('display_name').notNull(),
  roleTitle: text('role_title').notNull(),
  department: text('department').notNull().default(''),
  summary: text('summary').notNull().default(''),
  accentColor: text('accent_color').notNull().default('purple'),
  accountableHumanId: text('accountable_human_id').notNull(),
  lifecycleState: text('lifecycle_state').notNull(),
  activeJdVersionId: text('active_jd_version_id'),
  runtimeBindingRef: text('runtime_binding_ref'),
  version: integer('version').notNull().default(1),
  createdBy: text('created_by').notNull(),
  updatedBy: text('updated_by').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const jobDescriptionVersions = sqliteTable('job_description_versions', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  workerId: text('worker_id')
    .notNull()
    .references(() => digitalWorkers.id, { onDelete: 'cascade' }),
  versionNumber: integer('version_number').notNull(),
  mission: text('mission').notNull(),
  responsibilitiesJson: text('responsibilities_json').notNull(),
  permittedOutcomesJson: text('permitted_outcomes_json').notNull(),
  capabilitiesJson: text('capabilities_json').notNull(),
  escalationPolicy: text('escalation_policy').notNull(),
  kpisJson: text('kpis_json').notNull(),
  policyRefsJson: text('policy_refs_json').notNull(),
  createdBy: text('created_by').notNull(),
  createdAt: text('created_at').notNull(),
});

export const workerCapabilityGrants = sqliteTable('worker_capability_grants', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  workerId: text('worker_id')
    .notNull()
    .references(() => digitalWorkers.id, { onDelete: 'cascade' }),
  effect: text('effect').notNull().default('allow'),
  resourceScope: text('resource_scope').notNull(),
  actionScope: text('action_scope').notNull(),
  conditionsJson: text('conditions_json').notNull().default('{}'),
  issuerPrincipalId: text('issuer_principal_id').notNull(),
  policyVersion: text('policy_version').notNull(),
  expiresAt: text('expires_at'),
  revokedAt: text('revoked_at'),
  createdAt: text('created_at').notNull(),
});

export const assignments = sqliteTable('assignments', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  workerId: text('worker_id')
    .notNull()
    .references(() => digitalWorkers.id, { onDelete: 'cascade' }),
  requesterPrincipalId: text('requester_principal_id').notNull(),
  title: text('title').notNull(),
  goal: text('goal').notNull(),
  acceptanceCriteriaJson: text('acceptance_criteria_json').notNull(),
  priority: text('priority').notNull(),
  status: text('status').notNull(),
  ownerPrincipalId: text('owner_principal_id').notNull(),
  deadlineAt: text('deadline_at'),
  version: integer('version').notNull().default(1),
  createdBy: text('created_by').notNull(),
  updatedBy: text('updated_by').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const workSessions = sqliteTable('work_sessions', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  assignmentId: text('assignment_id')
    .notNull()
    .references(() => assignments.id, { onDelete: 'cascade' }),
  workerId: text('worker_id')
    .notNull()
    .references(() => digitalWorkers.id, { onDelete: 'cascade' }),
  providerAdapter: text('provider_adapter').notNull(),
  runtimeSessionId: text('runtime_session_id'),
  environmentRef: text('environment_ref'),
  status: text('status').notNull(),
  eventCursor: integer('event_cursor').notNull().default(0),
  startedAt: text('started_at'),
  endedAt: text('ended_at'),
  createdBy: text('created_by').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const runtimeEvents = sqliteTable('runtime_events', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  sessionId: text('session_id')
    .notNull()
    .references(() => workSessions.id, { onDelete: 'cascade' }),
  correlationId: text('correlation_id').notNull(),
  sequenceNumber: integer('sequence_number').notNull(),
  idempotencyKey: text('idempotency_key').notNull(),
  eventType: text('event_type').notNull(),
  origin: text('origin').notNull(),
  sanitizedPayloadJson: text('sanitized_payload_json').notNull(),
  occurredAt: text('occurred_at').notNull(),
});

export const approvalRequests = sqliteTable('approval_requests', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  sessionId: text('session_id')
    .notNull()
    .references(() => workSessions.id, { onDelete: 'cascade' }),
  workerId: text('worker_id')
    .notNull()
    .references(() => digitalWorkers.id, { onDelete: 'cascade' }),
  actionFingerprint: text('action_fingerprint').notNull(),
  subject: text('subject').notNull(),
  resource: text('resource').notNull(),
  scope: text('scope').notNull(),
  policyVersion: text('policy_version').notNull(),
  status: text('status').notNull(),
  decisionByPrincipalId: text('decision_by_principal_id'),
  decisionReason: text('decision_reason'),
  expiresAt: text('expires_at').notNull(),
  decidedAt: text('decided_at'),
  consumedAt: text('consumed_at'),
  createdAt: text('created_at').notNull(),
});

export const workArtifacts = sqliteTable('work_artifacts', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  assignmentId: text('assignment_id')
    .notNull()
    .references(() => assignments.id, { onDelete: 'cascade' }),
  sessionId: text('session_id')
    .notNull()
    .references(() => workSessions.id, { onDelete: 'cascade' }),
  artifactType: text('artifact_type').notNull(),
  uriOrPath: text('uri_or_path').notNull(),
  checksum: text('checksum').notNull(),
  provenanceJson: text('provenance_json').notNull(),
  reviewStatus: text('review_status').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const evaluations = sqliteTable('evaluations', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  workerId: text('worker_id')
    .notNull()
    .references(() => digitalWorkers.id, { onDelete: 'cascade' }),
  assignmentId: text('assignment_id')
    .notNull()
    .references(() => assignments.id, { onDelete: 'cascade' }),
  criterion: text('criterion').notNull(),
  outcome: text('outcome').notNull(),
  evidenceJson: text('evidence_json').notNull(),
  reviewerPrincipalId: text('reviewer_principal_id').notNull(),
  measurementVersion: text('measurement_version').notNull(),
  createdAt: text('created_at').notNull(),
});

export const auditEvents = sqliteTable('audit_events', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  actorPrincipalId: text('actor_principal_id').notNull(),
  workerId: text('worker_id'),
  action: text('action').notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id').notNull(),
  outcome: text('outcome').notNull(),
  correlationId: text('correlation_id').notNull(),
  evidenceJson: text('evidence_json').notNull(),
  occurredAt: text('occurred_at').notNull(),
});

export const canvasGraphs = sqliteTable('canvas_graphs', {
  orgId: text('org_id')
    .primaryKey()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  nodesJson: text('nodes_json').notNull(),
  edgesJson: text('edges_json').notNull(),
  version: integer('version').notNull().default(1),
  updatedBy: text('updated_by').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const githubInstallations = sqliteTable('github_installations', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .unique()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  installationId: text('installation_id').notNull(),
  accountLogin: text('account_login').notNull(),
  accountType: text('account_type').notNull(),
  repositorySelection: text('repository_selection').notNull(),
  permissionsJson: text('permissions_json').notNull(),
  connectedByPrincipalId: text('connected_by_principal_id').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const githubInstallStates = sqliteTable('github_install_states', {
  state: text('state').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  principalId: text('principal_id')
    .notNull()
    .references(() => humanPrincipals.id, { onDelete: 'cascade' }),
  expiresAt: text('expires_at').notNull(),
  consumedAt: text('consumed_at'),
  createdAt: text('created_at').notNull(),
});

export const llmProviderConfigs = sqliteTable('llm_provider_configs', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  principalId: text('principal_id')
    .notNull()
    .references(() => humanPrincipals.id, { onDelete: 'cascade' }),
  displayName: text('display_name').notNull(),
  provider: text('provider').notNull(),
  baseUrl: text('base_url'),
  awsRegion: text('aws_region'),
  encryptedApiKey: text('encrypted_api_key'),
  apiKeyHint: text('api_key_hint'),
  defaultModel: text('default_model'),
  isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});
