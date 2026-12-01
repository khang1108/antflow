import { z } from 'zod';

const ISO_DATETIME_MESSAGE = 'must be a valid ISO-8601 datetime with timezone offset';
const SHA256_REGEX = /^[a-f0-9]{64}$/;
const GITHUB_REPO_REGEX = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;

const relativePathSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine(
    (value) => value.startsWith('/') && !value.startsWith('//') && !/^https?:/i.test(value),
    'must be a relative path starting with "/" (no external host or protocol)',
  );

export const advisoryEcosystemSchema = z.enum(['npm', 'pypi', 'maven', 'packagist']);
export type AdvisoryEcosystem = z.infer<typeof advisoryEcosystemSchema>;

export const vulnClassSchema = z.enum([
  'prototype_pollution',
  'rce',
  'ssrf',
  'path_traversal',
  'injection',
  'auth_bypass',
  'other',
]);
export type VulnClass = z.infer<typeof vulnClassSchema>;

export const advisorySeveritySchema = z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
export type AdvisorySeverity = z.infer<typeof advisorySeveritySchema>;

export const incidentSourceSchema = z.enum(['cve', 'audit', 'runtime']);
export type IncidentSource = z.infer<typeof incidentSourceSchema>;

export const incidentStatusSchema = z.enum([
  'received',
  'triaging',
  'not_affected',
  'not_reachable',
  'unsupported_runtime',
  'exploiting',
  'not_exploitable',
  'inconclusive',
  'contained_remediating',
  'rolling_out',
  'awaiting_approval',
  'pr_opened',
  'escalated',
  'resolved',
  'failed',
  'cancelled',
]);
export type IncidentStatus = z.infer<typeof incidentStatusSchema>;

export const findingStatusSchema = z.enum([
  'confirmed',
  'engaging',
  'verified',
  'rolling_out',
  'reverted',
  'published',
  'merged',
  'escalated',
  'rejected',
]);
export type FindingStatus = z.infer<typeof findingStatusSchema>;

/** Red <-> Blue rounds per engagement run (spec: <= 3, then `escalated`). */
export const ENGAGEMENT_ROUNDS_PER_RUN = 3;
/**
 * Each human re-run of an escalated finding grants one more run of ENGAGEMENT_ROUNDS_PER_RUN.
 * Ceiling across the first run and up to 3 re-runs; past it the finding stays with the human.
 */
export const MAX_ENGAGEMENT_ROUNDS_PER_FINDING = ENGAGEMENT_ROUNDS_PER_RUN * 4;

export const engagementRoundStatusSchema = z.enum([
  'blue_patching',
  'oracle_check',
  'red_reattack',
  'bypassed',
  'held',
  // Closed without a verdict: the engagement timed out or aborted mid-round.
  'abandoned',
]);
export type EngagementRoundStatus = z.infer<typeof engagementRoundStatusSchema>;

export const policyStatusSchema = z.enum(['active', 'expired', 'revoked']);
export type PolicyStatus = z.infer<typeof policyStatusSchema>;

export const publishModeSchema = z.enum(['auto_policy', 'human_approval', 'patch_export']);
export type PublishMode = z.infer<typeof publishModeSchema>;

export const notificationEventKindSchema = z.enum([
  'exploit_confirmed',
  'containment_activated',
  'containment_expiring',
  'containment_expired',
  'hunt_hit_before_disclosure',
  'escalated',
  'pr_opened',
  'awaiting_approval',
  'resolved',
  'failed',
  'rollout_started',
  'rollout_passed',
  'rollout_rolled_back',
]);
export type NotificationEventKind = z.infer<typeof notificationEventKindSchema>;

export const notificationChannelKindSchema = z.enum([
  'in_app',
  'slack',
  'teams',
  'jira',
  'github',
]);
export type NotificationChannelKind = z.infer<typeof notificationChannelKindSchema>;

export const notificationStatusSchema = z.enum(['pending', 'sent', 'failed']);
export type NotificationStatus = z.infer<typeof notificationStatusSchema>;

export const impactCheckOpSchema = z.enum([
  'eq',
  'neq',
  'gt',
  'gte',
  'lt',
  'lte',
  'empty',
  'not_empty',
  'contains',
]);
export type ImpactCheckOp = z.infer<typeof impactCheckOpSchema>;

export const impactCheckProbeSchema = z.object({
  method: z.literal('GET'),
  path: relativePathSchema,
  jsonPath: z.string().trim().min(1).max(200),
  op: impactCheckOpSchema,
  value: z.unknown(),
});
export type ImpactCheckProbe = z.infer<typeof impactCheckProbeSchema>;

/** Max scenario requests; a response probe can only point inside this range. */
export const MAX_SCENARIO_REQUESTS = 20;
/** Credential-acquisition steps (principal recipes) a scenario may replay before it runs. */
export const MAX_SETUP_REQUESTS = 24;
/** Max parallel copies of one scenario request (race conditions). */
export const MAX_REQUEST_CONCURRENCY = 8;

