import { z } from 'zod';
import { impactCheckProbeSchema, publishModeSchema } from './incident';

export const auditScopeSchema = z.enum(['full_service', 'diff_scoped']);
export type AuditScope = z.infer<typeof auditScopeSchema>;

export const targetLanguageSchema = z.enum(['node_ts', 'python', 'other']);
export type TargetLanguage = z.infer<typeof targetLanguageSchema>;

export const channelProtocolSchema = z.enum([
  'http',
  'kafka',
  'mq',
  'grpc',
  'redis',
  'shared_db',
]);
export type ChannelProtocol = z.infer<typeof channelProtocolSchema>;

export const topologyChannelSchema = z.object({
  protocol: channelProtocolSchema,
  name: z.string().trim().min(1),
  envVar: z.string().trim().min(1).optional(),
  targetServiceId: z.string().trim().min(1).optional(),
});
export type TopologyChannel = z.infer<typeof topologyChannelSchema>;

export const prModeSchema = z.enum([
  'github_sandbox_draft_pr',
  'read_only_patch_export',
  'github_not_connected',
]);
export type PrMode = z.infer<typeof prModeSchema>;

export const honestSessionStatusSchema = z.enum([
  'queued',
  'running',
  'awaiting_approval',
  'completed',
  'not_connected',
  'read_only_target',
  'UNSUPPORTED_RUNTIME',
  'DISPROVED_FALSE_POSITIVE',
  'failed',
  'cancelled',
]);
export type HonestSessionStatus = z.infer<typeof honestSessionStatusSchema>;

export const targetManifestSchema = z.object({
  targetId: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]+$/, 'targetId must be lowercase alphanumeric with hyphens'),
  displayName: z.string().trim().min(1).max(120),
  repoRef: z.string().trim().min(1).max(500),
  githubRepo: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/, 'must be in owner/repo format')
    .optional(),
  baseBranch: z.string().trim().min(1).max(120).default('main'),
  runtime: z.object({
    language: targetLanguageSchema,
    startCommand: z.string().trim().min(1).max(300),
    healthUrl: z.string().url().optional(),
    testCommand: z.string().trim().min(1).max(300),
    envFile: z.string().trim().min(1).max(200).default('.env.sandbox'),
  }),
  defaultSkillPacks: z.array(z.string().trim().min(1).max(80)).default(['owasp-deep']),
  dependencyManifests: z
    .array(
      z.object({
        ecosystem: z.enum(['npm', 'pypi', 'maven', 'packagist']),
        lockfilePath: z.string().trim().min(1).max(300),
      }),
    )
    .default([]),
  offlinePackageCache: z.string().trim().min(1).max(300).optional(),
  /** Globs of files that write data; any change there is `stateful` (forces autonomy level 3). */
  statePaths: z.array(z.string().trim().min(1).max(300)).default([]),
  /** Read-only GET probes that must always hold; checked by Trust Gate G5. */
  invariantProbes: z.array(impactCheckProbeSchema).default([]),
  /** Required for autonomy level 2: how AntFlow runs `stable` and `candidate` behind the Shield Gateway. */
  deployment: z
    .object({
      adapter: z.literal('local_docker'),
      /** Optional build step run inside the container before start (e.g. `npm run build`). */
      buildCommand: z.string().trim().min(1).max(300).optional(),
      startCommand: z.string().trim().min(1).max(300),
      /** Port the app listens on inside its container. */
      port: z.number().int().min(1).max(65535),
      healthPath: z.string().trim().regex(/^\/[^\s]*$/, 'healthPath must start with "/"').max(300),
      /** Routes whose 2xx rate counts as "business success", as `METHOD /path` (e.g. `POST /transfers`). */
      businessRoutes: z
        .array(z.string().trim().regex(/^(GET|POST|PUT|PATCH|DELETE) \/[^\s]*$/, 'businessRoutes entries must be "METHOD /path"'))
        .max(50)
        .default([]),
    })
    .optional(),
  production: z
    .object({
      upstreamUrl: z.string().url(),
      gatewayListenPort: z.number().int().min(1).max(65535),
      invariantProbes: z
        .array(
          z.object({
            id: z.string().trim().min(1).max(120),
            description: z.string().trim().min(1).max(500),
            method: z.literal('GET'),
            path: z.string().trim().min(1).max(300),
            expect: z.object({
              jsonPath: z.string().trim().min(1).max(200),
              op: z.enum(['eq', 'lte', 'gte', 'empty']),
              value: z.unknown(),
            }),
          }),
        )
        .default([]),
    })
    .optional(),
  notificationRoutes: z
    .array(
      z.object({
        minSeverity: z.enum(['MEDIUM', 'HIGH', 'CRITICAL']),
        // `<kind>` or `<kind><sep><name>`, e.g. `slack:alerts`; the kind picks the adapter.
        channelIds: z.array(
          z.string().trim().min(1).max(120)
            .regex(/^(in_app|slack|teams|jira|github)(?:$|[:_\-/.])/i, 'channelId must start with in_app, slack, teams, jira or github'),
        ),
      }),
    )
    .default([]),
  sourceRoots: z.array(z.string().trim().min(1)).optional(),
  topology: z
    .object({
      produces: z.array(topologyChannelSchema).default([]),
      consumes: z.array(topologyChannelSchema).default([]),
    })
    .optional(),
});
export type TargetManifest = z.infer<typeof targetManifestSchema>;

