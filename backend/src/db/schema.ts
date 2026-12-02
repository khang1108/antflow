import { integer, real, sqliteTable, text, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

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
  allowedModelsJson: text('allowed_models_json').notNull().default('[]'),
  isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const securityTargets = sqliteTable('security_targets', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  targetId: text('target_id').notNull(),
  displayName: text('display_name').notNull(),
  repoRef: text('repo_ref').notNull(),
  githubRepo: text('github_repo'),
  baseBranch: text('base_branch').notNull().default('main'),
  ownerPrincipalId: text('owner_principal_id')
    .notNull()
    .references(() => humanPrincipals.id),
  manifestJson: text('manifest_json').notNull(),
  pipelineYaml: text('pipeline_yaml'),
  encryptedEnvText: text('encrypted_env_text'),
  envKeysJson: text('env_keys_json').notNull().default('[]'),
  /** §14.2 D2: env overlay applied only when the target runs inside a system (vaulted). */
  encryptedSystemEnvText: text('encrypted_system_env_text'),
  systemEnvKeysJson: text('system_env_keys_json').notNull().default('[]'),
  auditSchedule: text('audit_schedule').notNull().default('off'),
  createdBy: text('created_by').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const securityAdvisories = sqliteTable('security_advisories', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  advisoryId: text('advisory_id').notNull(),
  aliasesJson: text('aliases_json').notNull().default('[]'),
  ecosystem: text('ecosystem').notNull(),
  packageName: text('package_name').notNull(),
  severity: text('severity').notNull(),
  rawPayloadJson: text('raw_payload_json').notNull(),
  digestJson: text('digest_json'),
  status: text('status').notNull().default('received'),
  receivedAt: text('received_at').notNull(),
  createdAt: text('created_at').notNull(),
});

export const securityIncidents = sqliteTable('security_incidents', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  source: text('source').notNull(),
  targetId: text('target_id').notNull(),
  advisoryId: text('advisory_id'),
  assignmentId: text('assignment_id')
    .notNull()
    .references(() => assignments.id, { onDelete: 'cascade' }),
  sessionId: text('session_id')
    .notNull()
    .references(() => workSessions.id, { onDelete: 'cascade' }),
  accountableHumanId: text('accountable_human_id').notNull(),
  status: text('status').notNull(),
  severity: text('severity'),
  title: text('title').notNull(),
  containmentMode: text('containment_mode').notNull().default('none'),
  containmentNote: text('containment_note'),
  statusReason: text('status_reason'),
  detailJson: text('detail_json').notNull().default('{}'),
  version: integer('version').notNull().default(1),
  openedAt: text('opened_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  closedAt: text('closed_at'),
});

export const securityFindings = sqliteTable('security_findings', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  incidentId: text('incident_id')
    .notNull()
    .references(() => securityIncidents.id, { onDelete: 'cascade' }),
  findingKey: text('finding_key').notNull(),
  title: text('title').notNull(),
  vulnClass: text('vuln_class').notNull(),
  severity: text('severity').notNull(),
  status: text('status').notNull(),
  branchName: text('branch_name'),
  diffSha256: text('diff_sha256'),
  publishedIdempotencyKey: text('published_idempotency_key').unique(),
  prNumber: integer('pr_number'),
  prUrl: text('pr_url'),
  publishMode: text('publish_mode'),
  policyId: text('policy_id'),
  approvalRequestId: text('approval_request_id'),
  oracleJson: text('oracle_json'),
  finalVerificationJson: text('final_verification_json'),
  /** §14.8: where the finding entered its system and which member repo must change. */
  systemId: text('system_id'),
  entryServiceId: text('entry_service_id'),
  entryExposure: text('entry_exposure'),
  fixTargetId: text('fix_target_id'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const engagementRounds = sqliteTable('engagement_rounds', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  incidentId: text('incident_id')
    .notNull()
    .references(() => securityIncidents.id, { onDelete: 'cascade' }),
  findingId: text('finding_id')
    .notNull()
    .references(() => securityFindings.id, { onDelete: 'cascade' }),
  roundNumber: integer('round_number').notNull(),
  status: text('status').notNull(),
  remediationPlanJson: text('remediation_plan_json'),
  patchDiffSha256: text('patch_diff_sha256'),
  phase1Passed: integer('phase1_passed', { mode: 'boolean' }),
  variantsTried: integer('variants_tried').notNull().default(0),
  winningVariantIdsJson: text('winning_variant_ids_json').notNull().default('[]'),
  oracleRetries: integer('oracle_retries').notNull().default(0),
  startedAt: text('started_at').notNull(),
  completedAt: text('completed_at'),
  updatedAt: text('updated_at').notNull(),
});

export const remediationPolicies = sqliteTable('remediation_policies', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  targetId: text('target_id').notNull(),
  githubRepo: text('github_repo').notNull(),
  allowedAction: text('allowed_action').notNull().default('open_draft_pr'),
  branchPrefix: text('branch_prefix').notNull().default('antflow/fix-'),
  requiredChecksJson: text('required_checks_json')
    .notNull()
    .default('["phase1_oracle","engagement_held","held_out_variants"]'),
  status: text('status').notNull().default('active'),
  signedBy: text('signed_by').notNull(),
  signedAt: text('signed_at').notNull(),
  expiresAt: text('expires_at').notNull(),
  revokedAt: text('revoked_at'),
  revokedBy: text('revoked_by'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  level2Enabled: integer('level2_enabled', { mode: 'boolean' }).notNull().default(false),
  protectedPathsJson: text('protected_paths_json').notNull().default('[]'),
  canaryJson: text('canary_json'),
});

export const notificationOutbox = sqliteTable('notification_outbox', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  incidentId: text('incident_id')
    .notNull()
    .references(() => securityIncidents.id, { onDelete: 'cascade' }),
  eventKind: text('event_kind').notNull(),
  dedupeKey: text('dedupe_key').notNull().default(''),
  channelId: text('channel_id').notNull(),
  channelKind: text('channel_kind').notNull().default('in_app'),
  severity: text('severity').notNull(),
  title: text('title').notNull(),
  summary: text('summary').notNull(),
  deepLink: text('deep_link').notNull(),
  status: text('status').notNull().default('pending'),
  attempts: integer('attempts').notNull().default(0),
  nextAttemptAt: text('next_attempt_at'),
  lastError: text('last_error'),
  readAt: text('read_at'),
  createdAt: text('created_at').notNull(),
  sentAt: text('sent_at'),
});

export const trustReports = sqliteTable('trust_reports', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  incidentId: text('incident_id')
    .notNull()
    .references(() => securityIncidents.id, { onDelete: 'cascade' }),
  findingId: text('finding_id')
    .notNull()
    .references(() => securityFindings.id, { onDelete: 'cascade' }),
  diffSha256: text('diff_sha256').notNull(),
  verdict: text('verdict').notNull(),
  gatesJson: text('gates_json').notNull().default('[]'),
  changeClass: text('change_class'),
  changeClassReasonsJson: text('change_class_reasons_json').notNull().default('[]'),
  autonomyLevel: integer('autonomy_level'),
  autonomyReason: text('autonomy_reason'),
  warningsJson: text('warnings_json').notNull().default('[]'),
  advisoryReviewJson: text('advisory_review_json'),
  judgeSessionId: text('judge_session_id'),
  createdAt: text('created_at').notNull(),
});