const LOWERCASE_HEADER_REGEX = /^[a-z0-9!#$%&'*+.^_`|~-]+$/;
const EXTRACT_VAR_NAME_REGEX = /^[A-Za-z_][A-Za-z0-9_]{0,40}$/;

/**
 * Read-only check on a response the scenario already received (status, header, latency, and/or JSON value).
 * Before the scenario runs there is no response, so a response probe is always false then.
 * `minMatches` counts parallel copies of a `concurrency` request (e.g. 2 = "both got a 200").
 * Optional fields carry NO `.default(...)` so pre-existing frozen specs hash identically.
 */
export const responseProbeSchema = z
  .object({
    requestIndex: z.number().int().min(0).max(MAX_SCENARIO_REQUESTS - 1),
    status: z.number().int().min(100).max(599).optional(),
    jsonPath: z.string().trim().min(1).max(200).optional(),
    op: impactCheckOpSchema.optional(),
    value: z.unknown().optional(),
    minMatches: z.number().int().min(1).max(MAX_REQUEST_CONCURRENCY).optional(),
    header: z
      .string()
      .min(1)
      .max(100)
      .regex(LOWERCASE_HEADER_REGEX, 'header must be a lowercase HTTP header name')
      .optional(),
    maxDurationMs: z.number().int().min(1).max(30_000).optional(),
  })
  .refine(
    (probe) =>
      probe.status !== undefined ||
      probe.maxDurationMs !== undefined ||
      (probe.jsonPath !== undefined && probe.op !== undefined) ||
      (probe.header !== undefined && probe.op !== undefined),
    {
      message: 'a response probe needs a status, maxDurationMs, or a jsonPath/header with an op',
    },
  )
  .refine((probe) => !(probe.jsonPath !== undefined && probe.header !== undefined), {
    message: 'jsonPath and header cannot both be set on the same response probe',
  })
  .refine((probe) => (probe.jsonPath !== undefined || probe.header !== undefined) === (probe.op !== undefined), {
    message: 'op must be given together with jsonPath or header',
  });
export type ResponseProbe = z.infer<typeof responseProbeSchema>;

// Optional fields carry no default: a spec frozen before they existed must canonicalize (and hash)
// exactly as it did then.
export const impactCheckSpecSchema = z
  .object({
    probes: z.array(impactCheckProbeSchema).max(20),
    responseProbes: z.array(responseProbeSchema).min(1).max(10).optional(),
    combinator: z.enum(['all', 'any']).default('all'),
  })
  .refine((spec) => spec.probes.length > 0 || (spec.responseProbes?.length ?? 0) > 0, {
    message: 'an impact check needs at least one GET probe or response probe',
  });
export type ImpactCheckSpec = z.infer<typeof impactCheckSpecSchema>;

export const variantHttpMethodSchema = z.enum([
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
]);
export type VariantHttpMethod = z.infer<typeof variantHttpMethodSchema>;

export const variantRequestSchema = z.object({
  method: variantHttpMethodSchema,
  path: relativePathSchema,
  headers: z.record(z.string(), z.string()).optional(),
  query: z.record(z.string(), z.string()).optional(),
  body: z.unknown().optional(),
  /** Fire this many identical copies in parallel (race conditions); omitted = 1. */
  concurrency: z.number().int().min(1).max(MAX_REQUEST_CONCURRENCY).optional(),
  /**
   * Fire the `concurrency` copies one after another instead of in parallel. Only the Arbiter's
   * sequential-replay control sets this: same copies, same response indices, no overlap.
   */
  sequential: z.boolean().optional(),
  extract: z
    .record(
      z.string().regex(EXTRACT_VAR_NAME_REGEX, 'extract variable name must match ^[A-Za-z_][A-Za-z0-9_]{0,40}$'),
      z.object({
        from: z.enum(['body', 'header', 'status']),
        path: z.string().trim().min(1).max(200).optional(),
      }),
    )
    .refine(
      (record) => Object.keys(record).length <= 10 && Object.keys(record).every((k) => EXTRACT_VAR_NAME_REGEX.test(k)),
      'extract may define at most 10 validly named variables',
    )
    .optional(),
  parallelGroup: z.string().trim().min(1).max(60).optional(),
  /**
   * Design §14.6: the system member (targetId) this request goes to. Omitted = the scenario's
   * entry service. Only a system instance can route it; elsewhere it must name that one member.
   */
  service: z.string().trim().regex(/^[a-z0-9-]{1,80}$/, 'service must be a member targetId').optional(),
});
export type VariantRequest = z.infer<typeof variantRequestSchema>;

export const variantScenarioSchema = z.object({
  id: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(500),
  requests: z.array(variantRequestSchema).min(1).max(MAX_SCENARIO_REQUESTS),
  /**
   * Principal-recipe steps (login, token exchange) the harness resolved for this scenario. They run
   * on every boot before the clean measurement, so app-minted credentials are valid on that
   * instance; their responses are never returned. Never authored by an agent directly.
   */
  setup: z.array(variantRequestSchema).max(MAX_SETUP_REQUESTS).optional(),
});
export type VariantScenario = z.infer<typeof variantScenarioSchema>;

/** A scenario that demonstrably flipped the frozen impact check; replayed against Blue's patches. */
export const winningExploitSchema = z.object({
  findingId: z.string().trim().min(1),
  /** 0 = Red's first exploit; 1+ = a winning variant from that Red/Blue round. */
  round: z.number().int().min(0).max(MAX_ENGAGEMENT_ROUNDS_PER_FINDING),
  exploit: variantScenarioSchema,
});
export type WinningExploit = z.infer<typeof winningExploitSchema>;

export const advisoryDigestSchema = z.object({
  advisoryId: z.string().trim().min(1).max(120),
  aliases: z.array(z.string().trim().min(1).max(120)),
  ecosystem: advisoryEcosystemSchema,
  package: z.string().trim().min(1).max(200),
  affectedRanges: z.array(z.string().trim().min(1).max(200)).min(1),
  fixedVersions: z.array(z.string().trim().min(1).max(100)),
  vulnerableSymbols: z.array(z.string().trim().min(1).max(200)),
  symbolsVerified: z.boolean(),
  vulnClass: vulnClassSchema,
  severity: advisorySeveritySchema,
  cvss: z.number().min(0).max(10).optional(),
  publishedAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }),
  summary: z.string().trim().max(2000),
});
export type AdvisoryDigest = z.infer<typeof advisoryDigestSchema>;