export const codeGraphNodeKindSchema = z.enum([
  'file',
  'class',
  'function',
  'entry_http',
  'entry_bridge',
  'entry_ai_tool',
  'middleware',
  'sink',
  'state_store',
  'channel',
]);
export type CodeGraphNodeKind = z.infer<typeof codeGraphNodeKindSchema>;

export const codeGraphEdgeRelationSchema = z.enum([
  'imports',
  'contains',
  'calls',
  'mounts',
  'guarded_by',
  'reads_state',
  'writes_state',
  'reaches_sink',
  'publishes_to',
  'consumes_from',
]);
export type CodeGraphEdgeRelation = z.infer<typeof codeGraphEdgeRelationSchema>;

export const codeGraphConfidenceSchema = z.enum(['EXTRACTED', 'INFERRED', 'AMBIGUOUS']);
export type CodeGraphConfidence = z.infer<typeof codeGraphConfidenceSchema>;

export const sinkCategorySchema = z.enum([
  'SINK_LEDGER_WRITE',
  'SINK_DB_QUERY',
  'SINK_HTTP_OUTBOUND',
  'SINK_REDIRECT',
  'SINK_FS_ARCHIVE',
  'SINK_LLM_PROMPT',
  'SINK_AUTH_VERIFY',
  'SINK_VULN_DEP_CALL',
]);
export type SinkCategory = z.infer<typeof sinkCategorySchema>;

export const codeGraphArtifactSchema = z.object({
  targetId: z.string().trim().min(1),
  auditScope: auditScopeSchema,
  baseRef: z.string().trim().min(1).optional(),
  stats: z.object({
    files: z.number().int().nonnegative(),
    symbols: z.number().int().nonnegative(),
    entrypoints: z.number().int().nonnegative(),
    sinks: z.number().int().nonnegative(),
    attackPaths: z.number().int().nonnegative(),
    sharedStateContentions: z.number().int().nonnegative().optional(),
  }),
  godNodes: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      edges: z.number().int().nonnegative(),
      kind: codeGraphNodeKindSchema.optional(),
      sourceFile: z.string().optional(),
    }),
  ),
  attackPaths: z.array(
    z.object({
      entrypoint: z.string(),
      sink: z.string(),
      guards: z.array(z.string()),
      sharedStateWith: z.array(z.string()).default([]),
      filesInPath: z.array(z.string()),
      sinkCategory: sinkCategorySchema.optional(),
      hopCount: z.number().int().positive().optional(),
    }),
  ),
  sharedStateContention: z
    .array(
      z.object({
        storeName: z.string(),
        storeId: z.string(),
        writers: z.array(
          z.object({
            entrypoint: z.string(),
            file: z.string(),
            line: z.number().int().positive(),
            hasAtomicLockHint: z.boolean(),
          }),
        ),
      }),
    )
    .default([]),
  surprisingConnections: z
    .array(
      z.object({
        source: z.string(),
        target: z.string(),
        relation: codeGraphEdgeRelationSchema,
        confidence: codeGraphConfidenceSchema,
        sourceFile: z.string(),
        targetFile: z.string(),
      }),
    )
    .default([]),
  diffBlastRadiusFiles: z.array(z.string()).default([]),
});
export type CodeGraphArtifact = z.infer<typeof codeGraphArtifactSchema>;