export const costRecords = sqliteTable('cost_records', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  incidentId: text('incident_id')
    .notNull()
    .references(() => securityIncidents.id, { onDelete: 'cascade' }),
  role: text('role').notNull(),
  modelId: text('model_id').notNull(),
  inputTokens: integer('input_tokens').notNull().default(0),
  outputTokens: integer('output_tokens').notNull().default(0),
  estimatedUsd: real('estimated_usd').notNull().default(0),
  sandboxRuns: integer('sandbox_runs').notNull().default(0),
  sandboxMs: integer('sandbox_ms').notNull().default(0),
  recordedAt: text('recorded_at').notNull(),
});

export const benchRuns = sqliteTable('bench_runs', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  targetId: text('target_id').notNull(),
  badCaught: integer('bad_caught').notNull().default(0),
  badTotal: integer('bad_total').notNull().default(0),
  falseRejects: integer('false_rejects').notNull().default(0),
  goodTotal: integer('good_total').notNull().default(0),
  baselineBadCaught: integer('baseline_bad_caught').notNull().default(0),
  resultJson: text('result_json').notNull().default('{}'),
  startedAt: text('started_at').notNull(),
  completedAt: text('completed_at').notNull(),
});

export const rollouts = sqliteTable('rollouts', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  incidentId: text('incident_id')
    .notNull()
    .references(() => securityIncidents.id, { onDelete: 'cascade' }),
  findingId: text('finding_id')
    .notNull()
    .references(() => securityFindings.id, { onDelete: 'cascade' }),
  targetId: text('target_id').notNull(),
  policyId: text('policy_id')
    .notNull()
    .references(() => remediationPolicies.id),
  commitSha: text('commit_sha').notNull(),
  diffSha256: text('diff_sha256').notNull(),
  status: text('status').notNull().default('pending'),
  currentStep: integer('current_step'),
  canaryJson: text('canary_json').notNull(),
  rollbackReason: text('rollback_reason'),
  rollbackLatencyMs: integer('rollback_latency_ms'),
  candidateRequestsBeforeRollback: integer('candidate_requests_before_rollback'),
  // Column names predate the staging-canary pivot (0011); confirm_deadline is no longer used.
  passedAt: text('promoted_at'),
  startedAt: text('started_at').notNull(),
  endedAt: text('ended_at'),
  startedBy: text('started_by').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const rolloutSteps = sqliteTable('rollout_steps', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  rolloutId: text('rollout_id')
    .notNull()
    .references(() => rollouts.id, { onDelete: 'cascade' }),
  stepIndex: integer('step_index').notNull(),
  weightPct: integer('weight_pct').notNull(),
  startedAt: text('started_at').notNull(),
  endedAt: text('ended_at'),
  stableMetricsJson: text('stable_metrics_json'),
  candidateMetricsJson: text('candidate_metrics_json'),
  invariantsPassed: integer('invariants_passed', { mode: 'boolean' }),
  exploitReplayBlocked: integer('exploit_replay_blocked', { mode: 'boolean' }),
  verdict: text('verdict').notNull().default('pending'),
  violation: text('violation'),
});