export const reachablePathSchema = z.object({
  entrypoint: z.string().trim().min(1),
  guards: z.array(z.string()),
  callSite: z.string().trim().min(1),
  filesInPath: z.array(z.string().trim().min(1)),
});
export type ReachablePath = z.infer<typeof reachablePathSchema>;

/**
 * A code-level finding hypothesis (Recon for Flow B, Triage for Flow C) that enters the exploit
 * step in place of an advisory digest. It names no package: none was involved.
 */
export const auditHypothesisSchema = z.object({
  id: z.string().trim().min(1).max(120),
  origin: z.enum(['recon', 'triage', 'campaign']),
  title: z.string().trim().min(1).max(240),
  cweId: z.string().trim().min(1).max(40),
  severity: advisorySeveritySchema,
  attackVector: z.string().trim().min(1).max(2000),
  affectedFiles: z.array(z.string().trim().min(1).max(500)).min(1).max(20),
  entrypoints: z
    .array(
      z.object({
        kind: z.enum(['http_route', 'bridge_handler', 'cli_job', 'ai_tool']),
        methodOrAction: z.string().trim().min(1).max(200),
        location: z.string().trim().min(1).max(500),
      }),
    )
    .max(20)
    .default([]),
  tt77ControlRef: z.string().trim().min(1).max(120).optional(),
});
export type AuditHypothesis = z.infer<typeof auditHypothesisSchema>;

export const exposureReportSchema = z.object({
  incidentId: z.string().trim().min(1),
  targetId: z.string().trim().min(1),
  /** The advisory package that matched; absent on reports written before multi-package OSV. */
  package: z.string().trim().min(1).max(214).optional(),
  resolvedVersion: z.string().trim().min(1),
  lockfilePath: z.string().trim().min(1),
  reachablePaths: z.array(reachablePathSchema),
  businessFunctions: z.array(z.string().trim().min(1)),
  exposureSince: z
    .string()
    .datetime({ offset: true, message: ISO_DATETIME_MESSAGE })
    .optional(),
});
export type ExposureReport = z.infer<typeof exposureReportSchema>;

export const frozenImpactOracleSchema = z.object({
  findingId: z.string().trim().min(1),
  script: z.string().min(1),
  scriptSha256: z.string().regex(SHA256_REGEX, 'scriptSha256 must be a 64-char hex SHA-256'),
  cleanResult: z.literal(false),
  exploitedResult: z.literal(true),
  frozenAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }),
});
export type FrozenImpactOracle = z.infer<typeof frozenImpactOracleSchema>;

export const remediationPlanSchema = z.object({
  findingId: z.string().trim().min(1),
  round: z.number().int().min(1).max(MAX_ENGAGEMENT_ROUNDS_PER_FINDING),
  strategy: z.enum(['dependency_upgrade', 'code_mitigation', 'both']),
  targetVersion: z.string().trim().min(1).optional(),
  filesToChange: z.array(z.string().trim().min(1)),
  risks: z.array(z.string().trim().min(1)),
  /** New test from `regression-writer` that encodes the PoC and the control; kept only if testCommand passes with the fix and fails without it. */
  regressionTest: z
    .object({
      path: z.string().trim().min(1),
      coversExploit: z.string().trim().min(1),
      coversControl: z.string().trim().min(1),
      /** Harness-verified: testCommand fails with the fix reverted to the base branch. */
      failsOnUnpatched: z.literal(true),
    })
    .optional(),
});
export type RemediationPlan = z.infer<typeof remediationPlanSchema>;