export const threatModelArtifactSchema = z.object({
  artifactVersion: z.literal('1.0'),
  targetId: z.string().trim().min(1),
  detectedStack: z.object({
    language: targetLanguageSchema,
    framework: z.string().trim().min(1),
    runtimeSupport: z.enum(['supported', 'unsupported_runtime']),
    hasPackageTests: z.boolean(),
  }),
  entrypoints: z.array(
    z.object({
      kind: z.enum(['http_route', 'bridge_handler', 'cli_job', 'ai_tool']),
      methodOrAction: z.string().trim().min(1),
      location: z.string().trim().min(1),
    }),
  ),
  trustBoundaries: z.array(z.string().trim().min(1)),
  hypotheses: z
    .array(
      z.object({
        id: z.string().trim().min(1),
        title: z.string().trim().min(1),
        cweId: z.string().trim().min(1),
        severity: z.enum(['CRITICAL', 'HIGH', 'MEDIUM']),
        tt77ControlRef: z.string().trim().min(1).optional(),
        affectedFiles: z.array(z.string().trim().min(1)).min(1),
        attackVector: z.string().trim().min(1),
        whyStaticScannerMisses: z.string().trim().min(1),
      }),
    )
    .max(8),
});
export type ThreatModelArtifact = z.infer<typeof threatModelArtifactSchema>;

export const verificationArtifactSchema = z.object({
  hypothesisId: z.string().trim().min(1),
  verdict: z.enum([
    'CONFIRMED_EXPLOITABLE',
    'DISPROVED_FALSE_POSITIVE',
    'UNSUPPORTED_RUNTIME',
    'INCONCLUSIVE',
  ]),
  executionMode: z.enum(['full_boot', 'none']),
  pocLanguage: z.enum(['node', 'python', 'none']),
  pocScript: z.string().optional(),
  oracleRedTrace: z.string(),
  stateDiffSummary: z.string(),
  durationMs: z.number().int().nonnegative(),
});
export type VerificationArtifact = z.infer<typeof verificationArtifactSchema>;

export const patchArtifactSchema = z.object({
  findingId: z.string().trim().min(1),
  hypothesisId: z.string().trim().min(1),
  branchName: z.string().trim().min(1),
  baseCommitSha: z.string().trim().min(1),
  filesChanged: z.array(z.string().trim().min(1)).min(1),
  unifiedDiff: z.string().min(1),
  diffSha256: z.string().regex(/^[a-f0-9]{64}$/, 'diffSha256 must be a 64-char hex SHA-256'),
  regressionTestPath: z.string().trim().min(1),
  rootCauseSummary: z.string().trim().min(1),
});
export type PatchArtifact = z.infer<typeof patchArtifactSchema>;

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

export const nodeExecutionOutputSchema = z.object({
  nodeId: z.string().trim().min(1),
  workerId: z.string().trim().min(1),
  status: z.enum(['COMPLETED', 'SKIPPED', 'BLOCKED']),
  summary: z.string(),
  threatModel: threatModelArtifactSchema.optional(),
  verifications: z.array(verificationArtifactSchema).optional(),
  patches: z.array(patchArtifactSchema).optional(),
  advisoryReview: advisoryReviewArtifactSchema.optional(),
});
export type NodeExecutionOutput = z.infer<typeof nodeExecutionOutputSchema>;

export const dagNodeKindSchema = z.enum(['trigger', 'agent', 'tool', 'condition', 'note']);
export type DagNodeKind = z.infer<typeof dagNodeKindSchema>;

export const dagToolKindSchema = z.enum(['dual_oracle', 'github_draft_pr', 'tt77_report']);
export type DagToolKind = z.infer<typeof dagToolKindSchema>;

export const dagPredicateKeySchema = z.enum([
  'has_confirmed_vulns',
  'has_high_or_critical',
  'dual_oracle_passed',
  'human_approval_gate',
  'remediation_policy_gate',
]);
export type DagPredicateKey = z.infer<typeof dagPredicateKeySchema>;

export const compiledDagSnapshotSchema = z.object({
  snapshotVersion: z.literal('1.0'),
  graphVersion: z.number().int().positive(),
  isCoreBlueprint: z.boolean(),
  executionOrder: z.array(z.string().trim().min(1)),
  nodes: z.array(
    z.object({
      id: z.string().trim().min(1),
      kind: dagNodeKindSchema,
      title: z.string().trim().min(1),
      workerId: z.string().trim().min(1).optional(),
      jdVersionId: z.string().trim().min(1).optional(),
      toolKind: dagToolKindSchema.optional(),
      predicateKey: dagPredicateKeySchema.optional(),
    }),
  ),
  edges: z.array(
    z.object({
      source: z.string().trim().min(1),
      target: z.string().trim().min(1),
      label: z.string().optional(),
    }),
  ),
});
export type CompiledDagSnapshot = z.infer<typeof compiledDagSnapshotSchema>;