export const containmentActions = sqliteTable('containment_actions', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  incidentId: text('incident_id')
    .notNull()
    .references(() => securityIncidents.id, { onDelete: 'cascade' }),
  targetId: text('target_id').notNull(),
  kind: text('kind').notNull(),
  status: text('status').notNull(),
  ruleJson: text('rule_json').notNull(),
  policyId: text('policy_id'),
  approvalRequestId: text('approval_request_id'),
  activatedAt: text('activated_at'),
  expiresAt: text('expires_at').notNull(),
  liftedAt: text('lifted_at'),
  liftedBy: text('lifted_by'),
  liftReason: text('lift_reason'),
  lifecycleJson: text('lifecycle_json').notNull().default('{}'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const detectionRules = sqliteTable('detection_rules', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  incidentId: text('incident_id')
    .notNull()
    .references(() => securityIncidents.id, { onDelete: 'cascade' }),
  targetId: text('target_id').notNull(),
  ruleJson: text('rule_json').notNull(),
  hits: integer('hits').notNull().default(0),
  lastHitAt: text('last_hit_at'),
  createdAt: text('created_at').notNull(),
});

export const trafficEvents = sqliteTable('traffic_events', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  targetId: text('target_id').notNull(),
  variant: text('variant'),
  method: text('method').notNull(),
  path: text('path').notNull(),
  status: integer('status').notNull(),
  latencyMs: integer('latency_ms').notNull(),
  blockedByRuleId: text('blocked_by_rule_id'),
  demoActor: text('demo_actor'),
  attackSucceeded: integer('attack_succeeded', { mode: 'boolean' }),
  requestExcerpt: text('request_excerpt'),
  occurredAt: text('occurred_at').notNull(),
  expiresAt: text('expires_at').notNull(),
});