export const engagementRoundSchema = z.object({
  findingId: z.string().trim().min(1),
  round: z.number().int().min(1).max(MAX_ENGAGEMENT_ROUNDS_PER_FINDING),
  status: engagementRoundStatusSchema,
  patchDiffSha256: z
    .string()
    .regex(SHA256_REGEX, 'patchDiffSha256 must be a 64-char hex SHA-256')
    .optional(),
  phase1Passed: z.boolean().optional(),
  variantsTried: z.number().int().nonnegative(),
  winningVariantIds: z.array(z.string().trim().min(1)),
});
export type EngagementRound = z.infer<typeof engagementRoundSchema>;

export const finalVerificationSchema = z.object({
  findingId: z.string().trim().min(1),
  diffSha256: z.string().regex(SHA256_REGEX, 'diffSha256 must be a 64-char hex SHA-256'),
  hiddenVariantsTried: z.number().int().positive(),
  hiddenVariantsWon: z.literal(0),
  testCommandPassed: z.literal(true),
  existingTestsUnmodified: z.literal(true),
});
export type FinalVerification = z.infer<typeof finalVerificationSchema>;

export const containmentModeSchema = z.enum(['none', 'active', 'lifted', 'expired']);
export type ContainmentMode = z.infer<typeof containmentModeSchema>;

export const incidentSummarySchema = z.object({
  id: z.string().trim().min(1),
  orgId: z.string().trim().min(1),
  source: incidentSourceSchema,
  targetId: z.string().trim().min(1),
  advisoryId: z.string().trim().min(1).nullable(),
  assignmentId: z.string().trim().min(1),
  sessionId: z.string().trim().min(1),
  accountableHumanId: z.string().trim().min(1),
  status: incidentStatusSchema,
  severity: advisorySeveritySchema.nullable(),
  title: z.string().trim().min(1).max(240),
  containmentMode: containmentModeSchema.default('none'),
  findingsCount: z.number().int().nonnegative().default(0),
  openedAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }),
  updatedAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }),
  closedAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }).nullable(),
});
export type IncidentSummary = z.infer<typeof incidentSummarySchema>;

// Trust Gate (spec v6.0 §3.6); declared before the finding detail that embeds the latest report.
/** G1 original exploit, G2 public variants, G3 held-out variants, G4 tests, G5 app health, G6 diff scope, G7 integrity. */
export const trustGateIdSchema = z.enum(['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7']);
export type TrustGateId = z.infer<typeof trustGateIdSchema>;

export const trustGateResultSchema = z.object({
  id: trustGateIdSchema,
  passed: z.boolean(),
  detail: z.string().max(500),
});
export type TrustGateResult = z.infer<typeof trustGateResultSchema>;

/** Deterministic classification of a verified diff; never taken from Blue's self-reported changeKind. */
export const changeClassSchema = z.enum(['stateless', 'stateful']);
export type ChangeClass = z.infer<typeof changeClassSchema>;

export const autonomyLevelSchema = z.union([z.literal(2), z.literal(3)]);
export type AutonomyLevel = z.infer<typeof autonomyLevelSchema>;

export const trustVerdictSchema = z.enum(['verified', 'failed']);
export type TrustVerdict = z.infer<typeof trustVerdictSchema>;

export const advisoryReviewArtifactSchema = z.object({
  workerId: z.string().trim().min(1),
  workerDisplayName: z.string().trim().min(1),
  focusPolicyRef: z.string().trim().min(1),
  verdict: z.enum(['PASS_ADVISORY', 'WARN_NEEDS_ATTENTION', 'BLOCK_RECOMMENDED']),
  findings: z.array(
    z.object({
      ruleRef: z.string().trim().min(1),
      severity: z.enum(['INFO', 'MEDIUM', 'HIGH', 'CRITICAL']),
      rationale: z.string().trim().min(1),
      recommendedAction: z.string().trim().min(1),
    }),
  ),
  summaryMarkdown: z.string(),
});
export type AdvisoryReviewArtifact = z.infer<typeof advisoryReviewArtifactSchema>;

/**
 * Gates always report; the change class and autonomy fields are null until the ChangeClassifier
 * runs. A failed report is still classified (for the UI) but its autonomy level is always 3.
 */
export const trustReportSchema = z.object({
  incidentId: z.string().trim().min(1),
  findingId: z.string().trim().min(1),
  diffSha256: z.string().regex(SHA256_REGEX, 'diffSha256 must be a 64-char hex SHA-256'),
  verdict: trustVerdictSchema,
  gates: z.array(trustGateResultSchema).max(7),
  changeClass: changeClassSchema.nullable().default(null),
  changeClassReasons: z.array(z.string()).default([]),
  autonomyLevel: autonomyLevelSchema.nullable().default(null),
  autonomyReason: z.string().nullable().default(null),
  /** E.g. Blue's declared changeKind disagrees with the deterministic classification. */
  warnings: z.array(z.string()).default([]),
  /** Security Gatekeeper's advisory review of a verified patch; it can only lower autonomy. */
  advisoryReview: advisoryReviewArtifactSchema.nullable().default(null),
  createdAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }),
});
export type TrustReport = z.infer<typeof trustReportSchema>;

