import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app';
import type { Clock } from '../../../core/security';
import {
  anomalyClusters,
  approvalRequests,
  assignments,
  auditEvents,
  auditRuns,
  benchRuns,
  containmentActions,
  costRecords,
  engagementRounds,
  rollouts,
  runtimeEvents,
  securityAdvisories,
  securityFindings,
  securityIncidents,
  trafficEvents,
  trustReports,
  workSessions,
} from '../../../db/schema';
import { targetManifestSchema } from '../../../contracts/types';
import { provisionResponseTeam } from '../../../platform/workers/coreWorkers';
import { telemetryDashboardResponseSchema } from './telemetry.schemas';

describe('Telemetry Dashboard (/api/v1/security/telemetry/dashboard)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    for (const fn of cleanups.splice(0, cleanups.length)) {
      await fn();
    }
  });

  async function setupApp(nowIso = '2026-11-25T12:00:00.000Z', opts?: { watchdog?: boolean; anomaly?: boolean }) {
    const tmp = mkdtempSync(path.join(tmpdir(), 'antflow-telemetry-test-'));
    const clock: Clock = { now: () => new Date(nowIso) };
    const built = buildApp({
      dbPath: ':memory:',
      clock,
      fixturesRoot: tmp,
      watchdog: opts?.watchdog ? { enabled: true, intervalMs: 60_000 } : undefined,
      anomalyEnabled: opts?.anomaly ?? false,
    });
    cleanups.push(async () => {
      await built.app.close();
      rmSync(tmp, { recursive: true, force: true });
    });
    return { ...built, clock };
  }

  async function registerUser(
    app: ReturnType<typeof buildApp>['app'],
    email: string,
    orgName: string,
  ): Promise<{ token: string; orgId: string; userId: string }> {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-up',
      payload: {
        email,
        password: 'StrongPassword!123',
        displayName: email.split('@')[0]!,
        orgName,
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json() as {
      token: string;
      session: { principal: { id: string; orgId: string } };
    };
    return { token: body.token, orgId: body.session.principal.orgId, userId: body.session.principal.id };
  }

  async function seedTarget(
    container: ReturnType<typeof buildApp>['container'],
    orgId: string,
    actorId: string,
    targetId: string,
    nowIso: string,
  ) {
    const manifest = targetManifestSchema.parse({
      targetId,
      displayName: `Service ${targetId}`,
      repoRef: `https://github.com/example/${targetId}`,
      githubRepo: `example/${targetId}`,
      baseBranch: 'main',
      runtime: {
        language: 'node_ts',
        startCommand: 'npm start',
        healthUrl: 'http://127.0.0.1:3000/health',
        testCommand: 'npm test',
      },
      auditSchedule: 'nightly_diff',
    });
    return container.repositories.securityTargets.create(
      { orgId, actorId, correlationId: 'corr-seed' },
      { manifest, ownerPrincipalId: actorId, nowIso },
    );
  }

  async function seedIncidentShell(
    container: ReturnType<typeof buildApp>['container'],
    params: {
      id: string;
      orgId: string;
      actorId: string;
      workerId: string;
      targetId: string;
      source: 'cve' | 'audit' | 'runtime';
      status: string;
      title: string;
      openedAt: string;
      updatedAt?: string;
      closedAt?: string | null;
      severity?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    },
  ) {
    const assignmentId = `asg_${params.id}`;
    const sessionId = `sess_${params.id}`;
    const updatedAt = params.updatedAt ?? params.openedAt;
    await container.dbClient.db.insert(assignments).values({
      id: assignmentId,
      orgId: params.orgId,
      workerId: params.workerId,
      requesterPrincipalId: params.actorId,
      title: params.title,
      goal: 'Investigate and remediate',
      acceptanceCriteriaJson: '[]',
      priority: 'high',
      status: 'running',
      ownerPrincipalId: params.actorId,
      version: 1,
      createdBy: params.actorId,
      updatedBy: params.actorId,
      createdAt: params.openedAt,
      updatedAt,
    });
    await container.dbClient.db.insert(workSessions).values({
      id: sessionId,
      orgId: params.orgId,
      assignmentId,
      workerId: params.workerId,
      providerAdapter: 'bedrock',
      status: 'running',
      eventCursor: 0,
      startedAt: params.openedAt,
      createdBy: params.actorId,
      createdAt: params.openedAt,
      updatedAt,
    });
    await container.dbClient.db.insert(securityIncidents).values({
      id: params.id,
      orgId: params.orgId,
      source: params.source,
      targetId: params.targetId,
      advisoryId: params.source === 'cve' ? 'GHSA-test-1' : null,
      assignmentId,
      sessionId,
      accountableHumanId: params.actorId,
      status: params.status,
      severity: params.severity ?? 'HIGH',
      title: params.title,
      containmentMode: 'none',
      detailJson: '{}',
      version: 1,
      openedAt: params.openedAt,
      updatedAt,
      closedAt: params.closedAt ?? null,
    });
    return { assignmentId, sessionId };
  }

  it('enforces 401 auth, strict query validation, and returns honest zeroes/nulls for empty org', async () => {
    const nowIso = '2026-11-25T12:00:00.000Z';
    const { app, container } = await setupApp(nowIso);

    const unauth = await app.inject({
      method: 'GET',
      url: '/api/v1/security/telemetry/dashboard',
    });
    expect(unauth.statusCode).toBe(401);

    const user = await registerUser(app, 'empty@org.local', 'Empty Org');

    const badWindow = await app.inject({
      method: 'GET',
      url: '/api/v1/security/telemetry/dashboard?window=99d',
      headers: { authorization: `Bearer ${user.token}` },
    });
    expect(badWindow.statusCode).toBe(400);

    const extraParam = await app.inject({
      method: 'GET',
      url: '/api/v1/security/telemetry/dashboard?window=24h&unknown=1',
      headers: { authorization: `Bearer ${user.token}` },
    });
    expect(extraParam.statusCode).toBe(400);

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/security/telemetry/dashboard',
      headers: { authorization: `Bearer ${user.token}` },
    });
    expect(res.statusCode).toBe(200);
    const parsed = telemetryDashboardResponseSchema.parse(res.json());
    expect(parsed.generatedAt).toBe(nowIso);
    expect(parsed.window).toBe('24h');
    expect(parsed.windowSeconds).toBe(86400);
    expect(parsed.bucketSeconds).toBe(3600);
    expect(parsed.selectedTargetId).toBeNull();
    expect(parsed.targets).toEqual([]);
    expect(parsed.subsystems).toEqual({
      gateway: {
        servingTargetsCount: 0,
        activeBlockRulesCount: 0,
        canaryActiveCount: 0,
        currentRps: 0,
      },
      watchdog: { enabled: false, trackedAdvisoriesCount: 0 },
      anomalyDetector: { enabled: false, openClustersCount: 0 },
      sandbox: { maxConcurrent: 2, runsInWindow: 0, totalDurationMsInWindow: 0 },
    });
    expect(parsed.alerts).toEqual({
      pendingApprovalsCount: 0,
      pendingContainmentCount: 0,
      expiringContainmentCount: 0,
      escalatedIncidentsCount: 0,
      activeRolloutsCount: 0,
    });
    expect(parsed.kpis.m1Exposure).toEqual({
      measuredIncidents: 0,
      openIncidentsCount: 0,
      medianToContainmentMs: null,
      medianToVerifiedFixMs: null,
      medianToProtectedMs: null,
      industryBenchmarkDays: 43,
    });
    expect(parsed.kpis.m2m3Shield).toEqual({
      totalRequests: 0,
      blockedRequests: 0,
      attackerRequests: 0,
      attackerBlocked: 0,
      attackerSucceeded: 0,
      attackBlockRatePct: null,
      attackerPassRatePct: null,
      legitRequests: 0,
      legitBlocked: 0,
      falsePositiveRatePct: null,
      activeContainmentCount: 0,
    });
    expect(parsed.kpis.m4m5Trust.latestBench).toBeNull();
    expect(parsed.kpis.m4m5Trust.passRatePct).toBeNull();
    expect(parsed.kpis.m4m5Trust.round1BypassRatePct).toBeNull();
    expect(parsed.kpis.m6Rollout.medianRollbackLatencyMs).toBeNull();
    expect(parsed.kpis.m7m8Operations).toEqual({
      inputTokens: 0,
      outputTokens: 0,
      estimatedUsd: 0,
      sandboxRuns: 0,
      sandboxMs: 0,
      avgUsdPerIncident: null,
      deterministicZeroTokenFixes: 0,
      totalVerifiedFixes: 0,
      iamDeniedCount: 0,
      iamUnauthorizedSuccessCount: 0,
    });
    expect(parsed.trafficSeries.buckets).toHaveLength(24);
    expect(parsed.trafficSeries.buckets.every((b) => b.totalRequests === 0 && b.p95LatencyMs === null)).toBe(true);
    expect(parsed.trafficSeries.markers).toEqual([]);
    expect(parsed.kpiSeries.m1ContainmentMs).toEqual([]);
    expect(parsed.kpiSeries.m4TrustPassRatePct).toEqual([]);
    expect(parsed.kpiSeries.m7SpendUsd).toHaveLength(24);
    expect(parsed.kpiSeries.m7SpendUsd.every((v) => v === 0)).toBe(true);
    expect(parsed.activeDefenses.pendingApprovals).toEqual([]);
    expect(parsed.pipelineFunnel.stages.totalIntake).toBe(0);
    expect(parsed.workforceTelemetry.length).toBe(8);
    expect(parsed.workforceTelemetry.find((w) => w.slug === 'arbiter')?.tier).toBe('deterministic');
    expect(parsed.liveFeed).toEqual([]);
    expect(parsed.recentOperations).toEqual([]);

    // Check remaining window bucket counts directly
    for (const [win, count, winSec, bSec] of [
      ['15m', 15, 900, 60],
      ['1h', 12, 3600, 300],
      ['7d', 28, 604800, 21600],
      ['30d', 30, 2592000, 86400],
    ] as const) {
      const data = await container.services.telemetry.getDashboard(user.orgId, { window: win });
      expect(data.windowSeconds).toBe(winSec);
      expect(data.bucketSeconds).toBe(bSec);
      expect(data.trafficSeries.buckets).toHaveLength(count);
    }
  });

  it('computes M1-M8 metrics accurately, prevents Recon double-counting, counts 0-token fixes, and scrubs secrets', async () => {
    const nowIso = '2026-11-25T12:00:00.000Z';
    const { app, container } = await setupApp(nowIso, { watchdog: true, anomaly: true });

    const org1 = await registerUser(app, 'sec1@org1.local', 'Org One');
    const org2 = await registerUser(app, 'sec2@org2.local', 'Org Two');

    await provisionResponseTeam(
      container.services.workers,
      { orgId: org1.orgId, actorId: org1.userId, correlationId: 'corr-prov' },
      org1.userId,
      { workspaceRoot: container.worktreesRoot },
    );
    const workers = await container.repositories.workers.listByOrg(org1.orgId);
    const arbiterWorker = workers.find((w) => w.roleTitle === 'Arbiter')!;
    const redWorker = workers.find((w) => w.roleTitle === 'Red Team Operator')!;

    await seedTarget(container, org1.orgId, org1.userId, 'finledger-pay', nowIso);
    await seedTarget(container, org1.orgId, org1.userId, 'docflow-vault-py', nowIso);

    // Gateway live state for org1
    container.gateway.setUpstreams(org1.orgId, 'finledger-pay', {
      stable: new URL('http://127.0.0.1:4101'),
      candidate: { url: new URL('http://127.0.0.1:4102'), rolloutId: 'ro_active_1' },
    });
    container.gateway.setRules(org1.orgId, 'finledger-pay', [
      {
        id: 'rule-fin-1',
        kind: 'block_signature',
        method: 'POST',
        path: '/transfers',
        matchers: [{ location: 'body', pattern: 'negative' }],
        description: 'Block negative transfer',
      },
    ]);

    // Advisories (watchdog)
    await container.dbClient.db.insert(securityAdvisories).values({
      id: 'adv_1',
      orgId: org1.orgId,
      advisoryId: 'GHSA-1111',
      aliasesJson: '[]',
      ecosystem: 'npm',
      packageName: 'lodash',
      severity: 'HIGH',
      rawPayloadJson: '{}',
      status: 'incident_opened',
      receivedAt: '2026-11-25T10:00:00.000Z',
      createdAt: '2026-11-25T10:00:00.000Z',
    });

    // Policy (FK for rollouts)
    await container.dbClient.db.insert((await import('../../../db/schema')).remediationPolicies).values({
      id: 'pol_1',
      orgId: org1.orgId,
      targetId: 'finledger-pay',
      githubRepo: 'example/finledger-pay',
      allowedAction: 'open_draft_pr',
      branchPrefix: 'antflow/fix-',
      requiredChecksJson: '["phase1_oracle"]',
      status: 'active',
      signedBy: org1.userId,
      signedAt: '2026-11-25T08:00:00.000Z',
      expiresAt: '2026-12-25T08:00:00.000Z',
      createdAt: '2026-11-25T08:00:00.000Z',
      updatedAt: '2026-11-25T08:00:00.000Z',
    });

    // Incidents across targets and funnel stages
    const inc1 = await seedIncidentShell(container, {
      id: 'inc_1',
      orgId: org1.orgId,
      actorId: org1.userId,
      workerId: redWorker.id,
      targetId: 'finledger-pay',
      source: 'cve',
      status: 'resolved',
      title: 'CVE lodash pollution',
      openedAt: '2026-11-25T10:00:00.000Z',
      closedAt: '2026-11-25T10:30:00.000Z', // 30m to protected
    });
    const inc2 = await seedIncidentShell(container, {
      id: 'inc_2',
      orgId: org1.orgId,
      actorId: org1.userId,
      workerId: arbiterWorker.id,
      targetId: 'finledger-pay',
      source: 'audit',
      status: 'escalated',
      title: 'Saga race condition',
      openedAt: '2026-11-25T11:00:00.000Z',
    });
    const inc3 = await seedIncidentShell(container, {
      id: 'inc_3',
      orgId: org1.orgId,
      actorId: org1.userId,
      workerId: redWorker.id,
      targetId: 'docflow-vault-py',
      source: 'runtime',
      status: 'not_reachable',
      title: 'Decoy path traversal',
      openedAt: '2026-11-25T11:15:00.000Z',
    });

    // Findings
    const shaA = 'a'.repeat(64);
    const shaB = 'b'.repeat(64);
    await container.dbClient.db.insert(securityFindings).values([
      {
        id: 'fnd_det',
        orgId: org1.orgId,
        incidentId: 'inc_1',
        findingKey: 'F-DET',
        title: 'Deterministic dep upgrade fix',
        vulnClass: 'prototype_pollution',
        severity: 'HIGH',
        status: 'merged',
        diffSha256: shaA,
        createdAt: '2026-11-25T10:05:00.000Z',
        updatedAt: '2026-11-25T10:30:00.000Z',
      },
      {
        id: 'fnd_eng',
        orgId: org1.orgId,
        incidentId: 'inc_2',
        findingKey: 'F-ENG',
        title: 'Engaged fix',
        vulnClass: 'rce',
        severity: 'CRITICAL',
        status: 'escalated',
        diffSha256: shaB,
        createdAt: '2026-11-25T11:05:00.000Z',
        updatedAt: '2026-11-25T11:20:00.000Z',
      },
    ]);

    // Trust reports: fnd_det verified (0 rounds -> deterministic 0-token fix), fnd_eng failed G3 & G4 then verified
    await container.dbClient.db.insert(trustReports).values([
      {
        id: 'tr_1',
        orgId: org1.orgId,
        incidentId: 'inc_1',
        findingId: 'fnd_det',
        diffSha256: shaA,
        verdict: 'verified',
        gatesJson: JSON.stringify([
          { id: 'G1', passed: true, detail: 'ok' },
          { id: 'G2', passed: true, detail: 'ok' },
          { id: 'G3', passed: true, detail: 'ok' },
        ]),
        createdAt: '2026-11-25T10:10:00.000Z', // 10m from inc_1 openedAt
      },
      {
        id: 'tr_2',
        orgId: org1.orgId,
        incidentId: 'inc_2',
        findingId: 'fnd_eng',
        diffSha256: shaB,
        verdict: 'failed',
        gatesJson: JSON.stringify([
          { id: 'G1', passed: true, detail: 'ok' },
          { id: 'G3', passed: false, detail: 'held-out bypass' },
          { id: 'G4', passed: false, detail: 'test failed' },
        ]),
        createdAt: '2026-11-25T11:10:00.000Z',
      },
      {
        id: 'tr_3',
        orgId: org1.orgId,
        incidentId: 'inc_2',
        findingId: 'fnd_eng',
        diffSha256: shaB,
        verdict: 'verified',
        gatesJson: JSON.stringify([{ id: 'G1', passed: true, detail: 'ok' }]),
        createdAt: '2026-11-25T11:20:00.000Z', // 20m from inc_2 openedAt
      },
    ]);

    // Engagement round 1 for fnd_eng only (status: bypassed)
    await container.dbClient.db.insert(engagementRounds).values({
      id: 'rnd_1',
      orgId: org1.orgId,
      incidentId: 'inc_2',
      findingId: 'fnd_eng',
      roundNumber: 1,
      status: 'bypassed',
      variantsTried: 5,
      winningVariantIdsJson: '["v1"]',
      oracleRetries: 0,
      startedAt: '2026-11-25T11:06:00.000Z',
      completedAt: '2026-11-25T11:08:00.000Z',
      updatedAt: '2026-11-25T11:08:00.000Z',
    });

    // Containment actions: 1 active expiring in 1h (within 2h), 1 pending_approval
    await container.dbClient.db.insert(containmentActions).values([
      {
        id: 'cta_active_expiring',
        orgId: org1.orgId,
        incidentId: 'inc_1',
        targetId: 'finledger-pay',
        kind: 'block_signature',
        status: 'active',
        ruleJson: JSON.stringify({
          id: 'rule-fin-1',
          kind: 'block_signature',
          method: 'POST',
          path: '/transfers',
          matchers: [{ location: 'body', pattern: 'neg' }],
          description: 'Block token ghp_secretTokenValue1234567890 leak',
        }),
        activatedAt: '2026-11-25T10:05:00.000Z', // 5m from inc_1 openedAt
        expiresAt: '2026-11-25T13:00:00.000Z', // +1h from now
        createdAt: '2026-11-25T10:04:00.000Z',
        updatedAt: '2026-11-25T10:05:00.000Z',
      },
      {
        id: 'cta_pending',
        orgId: org1.orgId,
        incidentId: 'inc_2',
        targetId: 'finledger-pay',
        kind: 'block_signature',
        status: 'pending_approval',
        ruleJson: JSON.stringify({
          id: 'rule-fin-2',
          kind: 'block_signature',
          method: 'POST',
          path: '/saga',
          matchers: [{ location: 'body', pattern: 'race' }],
          description: 'Pending block rule',
        }),
        activatedAt: null,
        expiresAt: '2026-11-26T12:00:00.000Z',
        createdAt: '2026-11-25T11:02:00.000Z',
        updatedAt: '2026-11-25T11:02:00.000Z',
      },
    ]);

    // Approvals: 1 pending PR approval for inc_2, 1 pending containment (should NOT double count in pendingApprovalsCount)
    await container.dbClient.db.insert(approvalRequests).values([
      {
        id: 'apr_pr_1',
        orgId: org1.orgId,
        sessionId: inc2.sessionId,
        workerId: arbiterWorker.id,
        actionFingerprint: 'c'.repeat(64),
        subject: 'Open GitHub Draft PR',
        resource: '{}',
        scope: 'github_draft_pr',
        policyVersion: 'B10-v1',
        status: 'pending',
        expiresAt: '2026-11-26T12:00:00.000Z',
        createdAt: '2026-11-25T11:25:00.000Z',
      },
      {
        id: 'apr_cta_1',
        orgId: org1.orgId,
        sessionId: inc2.sessionId,
        workerId: arbiterWorker.id,
        actionFingerprint: 'd'.repeat(64),
        subject: 'Arm containment',
        resource: '{}',
        scope: 'gateway_containment',
        policyVersion: 'P3-v1',
        status: 'pending',
        expiresAt: '2026-11-26T12:00:00.000Z',
        createdAt: '2026-11-25T11:02:00.000Z',
      },
    ]);

    // Rollouts: 1 rolled_back (with secret in rollbackReason!), 1 active canary
    await container.dbClient.db.insert(rollouts).values([
      {
        id: 'ro_rb_1',
        orgId: org1.orgId,
        incidentId: 'inc_2',
        findingId: 'fnd_eng',
        targetId: 'finledger-pay',
        policyId: 'pol_1',
        commitSha: '1'.repeat(40),
        diffSha256: shaB,
        status: 'rolled_back',
        currentStep: 1,
        canaryJson: JSON.stringify({
          steps: [5, 25, 50, 100],
          holdSeconds: 30,
          minRequestsPerStep: 200,
          maxStepSeconds: 120,
          thresholds: { max5xxDeltaPct: 1, maxP95Ratio: 1.5, minP95DeltaMs: 50, maxBusinessSuccessDropPct: 2 },
        }),
        rollbackReason: '5xx spike with AKIAIOSFODNN7EXAMPLE leaked',
        rollbackLatencyMs: 42,
        startedAt: '2026-11-25T11:21:00.000Z',
        endedAt: '2026-11-25T11:22:00.000Z',
        startedBy: org1.userId,
        createdAt: '2026-11-25T11:21:00.000Z',
        updatedAt: '2026-11-25T11:22:00.000Z',
      },
      {
        id: 'ro_active_1',
        orgId: org1.orgId,
        incidentId: 'inc_1',
        findingId: 'fnd_det',
        targetId: 'finledger-pay',
        policyId: 'pol_1',
        commitSha: '2'.repeat(40),
        diffSha256: shaA,
        status: 'canary',
        currentStep: 2,
        canaryJson: JSON.stringify({
          steps: [5, 25, 50, 100],
          holdSeconds: 30,
          minRequestsPerStep: 200,
          maxStepSeconds: 120,
          thresholds: { max5xxDeltaPct: 1, maxP95Ratio: 1.5, minP95DeltaMs: 50, maxBusinessSuccessDropPct: 2 },
        }),
        startedAt: '2026-11-25T11:50:00.000Z',
        startedBy: org1.userId,
        createdAt: '2026-11-25T11:50:00.000Z',
        updatedAt: '2026-11-25T11:50:00.000Z',
      },
    ]);

    // Cost records + Audit runs (testing Recon non-double-counting!)
    await container.dbClient.db.insert(costRecords).values([
      {
        id: 'cost_1',
        orgId: org1.orgId,
        incidentId: 'inc_2',
        role: 'recon-threat-modeler',
        modelId: 'anthropic.claude-haiku',
        inputTokens: 1000,
        outputTokens: 200,
        estimatedUsd: 0.01,
        sandboxRuns: 0,
        sandboxMs: 0,
        recordedAt: '2026-11-25T11:01:00.000Z',
      },
      {
        id: 'cost_2',
        orgId: org1.orgId,
        incidentId: 'inc_2',
        role: 'trust-gate',
        modelId: 'sandbox',
        inputTokens: 0,
        outputTokens: 0,
        estimatedUsd: 0,
        sandboxRuns: 2,
        sandboxMs: 1500,
        recordedAt: '2026-11-25T11:10:00.000Z',
      },
    ]);

    await container.dbClient.db.insert(auditRuns).values([
      {
        id: 'audit_with_inc',
        orgId: org1.orgId,
        targetId: 'finledger-pay',
        auditScope: 'full_service',
        status: 'completed',
        incidentIdsJson: JSON.stringify(['inc_2']), // MUST NOT be double-counted!
        requestedBy: org1.userId,
        startedAt: '2026-11-25T11:00:00.000Z',
        completedAt: '2026-11-25T11:01:00.000Z',
        inputTokens: 1000,
        outputTokens: 200,
        estimatedUsd: 0.01,
      },
      {
        id: 'audit_clean',
        orgId: org1.orgId,
        targetId: 'docflow-vault-py',
        auditScope: 'diff_scoped',
        status: 'completed',
        incidentIdsJson: '[]', // Clean audit with no incidents -> MUST be counted!
        requestedBy: org1.userId,
        startedAt: '2026-11-25T11:30:00.000Z',
        completedAt: '2026-11-25T11:31:00.000Z',
        inputTokens: 500,
        outputTokens: 100,
        estimatedUsd: 0.005,
      },
    ]);

    // Traffic events: 3 attacker (1 blocked, 1 null-actor blocked, 1 passed), 2 legit (1 blocked, 1 ok)
    // Plus 2 in last 60s for RPS = round(2/60, 1) -> 0 (or 6 events -> 0.1)
    await container.dbClient.db.insert(trafficEvents).values([
      {
        id: 'te_1',
        orgId: org1.orgId,
        targetId: 'finledger-pay',
        method: 'POST',
        path: '/transfers',
        status: 403,
        latencyMs: 10,
        blockedByRuleId: 'rule-fin-1',
        demoActor: 'attacker',
        attackSucceeded: false,
        occurredAt: '2026-11-25T11:59:30.000Z',
        expiresAt: '2026-11-26T12:00:00.000Z',
      },
      {
        id: 'te_2',
        orgId: org1.orgId,
        targetId: 'finledger-pay',
        method: 'POST',
        path: '/transfers',
        status: 403,
        latencyMs: 20,
        blockedByRuleId: 'rule-fin-1',
        demoActor: null, // null actor + blockedByRuleId => attacker
        attackSucceeded: false,
        occurredAt: '2026-11-25T11:59:35.000Z',
        expiresAt: '2026-11-26T12:00:00.000Z',
      },
      {
        id: 'te_3',
        orgId: org1.orgId,
        targetId: 'finledger-pay',
        method: 'POST',
        path: '/transfers',
        status: 500,
        latencyMs: 100,
        blockedByRuleId: null,
        demoActor: 'attacker',
        attackSucceeded: true,
        occurredAt: '2026-11-25T11:59:40.000Z',
        expiresAt: '2026-11-26T12:00:00.000Z',
      },
      {
        id: 'te_4',
        orgId: org1.orgId,
        targetId: 'finledger-pay',
        method: 'GET',
        path: '/balance',
        status: 200,
        latencyMs: 30,
        blockedByRuleId: null,
        demoActor: 'legit',
        attackSucceeded: false,
        occurredAt: '2026-11-25T11:59:45.000Z',
        expiresAt: '2026-11-26T12:00:00.000Z',
      },
      {
        id: 'te_5',
        orgId: org1.orgId,
        targetId: 'finledger-pay',
        method: 'POST',
        path: '/transfers',
        status: 403,
        latencyMs: 40,
        blockedByRuleId: 'rule-fin-1',
        demoActor: 'legit',
        attackSucceeded: false,
        occurredAt: '2026-11-25T11:59:50.000Z',
        expiresAt: '2026-11-26T12:00:00.000Z',
      },
      {
        id: 'te_6',
        orgId: org1.orgId,
        targetId: 'docflow-vault-py',
        method: 'GET',
        path: '/docs',
        status: 200,
        latencyMs: 50,
        blockedByRuleId: null,
        demoActor: 'legit',
        attackSucceeded: false,
        occurredAt: '2026-11-25T11:59:55.000Z',
        expiresAt: '2026-11-26T12:00:00.000Z',
      },
    ]);

    // Anomaly clusters + Bench + IAM Denied Audit + Runtime Event with secret
    await container.dbClient.db.insert(anomalyClusters).values({
      id: 'anom_1',
      orgId: org1.orgId,
      targetId: 'finledger-pay',
      clusterKey: '5xx:/transfers',
      kind: '5xx_spike',
      path: '/transfers',
      status: 'open',
      eventCount: 12,
      firstSeenAt: '2026-11-25T11:40:00.000Z',
      lastSeenAt: '2026-11-25T11:55:00.000Z',
      createdAt: '2026-11-25T11:40:00.000Z',
      updatedAt: '2026-11-25T11:55:00.000Z',
    });

    await container.dbClient.db.insert(benchRuns).values({
      id: 'bench_1',
      orgId: org1.orgId,
      targetId: 'finledger-pay',
      badCaught: 9,
      badTotal: 10,
      falseRejects: 0,
      goodTotal: 5,
      baselineBadCaught: 4,
      resultJson: '{}',
      startedAt: '2026-11-25T09:00:00.000Z',
      completedAt: '2026-11-25T09:05:00.000Z',
    });

    await container.dbClient.db.insert(auditEvents).values({
      id: 'aud_denied_1',
      orgId: org1.orgId,
      actorPrincipalId: org1.userId,
      workerId: redWorker.id,
      action: 'workspace:worktree:write',
      targetType: 'worktree',
      targetId: 'finledger-pay',
      outcome: 'denied',
      correlationId: 'corr-1',
      evidenceJson: JSON.stringify({
        targetId: 'finledger-pay',
        reason: 'Authorization: Bearer myTopSecretJwtTokenValueHere',
      }),
      occurredAt: '2026-11-25T11:12:00.000Z',
    });

    await container.dbClient.db.insert(runtimeEvents).values({
      id: 'evt_1',
      orgId: org1.orgId,
      sessionId: inc2.sessionId,
      correlationId: 'corr-2',
      sequenceNumber: 1,
      idempotencyKey: 'k-1',
      eventType: 'AGENT_THINKING_STARTED',
      origin: 'engagement',
      sanitizedPayloadJson: JSON.stringify({
        role: 'patch-engineer',
        summary: 'Working with sk-ant-api03-verysecretvalue12345',
      }),
      occurredAt: '2026-11-25T11:58:00.000Z',
    });

    // 1. Query full org1 dashboard
    const res1 = await app.inject({
      method: 'GET',
      url: '/api/v1/security/telemetry/dashboard?window=24h',
      headers: { authorization: `Bearer ${org1.token}` },
    });
    expect(res1.statusCode).toBe(200);
    const rawJson = res1.body;
    const d1 = telemetryDashboardResponseSchema.parse(res1.json());

    // SecretRedactor scrubbed all injected secrets
    expect(rawJson).not.toContain('ghp_secretTokenValue1234567890');
    expect(rawJson).not.toContain('AKIAIOSFODNN7EXAMPLE');
    expect(rawJson).not.toContain('myTopSecretJwtTokenValueHere');
    expect(rawJson).not.toContain('sk-ant-api03-verysecretvalue12345');

    expect(d1.targets).toHaveLength(2);
    expect(d1.subsystems.gateway).toEqual({
      servingTargetsCount: 1,
      activeBlockRulesCount: 1,
      canaryActiveCount: 1,
      currentRps: 0.1, // 6 events / 60s
    });
    expect(d1.subsystems.watchdog).toEqual({ enabled: true, trackedAdvisoriesCount: 1 });
    expect(d1.subsystems.anomalyDetector).toEqual({ enabled: true, openClustersCount: 1 });
    expect(d1.subsystems.sandbox).toEqual({
      maxConcurrent: 2,
      runsInWindow: 2,
      totalDurationMsInWindow: 1500,
    });

    expect(d1.alerts).toEqual({
      pendingApprovalsCount: 1,
      pendingContainmentCount: 1,
      expiringContainmentCount: 1,
      escalatedIncidentsCount: 1,
      activeRolloutsCount: 1,
    });

    // M1
    expect(d1.kpis.m1Exposure.measuredIncidents).toBe(3);
    expect(d1.kpis.m1Exposure.openIncidentsCount).toBe(1); // inc_2 only (resolved + not_reachable are terminal)
    expect(d1.kpis.m1Exposure.medianToContainmentMs).toBe(5 * 60_000);
    expect(d1.kpis.m1Exposure.medianToVerifiedFixMs).toBe(15 * 60_000); // median(10m, 20m) = 15m
    expect(d1.kpis.m1Exposure.medianToProtectedMs).toBe(30 * 60_000);

    // M2/M3: 3 attacker (2 blocked, 1 passed), 3 legit (1 blocked)
    expect(d1.kpis.m2m3Shield).toEqual({
      totalRequests: 6,
      blockedRequests: 3,
      attackerRequests: 3,
      attackerBlocked: 2,
      attackerSucceeded: 1,
      attackBlockRatePct: 66.7,
      attackerPassRatePct: 33.3,
      legitRequests: 3,
      legitBlocked: 1,
      falsePositiveRatePct: 33.3,
      activeContainmentCount: 1,
    });

    // M4/M5
    expect(d1.kpis.m4m5Trust).toEqual({
      totalTrustEvaluations: 3,
      verifiedCount: 2,
      rejectedCount: 1,
      passRatePct: 66.7,
      round1FindingsCount: 1,
      round1BypassedCount: 1,
      round1BypassRatePct: 100,
      gateRejectionsByGate: { G1: 0, G2: 0, G3: 1, G4: 1, G5: 0, G6: 0, G7: 0 },
      latestBench: {
        targetId: 'finledger-pay',
        badCaught: 9,
        badTotal: 10,
        falseRejects: 0,
        goodTotal: 5,
        baselineBadCaught: 4,
        completedAt: '2026-11-25T09:05:00.000Z',
      },
    });

    // M6
    expect(d1.kpis.m6Rollout).toEqual({
      totalRollouts: 2,
      passedCount: 0,
      rolledBackCount: 1,
      activeCount: 1,
      medianRollbackLatencyMs: 42,
    });

    // M7/M8: 1000+500=1500 input, 200+100=300 output, 0.01+0.005=0.015 usd (NO double counting!)
    expect(d1.kpis.m7m8Operations).toEqual({
      inputTokens: 1500,
      outputTokens: 300,
      estimatedUsd: 0.015,
      sandboxRuns: 2,
      sandboxMs: 1500,
      avgUsdPerIncident: 0.005, // 0.015 / 3 incidents in window
      deterministicZeroTokenFixes: 1, // fnd_det only
      totalVerifiedFixes: 2, // fnd_det + fnd_eng
      iamDeniedCount: 1,
      iamUnauthorizedSuccessCount: 0,
    });

    // Traffic bucket (last bucket has all 6 events) & p95 ([10, 20, 30, 40, 50, 100] -> ceil(6*0.95)-1 = 5 -> 100)
    const lastBucket = d1.trafficSeries.buckets[23]!;
    expect(lastBucket.totalRequests).toBe(6);
    expect(lastBucket.error5xxCount).toBe(1);
    expect(lastBucket.p95LatencyMs).toBe(100);
    expect(d1.trafficSeries.markers.map((m) => m.kind)).toEqual([
      'containment_activated',
      'canary_started',
      'canary_rolled_back',
      'canary_started',
    ]);

    // Pipeline funnel
    expect(d1.pipelineFunnel).toEqual({
      bySource: { cve: 1, audit: 1, runtime: 1 },
      stages: {
        totalIntake: 3,
        filteredNoise: 1,
        activeInvestigation: 0,
        containedOrCanary: 0,
        awaitingHumanOrPrOpen: 0,
        resolved: 1,
        escalatedOrFailed: 1,
      },
    });

    // Active defenses
    expect(d1.activeDefenses.containmentShields).toHaveLength(2);
    expect(d1.activeDefenses.recentRollouts[0]?.currentWeightPct).toBe(50);
    expect(d1.activeDefenses.openAnomalyClusters).toHaveLength(1);
    expect(d1.activeDefenses.pendingApprovals).toEqual([
      {
        id: 'apr_pr_1',
        incidentId: 'inc_2',
        findingId: null,
        targetId: 'finledger-pay',
        githubRepo: null,
        branchName: null,
        expiresAt: '2026-11-26T12:00:00.000Z',
        createdAt: '2026-11-25T11:25:00.000Z',
      },
    ]);

    // KPI sparkline series
    expect(d1.kpiSeries.m1ContainmentMs).toEqual([5 * 60_000]);
    expect(d1.kpiSeries.m4TrustPassRatePct).toEqual([100, 50]);
    expect(d1.kpiSeries.m7SpendUsd).toHaveLength(24);
    expect(d1.kpiSeries.m7SpendUsd[23]).toBe(0.015);
    expect(d1.kpiSeries.m7SpendUsd.slice(0, 23).every((v) => v === 0)).toBe(true);

    // Workforce telemetry
    const recon = d1.workforceTelemetry.find((w) => w.slug === 'recon-threat-modeler')!;
    expect(recon.inputTokens).toBe(1500);
    expect(recon.outputTokens).toBe(300);
    expect(recon.estimatedUsd).toBe(0.015);
    const gatekeeper = d1.workforceTelemetry.find((w) => w.slug === 'security-gatekeeper')!;
    expect(gatekeeper.sandboxRuns).toBe(2);
    expect(gatekeeper.sandboxMs).toBe(1500);
    const blue = d1.workforceTelemetry.find((w) => w.slug === 'patch-engineer')!;
    expect(blue.activeIncidentId).toBe('inc_2');

    // Live feed
    expect(d1.liveFeed.length).toBeGreaterThanOrEqual(2);
    const deniedFeedItem = d1.liveFeed.find((item) => item.id === 'aud_denied_1');
    expect(deniedFeedItem).toBeDefined();
    expect(deniedFeedItem?.category).toBe('iam_governance');
    expect(deniedFeedItem?.tone).toBe('danger');
    expect(deniedFeedItem?.actorLabel).toBe(redWorker.displayName);

    // 2. Target filter (?targetId=docflow-vault-py) excludes finledger-pay metrics
    const resTarget = await app.inject({
      method: 'GET',
      url: '/api/v1/security/telemetry/dashboard?window=24h&targetId=docflow-vault-py',
      headers: { authorization: `Bearer ${org1.token}` },
    });
    expect(resTarget.statusCode).toBe(200);
    const dTarget = telemetryDashboardResponseSchema.parse(resTarget.json());
    expect(dTarget.selectedTargetId).toBe('docflow-vault-py');
    expect(dTarget.targets).toHaveLength(2);
    expect(dTarget.subsystems.gateway.servingTargetsCount).toBe(0);
    expect(dTarget.kpis.m1Exposure.measuredIncidents).toBe(1);
    expect(dTarget.kpis.m2m3Shield.totalRequests).toBe(1);
    expect(dTarget.kpis.m4m5Trust.latestBench).toBeNull();
    expect(dTarget.kpis.m7m8Operations.inputTokens).toBe(500);

    // 3. Strict tenant isolation: org2 sees nothing from org1
    const res2 = await app.inject({
      method: 'GET',
      url: '/api/v1/security/telemetry/dashboard?window=24h',
      headers: { authorization: `Bearer ${org2.token}` },
    });
    expect(res2.statusCode).toBe(200);
    const d2 = telemetryDashboardResponseSchema.parse(res2.json());
    expect(d2.targets).toEqual([]);
    expect(d2.kpis.m1Exposure.measuredIncidents).toBe(0);
    expect(d2.kpis.m2m3Shield.totalRequests).toBe(0);
    expect(d2.kpis.m4m5Trust.totalTrustEvaluations).toBe(0);
    expect(d2.kpis.m7m8Operations.inputTokens).toBe(0);
    expect(d2.kpis.m7m8Operations.iamDeniedCount).toBe(0);
    expect(d2.liveFeed).toEqual([]);
    expect(d2.recentOperations).toEqual([]);
  });

  it('excludes out-of-window events/costs/incidents when narrowing window to 15m', async () => {
    const nowIso = '2026-11-25T12:00:00.000Z';
    const { app, container } = await setupApp(nowIso);
    const user = await registerUser(app, 'win@org.local', 'Window Org');
    const workers = await container.repositories.workers.listByOrg(user.orgId);
    const arbiterWorker = workers.find((w) => w.roleTitle === 'Arbiter')!;
    await seedTarget(container, user.orgId, user.userId, 'svc-win', nowIso);

    // Old incident (2 hours ago) - outside 15m window, still open (escalated)
    await seedIncidentShell(container, {
      id: 'inc_old',
      orgId: user.orgId,
      actorId: user.userId,
      workerId: arbiterWorker.id,
      targetId: 'svc-win',
      source: 'cve',
      status: 'escalated',
      title: 'Old escalated incident',
      openedAt: '2026-11-25T10:00:00.000Z',
    });
    // Recent incident (5 mins ago) - inside 15m window
    await seedIncidentShell(container, {
      id: 'inc_new',
      orgId: user.orgId,
      actorId: user.userId,
      workerId: arbiterWorker.id,
      targetId: 'svc-win',
      source: 'audit',
      status: 'triaging',
      title: 'Recent incident',
      openedAt: '2026-11-25T11:55:00.000Z',
    });

    await container.dbClient.db.insert(costRecords).values([
      {
        id: 'cost_old',
        orgId: user.orgId,
        incidentId: 'inc_old',
        role: 'recon-threat-modeler',
        modelId: 'm',
        inputTokens: 9000,
        outputTokens: 1000,
        estimatedUsd: 0.9,
        sandboxRuns: 5,
        sandboxMs: 5000,
        recordedAt: '2026-11-25T10:05:00.000Z',
      },
      {
        id: 'cost_new',
        orgId: user.orgId,
        incidentId: 'inc_new',
        role: 'recon-threat-modeler',
        modelId: 'm',
        inputTokens: 200,
        outputTokens: 50,
        estimatedUsd: 0.002,
        sandboxRuns: 1,
        sandboxMs: 250,
        recordedAt: '2026-11-25T11:56:00.000Z',
      },
    ]);

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/security/telemetry/dashboard?window=15m',
      headers: { authorization: `Bearer ${user.token}` },
    });
    expect(res.statusCode).toBe(200);
    const data = telemetryDashboardResponseSchema.parse(res.json());
    expect(data.trafficSeries.buckets).toHaveLength(15);
    expect(data.kpis.m1Exposure.measuredIncidents).toBe(1);
    expect(data.kpis.m1Exposure.openIncidentsCount).toBe(2);
    expect(data.alerts.escalatedIncidentsCount).toBe(1);
    expect(data.kpis.m7m8Operations.inputTokens).toBe(200);
    expect(data.kpis.m7m8Operations.sandboxRuns).toBe(1);
    expect(data.subsystems.sandbox.runsInWindow).toBe(1);
    expect(data.subsystems.sandbox.totalDurationMsInWindow).toBe(250);
    expect(data.pipelineFunnel.stages.totalIntake).toBe(1);
    expect(data.pipelineFunnel.stages.activeInvestigation).toBe(1);
  });

  it('builds recentOperations with newest-8 ordering, progressPct mapping, workerSlugs derivation & fallback, and targetId filter', async () => {
    const nowIso = '2026-11-25T12:00:00.000Z';
    const { app, container } = await setupApp(nowIso);
    const org1 = await registerUser(app, 'ops1@org.local', 'Ops Org 1');
    const org2 = await registerUser(app, 'ops2@org.local', 'Ops Org 2');

    const org1Workers = await container.repositories.workers.listByOrg(org1.orgId);
    const org2Workers = await container.repositories.workers.listByOrg(org2.orgId);
    const redWorker = org1Workers.find((w) => w.roleTitle === 'Red Team Operator')!;
    const blueWorker = org1Workers.find((w) => w.roleTitle === 'Blue Team Engineer')!;
    const foreignWorker = org2Workers[0]!; // Not in org1's digitalWorkers -> triggers source fallback

    await seedTarget(container, org1.orgId, org1.userId, 'svc-a', nowIso);
    await seedTarget(container, org1.orgId, org1.userId, 'svc-b', nowIso);

    // Seed 10 incidents so we verify newest-8 truncation + ordering + progressPct status map
    const specs: Array<{
      id: string;
      targetId: string;
      source: 'cve' | 'audit' | 'runtime';
      status: string;
      openedAt: string;
      workerId: string;
      expectedProgress: number;
    }> = [
      { id: 'op_01', targetId: 'svc-a', source: 'cve', status: 'received', openedAt: '2026-11-25T01:00:00.000Z', workerId: redWorker.id, expectedProgress: 15 },
      { id: 'op_02', targetId: 'svc-a', source: 'audit', status: 'triaging', openedAt: '2026-11-25T02:00:00.000Z', workerId: redWorker.id, expectedProgress: 25 },
      { id: 'op_03', targetId: 'svc-a', source: 'audit', status: 'exploiting', openedAt: '2026-11-25T03:00:00.000Z', workerId: redWorker.id, expectedProgress: 40 },
      { id: 'op_04', targetId: 'svc-a', source: 'runtime', status: 'failed', openedAt: '2026-11-25T04:00:00.000Z', workerId: redWorker.id, expectedProgress: 50 },
      { id: 'op_05', targetId: 'svc-a', source: 'audit', status: 'contained_remediating', openedAt: '2026-11-25T05:00:00.000Z', workerId: blueWorker.id, expectedProgress: 60 },
      { id: 'op_06', targetId: 'svc-a', source: 'cve', status: 'escalated', openedAt: '2026-11-25T06:00:00.000Z', workerId: foreignWorker.id, expectedProgress: 65 },
      { id: 'op_07', targetId: 'svc-b', source: 'audit', status: 'rolling_out', openedAt: '2026-11-25T07:00:00.000Z', workerId: foreignWorker.id, expectedProgress: 75 },
      { id: 'op_08', targetId: 'svc-b', source: 'runtime', status: 'awaiting_approval', openedAt: '2026-11-25T08:00:00.000Z', workerId: foreignWorker.id, expectedProgress: 85 },
      { id: 'op_09', targetId: 'svc-a', source: 'audit', status: 'pr_opened', openedAt: '2026-11-25T09:00:00.000Z', workerId: blueWorker.id, expectedProgress: 90 },
      { id: 'op_10', targetId: 'svc-a', source: 'cve', status: 'resolved', openedAt: '2026-11-25T10:00:00.000Z', workerId: redWorker.id, expectedProgress: 100 },
    ];

    for (const s of specs) {
      await seedIncidentShell(container, {
        id: s.id,
        orgId: org1.orgId,
        actorId: org1.userId,
        workerId: s.workerId,
        targetId: s.targetId,
        source: s.source,
        status: s.status,
        title: `Operation ${s.id}`,
        openedAt: s.openedAt,
      });
    }

    // Add 5 distinct cost roles (plus duplicate) on op_10 outside 15m window -> capped at 4 distinct core slugs
    await container.dbClient.db.insert(costRecords).values([
      { id: 'cr_1', orgId: org1.orgId, incidentId: 'op_10', role: 'intel', modelId: 'm', inputTokens: 10, outputTokens: 5, estimatedUsd: 0.001, sandboxRuns: 0, sandboxMs: 0, recordedAt: '2026-11-25T10:01:00.000Z' },
      { id: 'cr_2', orgId: org1.orgId, incidentId: 'op_10', role: 'recon', modelId: 'm', inputTokens: 10, outputTokens: 5, estimatedUsd: 0.001, sandboxRuns: 0, sandboxMs: 0, recordedAt: '2026-11-25T10:02:00.000Z' },
      { id: 'cr_3', orgId: org1.orgId, incidentId: 'op_10', role: 'recon-threat-modeler', modelId: 'm', inputTokens: 10, outputTokens: 5, estimatedUsd: 0.001, sandboxRuns: 0, sandboxMs: 0, recordedAt: '2026-11-25T10:03:00.000Z' },
      { id: 'cr_4', orgId: org1.orgId, incidentId: 'op_10', role: 'blue', modelId: 'm', inputTokens: 10, outputTokens: 5, estimatedUsd: 0.001, sandboxRuns: 0, sandboxMs: 0, recordedAt: '2026-11-25T10:04:00.000Z' },
      { id: 'cr_5', orgId: org1.orgId, incidentId: 'op_10', role: 'trust-gate', modelId: 'm', inputTokens: 10, outputTokens: 5, estimatedUsd: 0.001, sandboxRuns: 0, sandboxMs: 0, recordedAt: '2026-11-25T10:05:00.000Z' },
      { id: 'cr_6', orgId: org1.orgId, incidentId: 'op_10', role: 'arbiter', modelId: 'm', inputTokens: 10, outputTokens: 5, estimatedUsd: 0.001, sandboxRuns: 0, sandboxMs: 0, recordedAt: '2026-11-25T10:06:00.000Z' },
    ]);

    // Query with window=15m: recentOperations & cost-record workerSlugs remain populated regardless of window
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/security/telemetry/dashboard?window=15m',
      headers: { authorization: `Bearer ${org1.token}` },
    });
    expect(res.statusCode).toBe(200);
    const data = telemetryDashboardResponseSchema.parse(res.json());

    expect(data.recentOperations).toHaveLength(8);
    expect(data.recentOperations.map((op) => op.id)).toEqual([
      'op_10',
      'op_09',
      'op_08',
      'op_07',
      'op_06',
      'op_05',
      'op_04',
      'op_03',
    ]);
    expect(data.recentOperations.map((op) => op.progressPct)).toEqual([100, 90, 85, 75, 65, 60, 50, 40]);

    // op_10: deduped and capped at 4 distinct core worker slugs
    expect(data.recentOperations[0]?.workerSlugs).toEqual([
      'threat-intel-analyst',
      'recon-threat-modeler',
      'patch-engineer',
      'security-gatekeeper',
    ]);
    // op_09: assigned worker roleTitle ('Blue Team Engineer' -> 'patch-engineer')
    expect(data.recentOperations[1]?.workerSlugs).toEqual(['patch-engineer']);
    // op_08, op_07, op_06: source fallbacks for runtime, audit, cve
    expect(data.recentOperations[2]?.workerSlugs).toEqual(['triage-hunt-analyst']);
    expect(data.recentOperations[3]?.workerSlugs).toEqual(['recon-threat-modeler']);
    expect(data.recentOperations[4]?.workerSlugs).toEqual(['threat-intel-analyst']);

    // Filter by targetId=svc-b returns only svc-b operations
    const resSvcB = await app.inject({
      method: 'GET',
      url: '/api/v1/security/telemetry/dashboard?window=15m&targetId=svc-b',
      headers: { authorization: `Bearer ${org1.token}` },
    });
    expect(resSvcB.statusCode).toBe(200);
    const dataSvcB = telemetryDashboardResponseSchema.parse(resSvcB.json());
    expect(dataSvcB.recentOperations.map((op) => op.id)).toEqual(['op_08', 'op_07']);

    // Also verify status fallback & additional terminal/cancelled statuses
    await seedIncidentShell(container, {
      id: 'op_11',
      orgId: org1.orgId,
      actorId: org1.userId,
      workerId: redWorker.id,
      targetId: 'svc-b',
      source: 'audit',
      status: 'custom_unknown_status',
      title: 'Unknown status op',
      openedAt: '2026-11-25T11:00:00.000Z',
    });
    await seedIncidentShell(container, {
      id: 'op_12',
      orgId: org1.orgId,
      actorId: org1.userId,
      workerId: redWorker.id,
      targetId: 'svc-b',
      source: 'audit',
      status: 'cancelled',
      title: 'Cancelled op',
      openedAt: '2026-11-25T11:10:00.000Z',
    });
    const resExtra = await container.services.telemetry.getDashboard(org1.orgId, { targetId: 'svc-b' });
    expect(resExtra.recentOperations.find((o) => o.id === 'op_11')?.progressPct).toBe(20);
    expect(resExtra.recentOperations.find((o) => o.id === 'op_12')?.progressPct).toBe(50);
  });

  it('populates pendingApprovals (org-isolated, target-filtered, excludes expired & gateway_containment) and honest kpiSeries', async () => {
    const nowIso = '2026-11-25T12:00:00.000Z';
    const { app, container } = await setupApp(nowIso);
    const org1 = await registerUser(app, 'kpi1@org.local', 'KPI Org 1');
    const org2 = await registerUser(app, 'kpi2@org.local', 'KPI Org 2');

    const org1Workers = await container.repositories.workers.listByOrg(org1.orgId);
    const org2Workers = await container.repositories.workers.listByOrg(org2.orgId);
    const worker1 = org1Workers[0]!;
    const worker2 = org2Workers[0]!;

    await seedTarget(container, org1.orgId, org1.userId, 'svc-alpha', nowIso);
    await seedTarget(container, org1.orgId, org1.userId, 'svc-beta', nowIso);
    await seedTarget(container, org2.orgId, org2.userId, 'svc-alpha', nowIso);

    // Seed 14 incidents on svc-alpha with containment latencies (inserted out of chronological order)
    // to verify chronological ascending order + cap at last 12 points for m1ContainmentMs.
    const alphaIncidents: Array<{ id: string; sessionId: string; openedAt: string; latencyMs: number }> = [];
    for (let i = 0; i < 14; i += 1) {
      // Insert in reverse order to ensure explicit sort by openedAt ascending
      const hourOffset = 13 - i;
      const openedMs = Date.parse('2026-11-24T21:00:00.000Z') + hourOffset * 3_600_000;
      const latencyMs = (hourOffset + 1) * 1000;
      const openedAt = new Date(openedMs).toISOString();
      const activatedAt = new Date(openedMs + latencyMs).toISOString();
      const id = `inc_m1_${String(hourOffset).padStart(2, '0')}`;
      const shell = await seedIncidentShell(container, {
        id,
        orgId: org1.orgId,
        actorId: org1.userId,
        workerId: worker1.id,
        targetId: 'svc-alpha',
        source: 'audit',
        status: 'contained_remediating',
        title: `Incident ${id}`,
        openedAt,
      });
      await container.dbClient.db.insert(containmentActions).values({
        id: `cta_m1_${String(hourOffset).padStart(2, '0')}`,
        orgId: org1.orgId,
        incidentId: id,
        targetId: 'svc-alpha',
        kind: 'block_signature',
        status: 'active',
        ruleJson: '{}',
        activatedAt,
        expiresAt: '2026-11-26T12:00:00.000Z',
        createdAt: openedAt,
        updatedAt: activatedAt,
      });
      alphaIncidents.push({ id, sessionId: shell.sessionId, openedAt, latencyMs });
    }

    const betaShell = await seedIncidentShell(container, {
      id: 'inc_beta_1',
      orgId: org1.orgId,
      actorId: org1.userId,
      workerId: worker1.id,
      targetId: 'svc-beta',
      source: 'cve',
      status: 'awaiting_approval',
      title: 'Beta incident',
      openedAt: '2026-11-25T10:00:00.000Z',
    });
    const org2Shell = await seedIncidentShell(container, {
      id: 'inc_org2_1',
      orgId: org2.orgId,
      actorId: org2.userId,
      workerId: worker2.id,
      targetId: 'svc-alpha',
      source: 'audit',
      status: 'awaiting_approval',
      title: 'Org2 incident',
      openedAt: '2026-11-25T10:00:00.000Z',
    });

    const alpha0 = alphaIncidents.find((x) => x.id === 'inc_m1_00')!;
    const alpha1 = alphaIncidents.find((x) => x.id === 'inc_m1_01')!;

    // Seed approvals: 2 valid pending PR approvals (alpha & beta), 1 expired, 1 gateway_containment, 1 consumed, 1 in org2
    await container.dbClient.db.insert(approvalRequests).values([
      {
        id: 'apr_alpha_older',
        orgId: org1.orgId,
        sessionId: alpha0.sessionId,
        workerId: worker1.id,
        actionFingerprint: '1'.repeat(64),
        subject: 'Open Draft PR (older)',
        resource: JSON.stringify({
          incidentId: alpha0.id,
          findingId: 'fnd_alpha_1',
          githubRepo: 'example/svc-alpha',
          branchName: 'antflow/fix-alpha-1',
        }),
        scope: 'github_draft_pr',
        policyVersion: 'B10-v1',
        status: 'pending',
        expiresAt: '2026-11-26T10:00:00.000Z',
        createdAt: '2026-11-25T09:00:00.000Z',
      },
      {
        id: 'apr_beta_newer',
        orgId: org1.orgId,
        sessionId: betaShell.sessionId,
        workerId: worker1.id,
        actionFingerprint: '2'.repeat(64),
        subject: 'Open Draft PR (newer)',
        resource: JSON.stringify({
          incidentId: 'inc_beta_1',
          findingId: 'fnd_beta_1',
          githubRepo: 'example/svc-beta',
          branchName: 'antflow/fix-beta-ghp_secretTokenValue1234567890',
        }),
        scope: 'github_draft_pr',
        policyVersion: 'B10-v1',
        status: 'pending',
        expiresAt: '2026-11-26T11:00:00.000Z',
        createdAt: '2026-11-25T11:30:00.000Z',
      },
      {
        id: 'apr_expired',
        orgId: org1.orgId,
        sessionId: alpha1.sessionId,
        workerId: worker1.id,
        actionFingerprint: '3'.repeat(64),
        subject: 'Expired PR approval',
        resource: JSON.stringify({ incidentId: alpha1.id, findingId: 'fnd_exp' }),
        scope: 'github_draft_pr',
        policyVersion: 'B10-v1',
        status: 'pending',
        expiresAt: '2026-11-25T11:59:59.000Z', // already expired
        createdAt: '2026-11-25T08:00:00.000Z',
      },
      {
        id: 'apr_containment_ignored',
        orgId: org1.orgId,
        sessionId: alpha1.sessionId,
        workerId: worker1.id,
        actionFingerprint: '4'.repeat(64),
        subject: 'Gateway containment approval',
        resource: JSON.stringify({ incidentId: alpha1.id }),
        scope: 'gateway_containment',
        policyVersion: 'P3-v1',
        status: 'pending',
        expiresAt: '2026-11-26T12:00:00.000Z',
        createdAt: '2026-11-25T11:45:00.000Z',
      },
      {
        id: 'apr_consumed_ignored',
        orgId: org1.orgId,
        sessionId: alpha1.sessionId,
        workerId: worker1.id,
        actionFingerprint: '5'.repeat(64),
        subject: 'Already consumed PR approval',
        resource: JSON.stringify({ incidentId: alpha1.id }),
        scope: 'github_draft_pr',
        policyVersion: 'B10-v1',
        status: 'consumed',
        expiresAt: '2026-11-26T12:00:00.000Z',
        createdAt: '2026-11-25T11:50:00.000Z',
      },
      {
        id: 'apr_org2_isolated',
        orgId: org2.orgId,
        sessionId: org2Shell.sessionId,
        workerId: worker2.id,
        actionFingerprint: '6'.repeat(64),
        subject: 'Org2 pending PR approval',
        resource: JSON.stringify({
          incidentId: 'inc_org2_1',
          findingId: 'fnd_org2',
          githubRepo: 'org2/svc-alpha',
          branchName: 'antflow/fix-org2',
        }),
        scope: 'github_draft_pr',
        policyVersion: 'B10-v1',
        status: 'pending',
        expiresAt: '2026-11-26T12:00:00.000Z',
        createdAt: '2026-11-25T11:55:00.000Z',
      },
    ]);

    // Seed findings + sparse trust reports across 3 non-adjacent hourly buckets (hours 05, 08, 11)
    const sha = 'e'.repeat(64);
    await container.dbClient.db.insert(securityFindings).values([
      {
        id: 'fnd_tr_a',
        orgId: org1.orgId,
        incidentId: alpha0.id,
        findingKey: 'FA',
        title: 'Alpha finding',
        vulnClass: 'sqli',
        severity: 'HIGH',
        status: 'verified',
        diffSha256: sha,
        createdAt: '2026-11-25T05:00:00.000Z',
        updatedAt: '2026-11-25T05:00:00.000Z',
      },
      {
        id: 'fnd_tr_b',
        orgId: org1.orgId,
        incidentId: 'inc_beta_1',
        findingKey: 'FB',
        title: 'Beta finding',
        vulnClass: 'xss',
        severity: 'MEDIUM',
        status: 'verified',
        diffSha256: sha,
        createdAt: '2026-11-25T11:00:00.000Z',
        updatedAt: '2026-11-25T11:00:00.000Z',
      },
    ]);
    await container.dbClient.db.insert(trustReports).values([
      // Bucket 17 (05:00-06:00): 1 failed -> 0%
      {
        id: 'tr_sparse_1',
        orgId: org1.orgId,
        incidentId: alpha0.id,
        findingId: 'fnd_tr_a',
        diffSha256: sha,
        verdict: 'failed',
        gatesJson: '[]',
        createdAt: '2026-11-25T05:15:00.000Z',
      },
      // Bucket 20 (08:00-09:00): 1 verified + 1 failed -> 50%
      {
        id: 'tr_sparse_2',
        orgId: org1.orgId,
        incidentId: alpha0.id,
        findingId: 'fnd_tr_a',
        diffSha256: sha,
        verdict: 'verified',
        gatesJson: '[]',
        createdAt: '2026-11-25T08:10:00.000Z',
      },
      {
        id: 'tr_sparse_3',
        orgId: org1.orgId,
        incidentId: alpha0.id,
        findingId: 'fnd_tr_a',
        diffSha256: sha,
        verdict: 'failed',
        gatesJson: '[]',
        createdAt: '2026-11-25T08:20:00.000Z',
      },
      // Bucket 23 (11:00-12:00): 1 verified on svc-beta -> 100%
      {
        id: 'tr_sparse_4',
        orgId: org1.orgId,
        incidentId: 'inc_beta_1',
        findingId: 'fnd_tr_b',
        diffSha256: sha,
        verdict: 'verified',
        gatesJson: '[]',
        createdAt: '2026-11-25T11:10:00.000Z',
      },
    ]);

    // Seed spend across buckets 21 (09:00) and 23 (11:00), including zero-incident audit run & incident-linked audit run
    await container.dbClient.db.insert(costRecords).values([
      {
        id: 'cost_b21',
        orgId: org1.orgId,
        incidentId: alpha0.id,
        role: 'red',
        modelId: 'm',
        inputTokens: 100,
        outputTokens: 50,
        estimatedUsd: 0.12,
        sandboxRuns: 0,
        sandboxMs: 0,
        recordedAt: '2026-11-25T09:15:00.000Z',
      },
      {
        id: 'cost_b23',
        orgId: org1.orgId,
        incidentId: 'inc_beta_1',
        role: 'blue',
        modelId: 'm',
        inputTokens: 200,
        outputTokens: 80,
        estimatedUsd: 0.25,
        sandboxRuns: 0,
        sandboxMs: 0,
        recordedAt: '2026-11-25T11:20:00.000Z',
      },
    ]);
    await container.dbClient.db.insert(auditRuns).values([
      {
        id: 'audit_b21_clean',
        orgId: org1.orgId,
        targetId: 'svc-alpha',
        auditScope: 'full_service',
        status: 'completed',
        incidentIdsJson: '[]',
        requestedBy: org1.userId,
        startedAt: '2026-11-25T09:45:00.000Z',
        completedAt: '2026-11-25T09:46:00.000Z',
        inputTokens: 100,
        outputTokens: 20,
        estimatedUsd: 0.03,
      },
      {
        id: 'audit_b23_linked',
        orgId: org1.orgId,
        targetId: 'svc-beta',
        auditScope: 'full_service',
        status: 'completed',
        incidentIdsJson: JSON.stringify(['inc_beta_1']), // must not double count
        requestedBy: org1.userId,
        startedAt: '2026-11-25T11:25:00.000Z',
        completedAt: '2026-11-25T11:26:00.000Z',
        inputTokens: 100,
        outputTokens: 20,
        estimatedUsd: 0.99,
      },
    ]);

    // 1. Full org1 dashboard
    const full = await container.services.telemetry.getDashboard(org1.orgId, { window: '24h' });
    expect(full.alerts.pendingApprovalsCount).toBe(2);
    expect(full.activeDefenses.pendingApprovals.map((a) => a.id)).toEqual([
      'apr_beta_newer',
      'apr_alpha_older',
    ]);
    expect(full.activeDefenses.pendingApprovals[0]?.targetId).toBe('svc-beta');
    expect(full.activeDefenses.pendingApprovals[0]?.githubRepo).toBe('example/svc-beta');
    expect(full.activeDefenses.pendingApprovals[0]?.branchName).not.toContain(
      'ghp_secretTokenValue1234567890',
    );
    expect(full.activeDefenses.pendingApprovals[1]).toEqual({
      id: 'apr_alpha_older',
      incidentId: alpha0.id,
      findingId: 'fnd_alpha_1',
      targetId: 'svc-alpha',
      githubRepo: 'example/svc-alpha',
      branchName: 'antflow/fix-alpha-1',
      expiresAt: '2026-11-26T10:00:00.000Z',
      createdAt: '2026-11-25T09:00:00.000Z',
    });

    // m1ContainmentMs: last 12 of 14 incidents, sorted ascending by openedAt -> 3000..14000 ms
    expect(full.kpiSeries.m1ContainmentMs).toEqual([
      3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000, 11000, 12000, 13000, 14000,
    ]);
    // m4TrustPassRatePct: ONLY the 3 non-empty buckets -> [0, 50, 100] (no fake 0% for empty buckets!)
    expect(full.kpiSeries.m4TrustPassRatePct).toEqual([0, 50, 100]);
    // m7SpendUsd: 24 buckets, bucket 21 = 0.12 + 0.03 = 0.15, bucket 23 = 0.25 (linked audit excluded)
    expect(full.kpiSeries.m7SpendUsd).toHaveLength(24);
    expect(full.kpiSeries.m7SpendUsd[21]).toBe(0.15);
    expect(full.kpiSeries.m7SpendUsd[23]).toBe(0.25);
    expect(
      full.kpiSeries.m7SpendUsd.reduce((sum, v) => sum + v, 0),
    ).toBeCloseTo(0.4, 6);

    // 2. Target-filtered org1 dashboard (?targetId=svc-alpha)
    const alphaOnly = await container.services.telemetry.getDashboard(org1.orgId, {
      window: '24h',
      targetId: 'svc-alpha',
    });
    expect(alphaOnly.alerts.pendingApprovalsCount).toBe(1);
    expect(alphaOnly.activeDefenses.pendingApprovals.map((a) => a.id)).toEqual(['apr_alpha_older']);
    expect(alphaOnly.kpiSeries.m4TrustPassRatePct).toEqual([0, 50]);
    expect(alphaOnly.kpiSeries.m7SpendUsd[21]).toBe(0.15);
    expect(alphaOnly.kpiSeries.m7SpendUsd[23]).toBe(0);

    // 3. Org2 isolation: only sees its own pending approval and zero org1 KPI series
    const org2Dash = await container.services.telemetry.getDashboard(org2.orgId, { window: '24h' });
    expect(org2Dash.alerts.pendingApprovalsCount).toBe(1);
    expect(org2Dash.activeDefenses.pendingApprovals.map((a) => a.id)).toEqual(['apr_org2_isolated']);
    expect(org2Dash.kpiSeries.m1ContainmentMs).toEqual([]);
    expect(org2Dash.kpiSeries.m4TrustPassRatePct).toEqual([]);
    expect(org2Dash.kpiSeries.m7SpendUsd.every((v) => v === 0)).toBe(true);
  });

  it('syncs subsystems.watchdog and liveFeed with per-org Dual-Radar Watchdog config, threat_bulletins, and security:watchdog:* audits', async () => {
    const nowIso = new Date(Date.now() + 60_000).toISOString();
    const { app, container } = await setupApp(nowIso, { watchdog: false });
    const admin = await registerUser(app, 'watchdog-sync@org.local', 'Watchdog Sync Org');
    const other = await registerUser(app, 'watchdog-other@org.local', 'Other Org');

    // Enable per-org Dual-Radar Watchdog via PUT /watchdog/config and submit a preset bulletin
    const cfgRes = await app.inject({
      method: 'PUT',
      url: '/api/v1/security/watchdog/config',
      headers: { authorization: `Bearer ${admin.token}` },
      payload: { enabled: true, paused: false, osvEnabled: false },
    });
    expect(cfgRes.statusCode).toBe(200);

    const bulRes = await app.inject({
      method: 'POST',
      url: '/api/v1/security/watchdog/bulletins',
      headers: { authorization: `Bearer ${admin.token}` },
      payload: { presetKey: 'cve-2025-29927' },
    });
    expect(bulRes.statusCode).toBe(201);

    const dash = await container.services.telemetry.getDashboard(admin.orgId, { window: '24h' });
    expect(dash.subsystems.watchdog.enabled).toBe(true);
    expect(dash.subsystems.watchdog.trackedAdvisoriesCount).toBe(1);
    expect(dash.liveFeed.some((item) => item.headline.includes('security:watchdog:'))).toBe(true);

    // Pausing per-org watchdog turns subsystems.watchdog.enabled back to false when global watchdogEnabled is false
    await app.inject({
      method: 'PUT',
      url: '/api/v1/security/watchdog/config',
      headers: { authorization: `Bearer ${admin.token}` },
      payload: { paused: true },
    });
    const pausedDash = await container.services.telemetry.getDashboard(admin.orgId, { window: '24h' });
    expect(pausedDash.subsystems.watchdog.enabled).toBe(false);

    // Other org remains completely isolated
    const otherDash = await container.services.telemetry.getDashboard(other.orgId, { window: '24h' });
    expect(otherDash.subsystems.watchdog).toEqual({ enabled: false, trackedAdvisoriesCount: 0 });
  });
});