export const auditRuns = sqliteTable('audit_runs', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  targetId: text('target_id').notNull(),
  /** §14.6 — see 0012_audit_run_systems.sql. */
  systemId: text('system_id'),
  auditScope: text('audit_scope').notNull(),
  trigger: text('trigger').notNull().default('manual'),
  baseRef: text('base_ref'),
  headCommit: text('head_commit'),
  status: text('status').notNull().default('running'),
  hypothesesJson: text('hypotheses_json').notNull().default('[]'),
  incidentIdsJson: text('incident_ids_json').notNull().default('[]'),
  error: text('error'),
  requestedBy: text('requested_by').notNull(),
  startedAt: text('started_at').notNull(),
  completedAt: text('completed_at'),
  modelId: text('model_id'),
  inputTokens: integer('input_tokens').notNull().default(0),
  outputTokens: integer('output_tokens').notNull().default(0),
  estimatedUsd: real('estimated_usd'),
  /** Plan 6.12 — see 0014_engineer_in_loop.sql. */
  campaignId: text('campaign_id'),
});

// UNIQUE(org_id, cluster_key) is declared in 0013_p4_sources.sql.
export const anomalyClusters = sqliteTable('anomaly_clusters', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  targetId: text('target_id').notNull(),
  clusterKey: text('cluster_key').notNull(),
  kind: text('kind').notNull(),
  path: text('path').notNull(),
  status: text('status').notNull().default('open'),
  eventCount: integer('event_count').notNull().default(0),
  evidenceJson: text('evidence_json').notNull().default('{}'),
  triageLabel: text('triage_label'),
  triageJson: text('triage_json'),
  lastTriagedAt: text('last_triaged_at'),
  incidentId: text('incident_id').references(() => securityIncidents.id, { onDelete: 'set null' }),
  // 0015: the focused campaign (audit run) a likely_attack verdict started.
  auditRunId: text('audit_run_id'),
  firstSeenAt: text('first_seen_at').notNull(),
  lastSeenAt: text('last_seen_at').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const watchdogConfigs = sqliteTable('watchdog_configs', {
  orgId: text('org_id')
    .primaryKey()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  enabled: integer('enabled').notNull().default(0),
  paused: integer('paused').notNull().default(0),
  osvEnabled: integer('osv_enabled').notNull().default(1),
  threatIntelEnabled: integer('threat_intel_enabled').notNull().default(1),
  gitSyncEnabled: integer('git_sync_enabled').notNull().default(0),
  intervalMinutes: integer('interval_minutes').notNull().default(15),
  minSeverity: text('min_severity').notNull().default('HIGH'),
  maxCampaignsPerTick: integer('max_campaigns_per_tick').notNull().default(3),
  lastTickAt: text('last_tick_at'),
  nextTickAt: text('next_tick_at'),
  updatedAt: text('updated_at').notNull(),
  updatedBy: text('updated_by').notNull(),
});

export const threatBulletins = sqliteTable('threat_bulletins', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  bulletinKey: text('bulletin_key').notNull(),
  sourceKind: text('source_kind').notNull(),
  title: text('title').notNull(),
  severity: text('severity').notNull(),
  cweId: text('cwe_id').notNull().default('CWE-284'),
  sourceUrl: text('source_url'),
  rawSummary: text('raw_summary').notNull(),
  patternCardJson: text('pattern_card_json').notNull(),
  status: text('status').notNull().default('new'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const threatHuntRuns = sqliteTable('threat_hunt_runs', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  bulletinId: text('bulletin_id')
    .notNull()
    .references(() => threatBulletins.id, { onDelete: 'cascade' }),
  targetId: text('target_id').notNull(),
  headCommit: text('head_commit').notNull().default('HEAD'),
  trigger: text('trigger').notNull().default('auto'),
  prefilterMatched: integer('prefilter_matched').notNull().default(0),
  prefilterReason: text('prefilter_reason').notNull(),
  outcome: text('outcome').notNull(),
  incidentId: text('incident_id').references(() => securityIncidents.id, { onDelete: 'set null' }),
  matchedFilesJson: text('matched_files_json').notNull().default('[]'),
  createdAt: text('created_at').notNull(),
});

export const watchdogPollRuns = sqliteTable('watchdog_poll_runs', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  trigger: text('trigger').notNull(),
  targetIdsJson: text('target_ids_json').notNull().default('[]'),
  packagesQueried: integer('packages_queried').notNull().default(0),
  advisoriesFetched: integer('advisories_fetched').notNull().default(0),
  actionableFound: integer('actionable_found').notNull().default(0),
  incidentsOpened: integer('incidents_opened').notNull().default(0),
  queuedCount: integer('queued_count').notNull().default(0),
  filteredDevOrUncalled: integer('filtered_dev_or_uncalled').notNull().default(0),
  skippedKnown: integer('skipped_known').notNull().default(0),
  truncated: integer('truncated').notNull().default(0),
  completedAt: text('completed_at').notNull(),
});

// UNIQUE(org_id, advisory_id, target_id) is declared in 0004_watchdog_contextual.sql.
export const watchdogAdvisoryAssessments = sqliteTable('watchdog_advisory_assessments', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  advisoryId: text('advisory_id').notNull(),
  targetId: text('target_id').notNull(),
  packageName: text('package_name').notNull(),
  resolvedVersion: text('resolved_version').notNull(),
  dependencyScope: text('dependency_scope').notNull(),
  reachabilityTier: text('reachability_tier').notNull(),
  systemImpactLevel: text('system_impact_level').notNull(),
  systemImpactScore: integer('system_impact_score').notNull(),
  disposition: text('disposition').notNull(),
  incidentId: text('incident_id').references(() => securityIncidents.id, { onDelete: 'set null' }),
  matchedEntrypointsJson: text('matched_entrypoints_json').notNull().default('[]'),
  hasAuthGuard: integer('has_auth_guard').notNull().default(0),
  structuralSignalsJson: text('structural_signals_json').notNull().default('[]'),
  rationale: text('rationale').notNull(),
  assessedAt: text('assessed_at').notNull(),
});