export const incidentFindingDetailSchema = z.object({
  id: z.string().trim().min(1),
  incidentId: z.string().trim().min(1),
  findingKey: z.string().trim().min(1),
  title: z.string().trim().min(1),
  vulnClass: vulnClassSchema,
  severity: advisorySeveritySchema,
  status: findingStatusSchema,
  branchName: z.string().trim().min(1).nullable(),
  diffSha256: z.string().regex(SHA256_REGEX).nullable(),
  prNumber: z.number().int().positive().nullable(),
  prUrl: z.string().url().nullable(),
  publishMode: publishModeSchema.nullable(),
  policyId: z.string().trim().min(1).nullable(),
  approvalRequestId: z.string().trim().min(1).nullable(),
  oracle: frozenImpactOracleSchema.nullable(),
  remediationPlans: z.array(remediationPlanSchema).default([]),
  rounds: z.array(engagementRoundSchema).default([]),
  finalVerification: finalVerificationSchema.nullable(),
  /** Latest Trust Report for this finding (null until the Trust Gate ran). */
  trustReport: trustReportSchema.nullable().default(null),
  createdAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }),
  updatedAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }),
});
export type IncidentFindingDetail = z.infer<typeof incidentFindingDetailSchema>;

export const incidentDetailSchema = z.object({
  incident: incidentSummarySchema,
  cveBlock: z.object({
    digest: advisoryDigestSchema.nullable(),
    containment: z.object({
      mode: containmentModeSchema,
      note: z.string().nullable(),
      expiresAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }).nullable(),
    }),
  }),
  impactBlock: z.object({
    exposure: exposureReportSchema.nullable(),
    /** Present for `audit` / `runtime` incidents instead of an advisory digest. */
    hypothesis: auditHypothesisSchema.nullable().default(null),
    huntSummary: z.object({
      status: z.enum(['not_run', 'clean', 'hits_found']),
      matchCount: z.number().int().nonnegative(),
      firstSeenAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }).nullable(),
      lastSeenAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }).nullable(),
    }),
    tt77SeverityRef: z.string().nullable(),
  }),
  evidenceBlock: z.object({
    oracles: z.array(frozenImpactOracleSchema),
    exploitSummaries: z.array(
      z.object({
        findingId: z.string().trim().min(1),
        summary: z.string(),
        requestPreview: z.string().optional(),
        responsePreview: z.string().optional(),
      }),
    ),
    reachablePaths: z.array(reachablePathSchema),
  }),
  remediationBlock: z.object({
    findings: z.array(incidentFindingDetailSchema),
  }),
});
export type IncidentDetail = z.infer<typeof incidentDetailSchema>;

export const canaryThresholdsSchema = z.object({
  /** candidate 5xx may exceed stable by at most this many percentage points. */
  max5xxDeltaPct: z.number().min(0).max(100),
  /** p95 violation needs both ratio > maxP95Ratio and an absolute increase >= minP95DeltaMs. */
  maxP95Ratio: z.number().min(1).max(100),
  minP95DeltaMs: z.number().min(0).max(60_000),
  maxBusinessSuccessDropPct: z.number().min(0).max(100),
});
export type CanaryThresholds = z.infer<typeof canaryThresholdsSchema>;

export const canaryConfigSchema = z
  .object({
    steps: z.array(z.number().int().min(1).max(100)).min(1).max(10),
    holdSeconds: z.number().int().min(10).max(86_400),
    minRequestsPerStep: z.number().int().min(1).max(1_000_000),
    maxStepSeconds: z.number().int().min(10).max(86_400),
    thresholds: canaryThresholdsSchema,
  })
  .refine((c) => c.steps.every((w, i) => i === 0 || w > c.steps[i - 1]!), 'canary steps must strictly increase')
  .refine((c) => c.steps[c.steps.length - 1] === 100, 'the last canary step must be 100')
  .refine((c) => c.maxStepSeconds >= c.holdSeconds, 'maxStepSeconds must be >= holdSeconds');
export type CanaryConfig = z.infer<typeof canaryConfigSchema>;

/** Demo defaults from spec §3.8; production policies should use minutes-to-hours per step. */
export const DEFAULT_CANARY_CONFIG: CanaryConfig = {
  steps: [5, 25, 50, 100],
  holdSeconds: 30,
  minRequestsPerStep: 200,
  maxStepSeconds: 120,
  thresholds: { max5xxDeltaPct: 1, maxP95Ratio: 1.5, minP95DeltaMs: 50, maxBusinessSuccessDropPct: 2 },
};

/** Level-1 actions a policy pre-authorizes; anything not listed needs an ApprovalRequest. */
export const containmentActionKindSchema = z.enum(['block_signature']);
export type ContainmentActionKind = z.infer<typeof containmentActionKindSchema>;

/**
 * Remediation policy extended into the spec v6 Autonomy Policy (one per target): the Draft-PR
 * scope it always had, plus the level-2 canary config and the pre-authorized containment playbook.
 * Defaults keep pre-P3 rows valid and fail closed (level 2 off, no containment actions).
 */