export const approvalGateArtifactSchema = z.object({
  approvalRequestId: z.string().trim().min(1),
  sessionId: z.string().trim().min(1),
  findingId: z.string().trim().min(1),
  actionFingerprint: z
    .string()
    .regex(/^[a-f0-9]{64}$/, 'actionFingerprint must be a 64-char hex SHA-256'),
  prMode: prModeSchema,
  publishMode: publishModeSchema.default('human_approval'),
  policyId: z.string().trim().min(1).optional(),
  dualOracle: z.object({
    phase: z.enum(['phase1_deterministic', 'phase2_anti_reward_hacking']),
    securityPocRedToGreen: z.literal(true),
    regressionTestsPassed: z.literal(true),
    existingTestsUnmodified: z.literal(true),
    retriesUsed: z.number().int().min(0).max(3),
    evidenceSummary: z.string(),
  }),
  advisoryReviews: z.array(advisoryReviewArtifactSchema).default([]),
  complianceSummaryTT77: z.object({
    assessmentPeriodMonths: z.literal(3),
    highCriticalConfirmedCount: z.number().int().nonnegative(),
    falsePositivesFilteredCount: z.number().int().nonnegative(),
    recommendation: z.enum(['BLOCK_RELEASE_UNTIL_MERGED', 'RELEASE_SAFE_WITH_FIX']),
  }),
});
export type ApprovalGateArtifact = z.infer<typeof approvalGateArtifactSchema>;

export const securityEventTypeSchema = z.enum([
  'AUDIT_QUEUED',
  'AUDIT_STARTED',
  'DAG_COMPILED',
  'REPO_INGESTED',
  'CODE_GRAPH_BUILT',
  'NODE_STARTED',
  'NODE_COMPLETED',
  'NODE_SKIPPED',
  'WORKER_STATUS_CHANGED',
  'TOOL_CALL_EXECUTED',
  'THREAT_MODEL_READY',
  'HYPOTHESIS_VERIFIED',
  'PATCH_GENERATED',
  'DUAL_ORACLE_RESULT',
  'ADVISORY_REVIEW_READY',
  'APPROVAL_REQUIRED',
  'DRAFT_PR_CREATED',
  'AUDIT_COMPLETED',
  'AUDIT_FAILED',
  'ADVISORY_RECEIVED',
  'INCIDENT_OPENED',
  'EXPOSURE_ASSESSED',
  'REACHABILITY_ASSESSED',
  'EXPLOIT_CONFIRMED',
  'IMPACT_ORACLE_FROZEN',
  'CONTAINMENT_ACTIVATED',
  'CONTAINMENT_LIFTED',
  'CONTAINMENT_EXPIRED',
  'DETECTION_RULE_CREATED',
  'HUNT_COMPLETED',
  'REMEDIATION_PLAN_READY',
  'ENGAGEMENT_ROUND_STARTED',
  'ROUND_BYPASSED',
  'ROUND_HELD',
  'FINAL_VERIFICATION_RESULT',
  'DRAFT_PR_AUTO_OPENED',
  'PR_MERGED',
  'INCIDENT_ESCALATED',
  'INCIDENT_RESOLVED',
  'NOTIFICATION_SENT',
  'NOTIFICATION_SENT_FAILED',
  'RUNTIME_DETECTION',
  'DEPENDENCY_UPGRADE_ATTEMPTED',
  'TRUST_GATE_RESULT',
  'CHANGE_CLASSIFIED',
  'COST_RECORDED',
  'AGENT_THINKING_STARTED',
  'AGENT_THINKING_FINISHED',
  'AGENT_ATTEMPT_TRACE',
  'ROLLOUT_STARTED',
  'ROLLOUT_STEP_PASSED',
  'ROLLOUT_ROLLED_BACK',
  'ROLLOUT_PASSED',
]);
export type SecurityEventType = z.infer<typeof securityEventTypeSchema>;

export const runtimeEventEnvelopeSchema = z.object({
  id: z.string().trim().min(1),
  sessionId: z.string().trim().min(1),
  correlationId: z.string().trim().min(1),
  sequenceNumber: z.number().int().nonnegative(),
  eventType: securityEventTypeSchema,
  workerId: z.string().trim().min(1).nullable().optional(),
  origin: z.string().trim().min(1),
  payload: z.record(z.string(), z.unknown()),
  occurredAt: z.string().trim().min(1),
});
export type RuntimeEventEnvelope = z.infer<typeof runtimeEventEnvelopeSchema>;