export const campaigns = sqliteTable('campaigns', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  targetId: text('target_id').notNull(),
  kind: text('kind').notNull(),
  status: text('status').notNull(),
  accountableHumanId: text('accountable_human_id').notNull(),
  sessionId: text('session_id').notNull(),
  playbookRunsJson: text('playbook_runs_json').notNull().default('[]'),
  budgetStepsUsed: integer('budget_steps_used').notNull().default(0),
  budgetStepsMax: integer('budget_steps_max').notNull().default(400),
  /** §14.3: the system this campaign attacks and its frozen member snapshot. */
  systemId: text('system_id'),
  membersJson: text('members_json').notNull().default('[]'),
  /** Plan 6.6 live steering: `run` | `paused` | `stop_requested`. */
  control: text('control').notNull().default('run'),
  stoppedAgentsJson: text('stopped_agents_json').notNull().default('[]'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  closedAt: text('closed_at'),
});

// §14.3 — see 0011_systems.sql.
export const systemOverrides = sqliteTable('system_overrides', {
  orgId: text('org_id')
    .primaryKey()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  overridesJson: text('overrides_json').notNull(),
  updatedBy: text('updated_by').notNull(),
  updatedAt: text('updated_at').notNull(),
});

// Plan phase 0.1 — every agent run of a campaign, written when the run ends.
export const campaignAgentRuns = sqliteTable('campaign_agent_runs', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  campaignId: text('campaign_id').notNull(),
  /** Run id of the red-lead that spawned this sub-agent; null for red-lead, orchestrator fallback and judge runs. */
  parentRunId: text('parent_run_id').references((): AnySQLiteColumn => campaignAgentRuns.id),
  agent: text('agent').notNull(),
  workerId: text('worker_id').notNull(),
  modelId: text('model_id').notNull(),
  effort: text('effort'),
  playbookId: text('playbook_id'),
  steps: integer('steps').notNull().default(0),
  inputTokens: integer('input_tokens').notNull().default(0),
  outputTokens: integer('output_tokens').notNull().default(0),
  estimatedUsd: real('estimated_usd'),
  stopReason: text('stop_reason'),
  summary: text('summary'),
  startedAt: text('started_at').notNull(),
  /** Null while the run is still open (migration 0016). */
  finishedAt: text('finished_at'),
});