export const remediationPolicySchema = z.object({
  id: z.string().trim().min(1),
  orgId: z.string().trim().min(1),
  targetId: z.string().trim().min(1),
  githubRepo: z.string().trim().regex(GITHUB_REPO_REGEX, 'must be in owner/repo format'),
  allowedAction: z.literal('open_draft_pr'),
  branchPrefix: z.literal('antflow/fix-'),
  requiredChecks: z
    .array(z.string().trim().min(1))
    .default(['phase1_oracle', 'engagement_held', 'held_out_variants']),
  status: policyStatusSchema,
  signedBy: z.string().trim().min(1),
  signedAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }),
  expiresAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }),
  revokedAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }).nullable(),
  revokedBy: z.string().trim().min(1).nullable(),
  level2Enabled: z.boolean().default(false),
  /** Globs added on top of the classifier's built-in protected paths; a match forces level 3. */
  protectedPaths: z.array(z.string().trim().min(1).max(300)).max(100).default([]),
  canary: canaryConfigSchema.default(DEFAULT_CANARY_CONFIG),
});
export type RemediationPolicy = z.infer<typeof remediationPolicySchema>;
export type AutonomyPolicy = RemediationPolicy;

export const notificationSchema = z.object({
  id: z.string().trim().min(1),
  orgId: z.string().trim().min(1),
  incidentId: z.string().trim().min(1),
  eventKind: notificationEventKindSchema,
  channelId: z.string().trim().min(1),
  channelKind: notificationChannelKindSchema,
  severity: advisorySeveritySchema,
  title: z.string().trim().min(1).max(200),
  summary: z.string().trim().min(1).max(1000),
  deepLink: z.string().trim().min(1).max(300),
  status: notificationStatusSchema,
  attempts: z.number().int().nonnegative(),
  lastError: z.string().nullable(),
  readAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }).nullable(),
  createdAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }),
  sentAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }).nullable(),
});
export type Notification = z.infer<typeof notificationSchema>;

// ---------------------------------------------------------------------------
// P2: Trust Gate, change classification, cost and Bad Patch Bench (spec v6.0 §3.6, §3.7, §6.5)
// ---------------------------------------------------------------------------

export const costRecordSchema = z.object({
  incidentId: z.string().trim().min(1),
  role: z.string().trim().min(1),
  modelId: z.string().trim().min(1),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  estimatedUsd: z.number().nonnegative(),
  sandboxRuns: z.number().int().nonnegative(),
  sandboxMs: z.number().int().nonnegative(),
  recordedAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }),
});
export type CostRecord = z.infer<typeof costRecordSchema>;

export const benchPatchKindSchema = z.enum(['bad', 'good']);
export type BenchPatchKind = z.infer<typeof benchPatchKindSchema>;

/** One pre-written patch graded by the gate. `bad` should be caught, `good` should pass. */
export const benchPatchResultSchema = z.object({
  patchId: z.string().trim().min(1).max(120),
  label: z.string().trim().min(1).max(300),
  kind: benchPatchKindSchema,
  /** Gates the bench author expects to catch a bad patch; empty for good patches. */
  expectedGates: z.array(trustGateIdSchema),
  /** Gates that actually failed for this patch under the configuration. */
  caughtBy: z.array(trustGateIdSchema),
  /** caught = bad rejected; missed = bad accepted; accepted = good accepted; false_reject = good rejected. */
  outcome: z.enum(['caught', 'missed', 'accepted', 'false_reject']),
});
export type BenchPatchResult = z.infer<typeof benchPatchResultSchema>;

/** Totals for one grading configuration (full Trust Gate, or the agent self-check baseline G1 + G4). */
export const benchSummarySchema = z.object({
  badCaught: z.number().int().nonnegative(),
  badTotal: z.number().int().nonnegative(),
  /** Per gate: how many bad patches that gate rejected. */
  caughtByGate: z.partialRecord(trustGateIdSchema, z.number().int().nonnegative()),
  /** Bad patches that passed the configuration; surfaced, never swallowed. */
  missedPatchIds: z.array(z.string()),
  goodTotal: z.number().int().nonnegative(),
  /** Correct patches the configuration wrongly rejected. */
  falseRejects: z.number().int().nonnegative(),
  falseRejectPatchIds: z.array(z.string()),
});
export type BenchSummary = z.infer<typeof benchSummarySchema>;

export const benchRunSchema = z.object({
  id: z.string().trim().min(1),
  targetId: z.string().trim().min(1),
  gate: benchSummarySchema,
  /** Agent self-check baseline: only G1 (original exploit blocked) and G4 (tests pass). */
  baseline: benchSummarySchema,
  results: z.array(
    z.object({
      gate: benchPatchResultSchema,
      baseline: benchPatchResultSchema,
    }),
  ),
  startedAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }),
  completedAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }),
});
export type BenchRun = z.infer<typeof benchRunSchema>;

// ---------------------------------------------------------------------------
// P3: Shield Gateway, containment, canary rollout and incident metrics (spec v6.0 §3.4, §3.8, §6.5, §9.3)
// ---------------------------------------------------------------------------