// §14.7 — one LLM judge session per candidate or patch verification.
export const judgeSessions = sqliteTable('judge_sessions', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  campaignId: text('campaign_id'),
  candidateId: text('candidate_id'),
  incidentId: text('incident_id'),
  findingId: text('finding_id'),
  purpose: text('purpose').notNull(),
  systemId: text('system_id').notNull(),
  verdict: text('verdict'),
  verdictDowngraded: integer('verdict_downgraded', { mode: 'boolean' }).notNull().default(false),
  reasoning: text('reasoning'),
  citedRequestIdsJson: text('cited_request_ids_json').notNull().default('[]'),
  factsJson: text('facts_json'),
  modelId: text('model_id'),
  transcriptJson: text('transcript_json'),
  startedAt: text('started_at').notNull(),
  finishedAt: text('finished_at'),
});

// §14.7 — every request a judge sends, recorded by the harness.
export const judgeRequests = sqliteTable('judge_requests', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  sessionId: text('session_id')
    .notNull()
    .references(() => judgeSessions.id, { onDelete: 'cascade' }),
  seq: integer('seq').notNull(),
  serviceId: text('service_id').notNull(),
  purpose: text('purpose').notNull(),
  requestJson: text('request_json').notNull(),
  responseJson: text('response_json').notNull(),
  recordedAt: text('recorded_at').notNull(),
});

// Append-only log replayed by campaignBlackboard.ts — see 0005_red_team_campaigns.sql.
export const campaignEvents = sqliteTable('campaign_events', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  campaignId: text('campaign_id')
    .notNull()
    .references(() => campaigns.id, { onDelete: 'cascade' }),
  authorAgent: text('author_agent').notNull(),
  kind: text('kind').notNull(),
  relatedPlaybookId: text('related_playbook_id'),
  payloadJson: text('payload_json').notNull(),
  createdAt: text('created_at').notNull(),
});

export const businessInvariants = sqliteTable('business_invariants', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  targetId: text('target_id').notNull(),
  statement: text('statement').notNull(),
  declaredBy: text('declared_by').notNull(),
  frozenCheckJson: text('frozen_check_json'),
  reviewedBy: text('reviewed_by'),
  reviewedAt: text('reviewed_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

/** Held-out variants from `variant-adversary` (design §9); read only by the Trust Gate (G3). */
export const adversaryVariants = sqliteTable('adversary_variants', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  incidentId: text('incident_id').notNull(),
  findingKey: text('finding_key').notNull(),
  scenarioJson: text('scenario_json').notNull(),
  createdByWorkerId: text('created_by_worker_id').notNull(),
  createdAt: text('created_at').notNull(),
});

/** Engineer verdicts on a confirmed finding (design §10.1); see 0007_finding_feedback.sql. */
export const findingFeedback = sqliteTable('finding_feedback', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  incidentId: text('incident_id').notNull(),
  verdict: text('verdict').notNull(),
  note: text('note'),
  duplicateOfIncidentId: text('duplicate_of_incident_id'),
  actorId: text('actor_id').notNull(),
  createdAt: text('created_at').notNull(),
});

export const skillVersions = sqliteTable('skill_versions', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  skillId: text('skill_id').notNull(),
  version: integer('version').notNull(),
  team: text('team').notNull(),
  body: text('body').notNull(),
  rationale: text('rationale').notNull(),
  proposedByAgent: text('proposed_by_agent').notNull(),
  triggerKind: text('trigger_kind').notNull(),
  triggerRef: text('trigger_ref').notNull(),
  targetId: text('target_id').notNull(),
  status: text('status').notNull(),
  reviewedBy: text('reviewed_by'),
  reviewedAt: text('reviewed_at'),
  createdAt: text('created_at').notNull(),
  // 0009: answer-key regression gate (design §10.2).
  regressionStatus: text('regression_status'),
  regressionJson: text('regression_json'),
  regressionCompletedAt: text('regression_completed_at'),
});

// 0009: engineer-reported missed bugs (design §10 row 1, §10.2 trigger 2).
export const missedBugReports = sqliteTable('missed_bug_reports', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  targetId: text('target_id').notNull(),
  reportedBy: text('reported_by').notNull(),
  title: text('title').notNull(),
  vulnClass: text('vuln_class').notNull(),
  route: text('route'),
  description: text('description').notNull(),
  createdAt: text('created_at').notNull(),
});

/** 0010: design §6 — the advisory chain's result per target and advisory (VEX statement). */
export const vexStatements = sqliteTable('vex_statements', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  targetId: text('target_id').notNull(),
  advisoryId: text('advisory_id').notNull(),
  aliasesJson: text('aliases_json').notNull(),
  package: text('package').notNull(),
  status: text('status').notNull(),
  evidenceJson: text('evidence_json').notNull(),
  campaignId: text('campaign_id'),
  incidentId: text('incident_id'),
  reviewedBy: text('reviewed_by'),
  reviewedAt: text('reviewed_at'),
  reviewNote: text('review_note'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

// Plan phase 6 — see 0014_engineer_in_loop.sql.
export const targetRulesOfEngagement = sqliteTable('target_rules_of_engagement', {
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  targetId: text('target_id').notNull(),
  rulesJson: text('rules_json').notNull(),
  updatedBy: text('updated_by').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const activationRequests = sqliteTable('activation_requests', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  subjectKind: text('subject_kind').notNull(),
  subjectId: text('subject_id').notNull(),
  proposedBy: text('proposed_by').notNull(),
  proposedByKind: text('proposed_by_kind').notNull(),
  status: text('status').notNull(),
  decidedBy: text('decided_by'),
  decisionNote: text('decision_note'),
  expiresAt: text('expires_at').notNull(),
  decidedAt: text('decided_at'),
  consumedAt: text('consumed_at'),
  createdAt: text('created_at').notNull(),
});

export const suppressionRules = sqliteTable('suppression_rules', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  targetId: text('target_id').notNull(),
  vulnClass: text('vuln_class').notNull(),
  method: text('method'),
  pathPattern: text('path_pattern'),
  reason: text('reason').notNull(),
  sourceIncidentId: text('source_incident_id'),
  proposedBy: text('proposed_by').notNull(),
  status: text('status').notNull(),
  createdAt: text('created_at').notNull(),
  activatedAt: text('activated_at'),
});

export const playbookVersions = sqliteTable('playbook_versions', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  playbookId: text('playbook_id').notNull(),
  version: integer('version').notNull(),
  markdown: text('markdown').notNull(),
  rationale: text('rationale').notNull(),
  proposedBy: text('proposed_by').notNull(),
  status: text('status').notNull(),
  createdAt: text('created_at').notNull(),
  activatedAt: text('activated_at'),
});