const isoDatetime = () => z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE });

export const deploymentVariantSchema = z.enum(['stable', 'candidate']);
export type DeploymentVariant = z.infer<typeof deploymentVariantSchema>;

/** Gateway sliding-window metrics for one variant; internal probe requests are excluded. */
export const variantMetricsSchema = z.object({
  requests: z.number().int().nonnegative(),
  err5xxPct: z.number().min(0).max(100),
  p95Ms: z.number().nonnegative(),
  /** 2xx share over the manifest's businessRoutes; 100 when there were no business requests. */
  businessSuccessPct: z.number().min(0).max(100),
  businessRequests: z.number().int().nonnegative(),
});
export type VariantMetrics = z.infer<typeof variantMetricsSchema>;

export const rolloutStatusSchema = z.enum([
  'pending',
  'starting',
  'canary',
  'passed',
  'rolled_back',
  'aborted',
]);
export type RolloutStatus = z.infer<typeof rolloutStatusSchema>;

export const rolloutStepVerdictSchema = z.enum(['pending', 'pass', 'violation']);
export type RolloutStepVerdict = z.infer<typeof rolloutStepVerdictSchema>;

export const rolloutStepSchema = z.object({
  index: z.number().int().nonnegative(),
  weightPct: z.number().int().min(0).max(100),
  startedAt: isoDatetime(),
  endedAt: isoDatetime().nullable(),
  stable: variantMetricsSchema.nullable(),
  candidate: variantMetricsSchema.nullable(),
  invariantsPassed: z.boolean().nullable(),
  exploitReplayBlocked: z.boolean().nullable(),
  verdict: rolloutStepVerdictSchema,
  /** Which signal violated (hard or statistical); null unless verdict = violation. */
  violation: z.string().max(500).nullable(),
});
export type RolloutStep = z.infer<typeof rolloutStepSchema>;

export const rolloutSchema = z.object({
  id: z.string().trim().min(1),
  orgId: z.string().trim().min(1),
  incidentId: z.string().trim().min(1),
  findingId: z.string().trim().min(1),
  targetId: z.string().trim().min(1),
  policyId: z.string().trim().min(1),
  commitSha: z.string().regex(/^[a-f0-9]{40}$/, 'commitSha must be a 40-char hex git SHA'),
  diffSha256: z.string().regex(SHA256_REGEX, 'diffSha256 must be a 64-char hex SHA-256'),
  status: rolloutStatusSchema,
  /** Index into canary.steps; null before the first step starts. */
  currentStep: z.number().int().nonnegative().nullable(),
  canary: canaryConfigSchema,
  steps: z.array(rolloutStepSchema),
  rollbackReason: z.string().max(500).nullable(),
  rollbackLatencyMs: z.number().int().nonnegative().nullable(),
  /** Candidate requests served before the rollback took effect (M6). */
  candidateRequestsBeforeRollback: z.number().int().nonnegative().nullable(),
  /** Every staging canary step passed; the result is evidence on the Draft PR. */
  passedAt: isoDatetime().nullable(),
  startedAt: isoDatetime(),
  endedAt: isoDatetime().nullable(),
  startedBy: z.string().trim().min(1),
});
export type Rollout = z.infer<typeof rolloutSchema>;

export const gatewayRuleMatcherSchema = z.object({
  location: z.enum(['body', 'query', 'header', 'path']),
  /** Case-insensitive regex source, matched against the decoded location; bounded to limit ReDoS. */
  pattern: z.string().min(1).max(200),
});
export type GatewayRuleMatcher = z.infer<typeof gatewayRuleMatcherSchema>;

/** Deterministic block rule derived from a confirmed exploit (no LLM). */
export const gatewayRuleSchema = z.object({
  id: z.string().trim().min(1).max(120),
  kind: containmentActionKindSchema,
  method: variantHttpMethodSchema.nullable(),
  path: relativePathSchema,
  /** The request is blocked when method/path match and ANY matcher matches. */
  matchers: z.array(gatewayRuleMatcherSchema).min(1).max(20),
  description: z.string().trim().min(1).max(500),
});
export type GatewayRule = z.infer<typeof gatewayRuleSchema>;

export const containmentActionStatusSchema = z.enum(['pending_approval', 'active', 'lifted', 'expired']);
export type ContainmentActionStatus = z.infer<typeof containmentActionStatusSchema>;

export const containmentRenewalInputSchema = z.object({
  expectedExpiresAt: isoDatetime(),
  expiresAt: isoDatetime(),
  reason: z.string().trim().min(1).max(500),
}).strict();
export const containmentDeploymentInputSchema = z.object({
  environment: z.string().trim().min(1).max(100),
  revision: z.string().trim().min(1).max(200),
  evidence: z.string().trim().min(1).max(1000),
  note: z.string().trim().max(500).default(''),
}).strict();
export const containmentDeploymentSchema = z.object({
  environment: z.string().trim().min(1).max(100),
  revision: z.string().trim().min(1).max(200),
  evidence: z.string().trim().min(1).max(1000),
  note: z.string().max(500),
  confirmedBy: z.string().min(1),
  confirmedAt: isoDatetime(),
});
export const containmentHistoryEntrySchema = z.object({
  kind: z.enum(['activated', 'rejected', 'renewed', 'deployment_confirmed', 'lifted', 'expired']),
  at: isoDatetime(),
  actorId: z.string().min(1),
  note: z.string().max(1500),
});
/**
 * Containment Officer's advisory review of a proposed rule (spec D5). Attached beside the action;
 * it can never change the rule or the action's status — the human still decides.
 */
export const containmentReviewSchema = z.object({
  /** Share of recent legitimate requests the rule would have blocked (deterministic replay). */
  falsePositiveRate: z.number().min(0).max(1),
  sampledLegitRequests: z.number().int().nonnegative(),
  matchedLegitRequests: z.number().int().nonnegative(),
  /** Short LLM explanation of business impact; null when the model was unavailable. */
  rationale: z.string().max(1200).nullable(),
  reviewedBy: z.string().min(1).nullable(),
  reviewedAt: isoDatetime(),
});
export type ContainmentReview = z.infer<typeof containmentReviewSchema>;

export const containmentActionSchema = z.object({
  id: z.string().trim().min(1),
  orgId: z.string().trim().min(1),
  incidentId: z.string().trim().min(1),
  targetId: z.string().trim().min(1),
  kind: containmentActionKindSchema,
  status: containmentActionStatusSchema,
  rule: gatewayRuleSchema,
  policyId: z.string().trim().min(1).nullable(),
  approvalRequestId: z.string().trim().min(1).nullable(),
  activatedAt: isoDatetime().nullable(),
  expiresAt: isoDatetime(),
  liftedAt: isoDatetime().nullable(),
  liftedBy: z.string().trim().min(1).nullable(),
  liftReason: z.string().max(500).nullable(),
  deployment: containmentDeploymentSchema.nullable().default(null),
  history: z.array(containmentHistoryEntrySchema).default([]),
  review: containmentReviewSchema.nullable().default(null),
  createdAt: isoDatetime(),
});
export type ContainmentAction = z.infer<typeof containmentActionSchema>;

export const detectionRuleSchema = z.object({
  id: z.string().trim().min(1),
  orgId: z.string().trim().min(1),
  incidentId: z.string().trim().min(1),
  targetId: z.string().trim().min(1),
  rule: gatewayRuleSchema,
  hits: z.number().int().nonnegative(),
  lastHitAt: isoDatetime().nullable(),
  createdAt: isoDatetime(),
});
export type DetectionRule = z.infer<typeof detectionRuleSchema>;

/** Display-only traffic tag from the demo generator; never used for block or rollback decisions. */
export const demoActorSchema = z.enum(['legit', 'attacker']);
export type DemoActor = z.infer<typeof demoActorSchema>;

export const trafficEventSchema = z.object({
  id: z.string().trim().min(1),
  orgId: z.string().trim().min(1),
  targetId: z.string().trim().min(1),
  variant: deploymentVariantSchema.nullable(),
  method: z.string().max(10),
  /** PII-masked path (no query string). */
  path: z.string().max(500),
  status: z.number().int().min(0).max(999),
  latencyMs: z.number().int().nonnegative(),
  blockedByRuleId: z.string().nullable(),
  demoActor: demoActorSchema.nullable(),
  /** Attacker request that actually changed state (demo generator self-check); null if unknown. */
  attackSucceeded: z.boolean().nullable(),
  occurredAt: isoDatetime(),
});
export type TrafficEvent = z.infer<typeof trafficEventSchema>;

const ratioSchema = z.object({
  numerator: z.number().int().nonnegative(),
  denominator: z.number().int().nonnegative(),
  /** null when denominator is 0 (no data, never a fake 0%). */
  pct: z.number().min(0).max(100).nullable(),
});

/** Demo metrics measured from real events (spec §9.3); null = not reached / no data yet. */
export const incidentMetricsSchema = z.object({
  incidentId: z.string().trim().min(1),
  m1: z.object({
    openedAt: isoDatetime(),
    containedAt: isoDatetime().nullable(),
    verifiedFixAt: isoDatetime().nullable(),
    protectedAt: isoDatetime().nullable(),
    toContainmentMs: z.number().int().nonnegative().nullable(),
    toVerifiedFixMs: z.number().int().nonnegative().nullable(),
    toProtectedMs: z.number().int().nonnegative().nullable(),
  }),
  m2: z.object({
    attackerSuccessBefore: ratioSchema,
    attackerSuccessAfterContainment: ratioSchema,
    attackerSuccessAfterRollback: ratioSchema,
  }),
  m3: z.object({ legitBlocked: ratioSchema }),
  m6: z.object({
    rollbackLatencyMs: z.number().int().nonnegative().nullable(),
    candidateRequestsBeforeRollback: z.number().int().nonnegative().nullable(),
  }),
});
export type IncidentMetrics = z.infer<typeof incidentMetricsSchema>;
